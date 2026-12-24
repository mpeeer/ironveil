import type { FactionId, ResourceKind, SectorId, SectorState } from '../types';
import type { ConvoyEvent, SupplyGraph } from '../logistics/SupplyGraph';

/**
 * Faction strategic AI (milestone M3). Pure logic: no Three.js or DOM.
 *
 * The director runs the non-player factions on a campaign tick:
 * - intel cleanup is done by IntelSystem;
 * - at most `maxOrdersPerFaction` active orders per faction;
 * - order types in the slice: resupply, reinforce, raid_convoy;
 * - battles away from the player resolve with the abstract Lanchester model.
 * Orders hold resources when they are created and execute when their ETA passes.
 */

export type OrderType = 'resupply' | 'reinforce' | 'raid_convoy';
export type OrderState = 'queued' | 'executing' | 'done' | 'failed' | 'aborted';

export interface OrderTarget {
  kind: 'sector' | 'node' | 'convoy';
  id: string;
}

export interface FactionOrder {
  id: string;
  faction: FactionId;
  type: OrderType;
  target: OrderTarget;
  priority: number;
  allocated: { troops: number; fuel: number; ammo: number };
  state: OrderState;
  createdAt: number;
  etaAt: number;
  progress: number;
  reason: string;
}

export interface DirectorConfig {
  tickHours: number;
  maxOrdersPerFaction: number;
  orderDurationHours: Record<OrderType, number>;
  reinforceTroops: number;
  reinforceCost: { fuel: number; ammo: number };
  lowStockFraction: number;
  resupplyRetryHours: number;
  raidRetryHours: number;
  maxHistory: number;
  /** Abstract battle casualty rate calibrated against Live (docs/03 §8, M5). */
  battleK?: number;
  /** Abstract battle step in campaign hours. */
  battleStepHours?: number;
  /** Abstract battle time cap in campaign hours. */
  battleMaxHours?: number;
}

export interface DirectorSaveState {
  orders: FactionOrder[];
  nextOrderNumber: number;
  lastTickHours: number;
  rngState: number;
  pressure: Record<string, number>;
  resupplyCooldown: Record<string, number>;
  raidCooldown: Record<string, number>;
}

export interface DirectorContext {
  campaignHours: number;
  graph: SupplyGraph;
  /** Live sector state objects keyed by sector id. */
  states: Record<SectorId, SectorState>;
  /** Supply node id -> sector id. */
  nodeSectors: Record<string, SectorId>;
  /** Faction name lookup for journal text. */
  factionNames?: Record<string, string>;
  /** FOB supply node ids that raids may target (M4). */
  fobNodeIds?: string[];
}

export interface DirectorEvent {
  type: 'order_created' | 'order_done' | 'order_failed' | 'control_changed';
  order: FactionOrder;
  convoy?: ConvoyEvent;
  sectorId?: SectorId;
  previousControl?: FactionId;
  /** Set when a raid_convoy order hits a FOB node directly (M4). */
  fobNodeId?: string;
}

export interface BattleForce {
  troops: number;
  quality: number;
  ammoFrac: number;
  medFrac: number;
  morale: number;
  terrain: number;
}

export interface BattleResult {
  attackerLeft: number;
  defenderLeft: number;
  attackerLoss: number;
  defenderLoss: number;
  hours: number;
  winner: 'attacker' | 'defender' | 'stalemate';
}

/** Abstract strength multiplier for one force (docs/03 §8). */
export function forceStrength(force: BattleForce): number {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  return (
    Math.max(0, force.troops) *
    clamp(force.quality, 0.1, 2) *
    clamp(force.ammoFrac, 0, 1) *
    clamp(force.medFrac, 0, 1) *
    clamp(force.morale, 0.1, 1.5) *
    clamp(force.terrain, 0.3, 2)
  );
}

/**
 * Lanchester-lite abstract battle. Each step removes troops at a rate that
 * scales with the enemy strength share and the enemy force size, so a larger or
 * better supplied force wins with fewer losses. Deterministic.
 */
export function resolveBattle(
  attacker: BattleForce,
  defender: BattleForce,
  k = 1,
  dtHours = 0.05,
  maxHours = 6,
): BattleResult {
  let a = Math.max(0, attacker.troops);
  let d = Math.max(0, defender.troops);
  const aStart = a;
  const dStart = d;
  const aFactors = a > 0 ? forceStrength(attacker) / a : 0;
  const dFactors = d > 0 ? forceStrength(defender) / d : 0;
  let hours = 0;

  while (hours < maxHours && a > 0.5 && d > 0.5) {
    const aEff = a * aFactors;
    const dEff = d * dFactors;
    const sum = aEff + dEff;
    if (sum <= 0) break;
    const step = Math.min(dtHours, maxHours - hours);
    const aLoss = k * step * (dEff * dEff) / sum;
    const dLoss = k * step * (aEff * aEff) / sum;
    a = Math.max(0, a - aLoss);
    d = Math.max(0, d - dLoss);
    hours += step;
  }

  let winner: BattleResult['winner'] = 'stalemate';
  if (d <= 0.5 && a > d) winner = 'attacker';
  else if (a <= 0.5 && d >= a) winner = 'defender';
  else if (a > d * 1.5) winner = 'attacker';
  else if (d > a * 1.5) winner = 'defender';

  return {
    attackerLeft: Math.max(0, a),
    defenderLeft: Math.max(0, d),
    attackerLoss: Math.max(0, aStart - a),
    defenderLoss: Math.max(0, dStart - d),
    hours,
    winner,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

const DEFAULT_FACTIONS: FactionId[] = ['cinder'];

/** Tiny deterministic PRNG (mulberry32) with a saveable state. */
function nextRandom(state: number): { value: number; state: number } {
  let t = (state + 0x6d2b79f5) | 0;
  let r = Math.imul(t ^ (t >>> 15), t | 1);
  r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
  const value = ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  return { value, state: t };
}

export class CampaignDirector {
  private orders: FactionOrder[] = [];
  private nextOrderNumber = 1;
  private lastTickHours = Number.NaN;
  private rngState = 0x9e3779b9;
  private pressure: Record<string, number> = {};
  private resupplyCooldown: Record<string, number> = {};
  private raidCooldown: Record<string, number> = {};
  private readonly factions: FactionId[];

  constructor(
    private readonly config: DirectorConfig,
    options: { seed?: number; factions?: FactionId[] } = {},
  ) {
    this.rngState = (options.seed ?? 0x9e3779b9) | 0;
    this.factions = options.factions ? [...options.factions] : [...DEFAULT_FACTIONS];
  }

  reset(saved?: DirectorSaveState | null): void {
    this.orders = [];
    this.nextOrderNumber = 1;
    this.lastTickHours = Number.NaN;
    this.rngState = 0x9e3779b9;
    this.pressure = {};
    this.resupplyCooldown = {};
    this.raidCooldown = {};
    if (!saved) return;
    this.orders = (saved.orders ?? []).map((order) => ({
      ...order,
      target: { ...order.target },
      allocated: { ...order.allocated },
    }));
    this.nextOrderNumber = Math.max(1, Math.floor(saved.nextOrderNumber || 1));
    this.lastTickHours = Number.isFinite(saved.lastTickHours) ? saved.lastTickHours : Number.NaN;
    if (Number.isFinite(saved.rngState)) this.rngState = saved.rngState | 0;
    this.pressure = { ...(saved.pressure ?? {}) };
    this.resupplyCooldown = { ...(saved.resupplyCooldown ?? {}) };
    this.raidCooldown = { ...(saved.raidCooldown ?? {}) };
  }

  serialize(): DirectorSaveState {
    return {
      orders: this.orders.map((order) => ({
        ...order,
        target: { ...order.target },
        allocated: { ...order.allocated },
      })),
      nextOrderNumber: this.nextOrderNumber,
      lastTickHours: Number.isFinite(this.lastTickHours) ? this.lastTickHours : 0,
      rngState: this.rngState,
      pressure: { ...this.pressure },
      resupplyCooldown: { ...this.resupplyCooldown },
      raidCooldown: { ...this.raidCooldown },
    };
  }

  restore(state: DirectorSaveState | null | undefined): void {
    this.reset(state ?? null);
  }

  getOrders(faction?: FactionId): FactionOrder[] {
    return faction ? this.orders.filter((order) => order.faction === faction) : [...this.orders];
  }

  activeOrders(faction: FactionId): FactionOrder[] {
    return this.orders.filter(
      (order) => order.faction === faction && (order.state === 'queued' || order.state === 'executing'),
    );
  }

  /** Campaign tick, throttled by config.tickHours. */
  tick(campaignHours: number, ctx: DirectorContext): DirectorEvent[] {
    if (!Number.isFinite(this.lastTickHours)) {
      this.lastTickHours = campaignHours;
      return [];
    }
    if (campaignHours - this.lastTickHours < this.config.tickHours) return [];
    this.lastTickHours = campaignHours;
    return this.tickInternal(campaignHours, ctx);
  }

  /** Runs one campaign tick immediately (scripts and tests). */
  forceTick(campaignHours: number, ctx: DirectorContext): DirectorEvent[] {
    this.lastTickHours = campaignHours;
    return this.tickInternal(campaignHours, ctx);
  }

  private tickInternal(campaignHours: number, ctx: DirectorContext): DirectorEvent[] {
    const events: DirectorEvent[] = [];
    const now = campaignHours;

    for (const faction of this.factions) {
      this.advanceOrders(faction, now, ctx, events);
      const created = this.chooseOrder(faction, now, ctx);
      if (created) {
        this.orders.push(created);
        events.push({ type: 'order_created', order: created });
      }
    }
    this.trimHistory();
    return events;
  }

  /** True when the origin convoy of a faction was destroyed; raises pressure and sends a reinforce order. */
  onConvoyDestroyed(event: ConvoyEvent, ctx: DirectorContext): DirectorEvent[] {
    if (!this.factions.includes(event.owner)) return [];
    const sectorId = ctx.nodeSectors[event.origin];
    if (!sectorId) return [];
    this.pressure[sectorId] = (this.pressure[sectorId] ?? 0) + 1;
    const existing = this.activeOrders(event.owner).find(
      (order) => order.type === 'reinforce' && order.target.id === sectorId,
    );
    if (existing) return [];
    const order = this.createOrder(
      event.owner,
      'reinforce',
      { kind: 'sector', id: sectorId },
      0.9,
      'convoy_ambushed',
      ctx.campaignHours,
    );
    if (!order) return [];
    this.orders.push(order);
    this.trimHistory();
    return [{ type: 'order_created', order }];
  }

  /** Creates and queues a specific order (used by contract consequences). */
  enqueueOrder(
    faction: FactionId,
    type: OrderType,
    target: OrderTarget,
    priority: number,
    reason: string,
    campaignHours: number,
  ): FactionOrder | null {
    if (this.activeOrders(faction).length >= this.config.maxOrdersPerFaction) return null;
    if (this.activeOrders(faction).some((order) => order.type === type && order.target.id === target.id)) return null;
    const order = this.createOrder(faction, type, target, priority, reason, campaignHours);
    if (!order) return null;
    this.orders.push(order);
    return order;
  }

  private createOrder(
    faction: FactionId,
    type: OrderType,
    target: OrderTarget,
    priority: number,
    reason: string,
    campaignHours: number,
  ): FactionOrder | null {
    const duration = Math.max(0.01, this.config.orderDurationHours[type] ?? 0.25);
    const id = `ord_${faction}_${String(this.nextOrderNumber).padStart(3, '0')}`;
    this.nextOrderNumber++;
    return {
      id,
      faction,
      type,
      target: { ...target },
      priority: clamp(priority, 0, 1),
      allocated:
        type === 'reinforce'
          ? { troops: this.config.reinforceTroops, fuel: this.config.reinforceCost.fuel, ammo: this.config.reinforceCost.ammo }
          : type === 'raid_convoy'
            ? { troops: this.config.reinforceTroops, fuel: this.config.reinforceCost.fuel, ammo: this.config.reinforceCost.ammo }
            : { troops: 0, fuel: 0, ammo: 0 },
      state: 'queued',
      createdAt: campaignHours,
      etaAt: campaignHours + duration,
      progress: 0,
      reason,
    };
  }

  private ownedNodes(graph: SupplyGraph, faction: FactionId) {
    return graph.getNodes().filter((node) => node.owner === faction && node.operational);
  }

  private chooseOrder(faction: FactionId, now: number, ctx: DirectorContext): FactionOrder | null {
    const active = this.activeOrders(faction);
    if (active.length >= this.config.maxOrdersPerFaction) return null;

    const candidates: Array<{ type: OrderType; target: OrderTarget; score: number; reason: string }> = [];
    const options = { graph: ctx.graph } as const;

    // Resupply when a convoy template's origin runs low on a resource it carries.
    if (!active.some((order) => order.type === 'resupply')) {
      const templates = options.graph.getTemplates().filter((tpl) => tpl.enabled && tpl.owner === faction);
      for (const tpl of templates) {
        if ((this.resupplyCooldown[tpl.id] ?? -Infinity) > now) continue;
        const origin = ctx.graph.getNode(tpl.origin);
        if (!origin || !origin.operational || origin.owner !== faction) continue;
        const carried = (Object.keys(tpl.manifest) as ResourceKind[]).filter((res) => (tpl.manifest[res] ?? 0) > 0);
        if (carried.length === 0) continue;
        let lowest = 1;
        for (const res of carried) {
          const cap = origin.capacity[res];
          if (cap <= 0) continue;
          lowest = Math.min(lowest, origin.stock[res] / cap);
        }
        if (lowest < this.config.lowStockFraction) {
          candidates.push({
            type: 'resupply',
            target: { kind: 'node', id: tpl.origin },
            score: 0.55 + (1 - lowest) * 0.4,
            reason: 'supply_deficit',
          });
        }
      }
    }

    // Reinforce owned sectors under pressure or on high alert.
    for (const [sectorId, state] of Object.entries(ctx.states)) {
      if (state.control !== faction) continue;
      const press = this.pressure[sectorId] ?? 0;
      const need = press + Math.max(0, state.alert - 0.5) * 2;
      if (need <= 0) continue;
      if (active.some((order) => order.type === 'reinforce' && order.target.id === sectorId)) continue;
      const depot = this.ownedNodes(ctx.graph, faction).find(
        (node) =>
          node.stock.fuel >= this.config.reinforceCost.fuel &&
          node.stock.ammo >= this.config.reinforceCost.ammo,
      );
      if (!depot) continue;
      candidates.push({
        type: 'reinforce',
        target: { kind: 'sector', id: sectorId },
        score: 0.55 + press * 0.9 + state.alert * 0.2,
        reason: press > 0 ? 'convoy_ambushed' : 'sector_alert',
      });
    }

    // Raid a hostile convoy when one is on the road, or the player FOB when no convoy is moving.
    if (!active.some((order) => order.type === 'raid_convoy') && (this.raidCooldown[faction] ?? -Infinity) <= now) {
      const fobIds = ctx.fobNodeIds ?? [];
      const friendly = ctx.graph.getConvoys().filter((token) => token.owner === 'halcyon');
      const fobConvoy = friendly.find((token) => fobIds.includes(token.destination));
      let target: OrderTarget | null = null;
      let reason = 'interdict_supply';
      if (fobConvoy) {
        target = { kind: 'convoy', id: fobConvoy.id };
      } else if (friendly.length > 0) {
        target = { kind: 'convoy', id: friendly[0].id };
      } else if (fobIds.length > 0) {
        target = { kind: 'node', id: fobIds[0] };
        reason = 'raid_fob';
      }
      if (target) {
        const jitter = nextRandom(this.rngState);
        this.rngState = jitter.state;
        candidates.push({
          type: 'raid_convoy',
          target,
          score: 0.3 + jitter.value * 0.15,
          reason,
        });
      }
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];
    if (best.score < 0.25) return null;
    return this.createOrder(faction, best.type, best.target, best.score, best.reason, now);
  }

  private advanceOrders(faction: FactionId, now: number, ctx: DirectorContext, events: DirectorEvent[]): void {
    for (const order of this.orders) {
      if (order.faction !== faction) continue;
      if (order.state === 'done' || order.state === 'failed' || order.state === 'aborted') continue;
      if (order.state === 'queued') order.state = 'executing';
      const duration = Math.max(0.01, order.etaAt - order.createdAt);
      order.progress = clamp((now - order.createdAt) / duration, 0, 1);
      if (now < order.etaAt) continue;
      order.progress = 1;
      const result = this.executeOrder(order, now, ctx);
      order.state = result.ok ? 'done' : 'failed';
      events.push({
        type: result.ok ? 'order_done' : 'order_failed',
        order,
        convoy: result.convoy,
        sectorId: result.sectorId,
        previousControl: result.previousControl,
        fobNodeId: result.fobNodeId,
      });
      if (result.previousControl !== undefined) {
        events.push({ type: 'control_changed', order, sectorId: result.sectorId, previousControl: result.previousControl });
      }
      if (order.type === 'raid_convoy') {
        this.raidCooldown[order.faction] = now + Math.max(0.05, this.config.raidRetryHours ?? 0.8);
      }
    }
  }

  private executeOrder(
    order: FactionOrder,
    now: number,
    ctx: DirectorContext,
  ): { ok: boolean; convoy?: ConvoyEvent; sectorId?: SectorId; previousControl?: FactionId; fobNodeId?: string } {
    if (order.type === 'reinforce') {
      const sector = ctx.states[order.target.id];
      if (!sector) return { ok: false };
      const depot = this.ownedNodes(ctx.graph, order.faction).find(
        (node) =>
          node.stock.fuel >= this.config.reinforceCost.fuel &&
          node.stock.ammo >= this.config.reinforceCost.ammo,
      );
      if (!depot) return { ok: false };
      depot.stock.fuel = clamp(depot.stock.fuel - this.config.reinforceCost.fuel, 0, depot.capacity.fuel);
      depot.stock.ammo = clamp(depot.stock.ammo - this.config.reinforceCost.ammo, 0, depot.capacity.ammo);
      let previousControl: FactionId | undefined;
      if (sector.control !== order.faction && sector.control !== 'neutral') {
        // Contested sector: abstract battle against the current garrison.
        const defenderTroops = Math.max(0, sector.garrison[sector.control] ?? 0);
        if (defenderTroops <= 0) {
          previousControl = sector.control;
          sector.control = order.faction;
          sector.controlStrength = 0.6;
          sector.garrison[order.faction] = (sector.garrison[order.faction] ?? 0) + order.allocated.troops;
        } else {
          const battle = this.resolveBattle(
            { troops: order.allocated.troops, quality: 1, ammoFrac: 1, medFrac: 1, morale: 1, terrain: 1 },
            { troops: defenderTroops, quality: 1, ammoFrac: 0.8, medFrac: 0.8, morale: 1, terrain: 1.1 },
          );
          sector.garrison[order.faction] = Math.round(battle.attackerLeft);
          sector.garrison[sector.control] = Math.round(battle.defenderLeft);
          if (battle.winner === 'attacker') {
            previousControl = sector.control;
            sector.control = order.faction;
            sector.controlStrength = 0.6;
          }
        }
      } else {
        sector.garrison[order.faction] = Math.max(0, Math.round((sector.garrison[order.faction] ?? 0) + order.allocated.troops));
      }
      return { ok: true, sectorId: order.target.id, previousControl };
    }

    if (order.type === 'resupply') {
      const template = ctx.graph
        .getTemplates()
        .find((tpl) => tpl.enabled && tpl.owner === order.faction && (tpl.origin === order.target.id || tpl.id === order.target.id));
      if (!template) return { ok: false };
      const dispatched = ctx.graph.dispatch(template.id, now);
      const retry = Math.max(0.05, this.config.resupplyRetryHours ?? 0.3);
      this.resupplyCooldown[template.id] = now + retry;
      if (!dispatched) return { ok: false };
      return { ok: true, convoy: dispatched };
    }

    // raid_convoy: abstract attack on the player FOB node when targeted directly.
    if (order.target.kind === 'node' && (ctx.fobNodeIds ?? []).includes(order.target.id)) {
      const battle = this.resolveBattle(
        { troops: order.allocated.troops, quality: 1, ammoFrac: 1, medFrac: 1, morale: 1, terrain: 1 },
        { troops: 1, quality: 1, ammoFrac: 0.8, medFrac: 0.8, morale: 0.9, terrain: 1.2 },
      );
      if (battle.winner !== 'attacker') return { ok: false };
      return { ok: true, fobNodeId: order.target.id };
    }

    // raid_convoy: abstract attack on a hostile convoy.
    const token =
      ctx.graph.getConvoy(order.target.id) ??
      (order.target.kind === 'convoy'
        ? ctx.graph.getConvoys().find((item) => item.owner !== order.faction && item.owner !== 'neutral' && item.owner !== 'saltworks') ?? null
        : null);
    if (!token) return { ok: false };
    const battle = this.resolveBattle(
      { troops: order.allocated.troops, quality: 1, ammoFrac: 1, medFrac: 1, morale: 1, terrain: 1 },
      { troops: token.escortSoldiers, quality: 1, ammoFrac: 0.8, medFrac: 0.8, morale: 0.8, terrain: 0.9 },
    );
    if (battle.winner !== 'attacker') return { ok: false };
    const destroyed = ctx.graph.destroyConvoy(token.id, now);
    if (!destroyed) return { ok: false };
    return { ok: true, convoy: destroyed };
  }

  /** Abstract battle with the calibrated k and step from content/campaign.json. */
  private resolveBattle(attacker: BattleForce, defender: BattleForce): BattleResult {
    return resolveBattle(
      attacker,
      defender,
      this.config.battleK ?? 1,
      this.config.battleStepHours ?? 0.05,
      this.config.battleMaxHours ?? 6,
    );
  }

  private trimHistory(): void {
    const active = this.orders.filter((order) => order.state === 'queued' || order.state === 'executing');
    const finished = this.orders.filter((order) => order.state !== 'queued' && order.state !== 'executing');
    const maxHistory = Math.max(1, this.config.maxHistory);
    const keptFinished = finished.slice(-maxHistory);
    this.orders = [...active, ...keptFinished].sort((a, b) => a.createdAt - b.createdAt);
  }
}
