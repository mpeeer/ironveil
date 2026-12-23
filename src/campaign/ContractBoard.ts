import type { FactionId, ResourceKind, ResourceStock, SectorId, SectorState } from '../types';
import type { ConvoyEvent, SupplyGraph } from '../logistics/SupplyGraph';
import { RESOURCE_KINDS } from '../logistics/SupplyGraph';
import type { CampaignDirector, DirectorEvent, OrderType } from './CampaignDirector';
import { applyLoyaltyDelta, type LoyaltyConfig } from './Loyalty';

/**
 * Contract board (milestone M3). Pure logic: no Three.js or DOM.
 *
 * Templates live in content/contracts.json. The board generates offers from
 * live campaign state, accepts them (recon first when intel is below the
 * requirement), activates them when the intel requirement is met, completes
 * them from convoy / recon / FOB events, and expires overdue contracts.
 * Contract rewards and consequences are data; `applyContractEffects` applies
 * them without a code branch per template.
 */

export type ContractKind = 'recon_sector' | 'ambush_convoy' | 'defend_fob' | 'resupply_run';
export type ContractState = 'offered' | 'accepted' | 'active' | 'complete' | 'failed' | 'expired';

export interface ContractTargetDef {
  sector?: SectorId;
  owner?: FactionId;
  templateId?: string;
  convoyTemplateId?: string;
  originNode?: string;
  destinationNode?: string;
  fob?: boolean;
}

export interface ContractEffectDef {
  type: 'faction.order' | 'loyalty' | 'sector.unrest';
  faction?: FactionId;
  order?: OrderType;
  /** Sector id, or 'target_sector' to use the contract target sector. */
  target?: string;
  priority?: number;
  reason?: string;
  sector?: SectorId;
  delta?: number;
}

export interface ContractRewards {
  supply?: Partial<ResourceStock>;
  standing?: Record<string, number>;
  loyalty?: Array<{ sector: SectorId; delta: number }>;
}

export interface ContractDef {
  id: string;
  kind: ContractKind;
  issuer: FactionId;
  title: string;
  brief: string;
  weight: number;
  target: ContractTargetDef;
  requirements: { minIntel?: number; intelTarget?: number; convoyExists?: boolean; fobExists?: boolean };
  winCondition?: { cargoDeniedPct?: number; cargoDeliveredPct?: number };
  windowHours: [number, number];
  rewards: ContractRewards;
  consequences: { complete: ContractEffectDef[]; fail: ContractEffectDef[] };
  cooldownHours?: number;
}

export interface Contract {
  id: string;
  templateId: string;
  kind: ContractKind;
  issuer: FactionId;
  title: string;
  brief: string;
  target: ContractTargetDef;
  requirements: ContractDef['requirements'];
  winCondition?: ContractDef['winCondition'];
  windowHours: [number, number];
  window: { startHours: number; endHours: number };
  rewards: ContractRewards;
  consequences: ContractDef['consequences'];
  cooldownHours: number;
  state: ContractState;
  progress: number;
  createdAt: number;
  acceptedAt: number | null;
  activatedAt: number | null;
  closedAt: number | null;
}

export interface ContractBoardConfig {
  maxOffered: number;
  offerHours: number;
  cooldownHours: number;
  replaceHours: number;
}

export interface BoardContext {
  campaignHours: number;
  /** Halcyon intel for a sector (0..100). */
  intelOf: (sectorId: SectorId) => number;
  sectorName: (sectorId: SectorId) => string;
  nodeName: (nodeId: string) => string;
  /** Number of built FOBs (M4). Gates defend_fob offers. */
  fobCount: number;
}

export interface BoardEvent {
  type: 'offered' | 'accepted' | 'activated' | 'completed' | 'failed' | 'expired';
  contract: Contract;
}

export interface ContractSaveState {
  contracts: Contract[];
  cooldowns: Record<string, number>;
  nextContractNumber: number;
  lastReplaceHours: number;
  standing: Record<string, number>;
}

export interface ContractEffectDeps {
  campaignHours: number;
  graph: SupplyGraph;
  /** Live sector state objects keyed by sector id. */
  states: Record<SectorId, SectorState>;
  director: CampaignDirector;
  loyalty: LoyaltyConfig;
  sectorNames: Record<string, string>;
  nodeNames: Record<string, string>;
  factionNames: Record<string, string>;
}

export interface ContractJournalDraft {
  day: number;
  t: number;
  type: string;
  text: string;
  faction?: string;
  magnitude?: number;
  sector?: string;
}

export interface AppliedContractEffects {
  journal: ContractJournalDraft[];
  directorEvents: DirectorEvent[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function cloneContract(contract: Contract): Contract {
  return {
    ...contract,
    target: { ...contract.target },
    requirements: { ...contract.requirements },
    winCondition: contract.winCondition ? { ...contract.winCondition } : undefined,
    windowHours: [contract.windowHours[0], contract.windowHours[1]],
    window: { ...contract.window },
    rewards: {
      supply: contract.rewards.supply ? { ...contract.rewards.supply } : undefined,
      standing: contract.rewards.standing ? { ...contract.rewards.standing } : undefined,
      loyalty: contract.rewards.loyalty ? contract.rewards.loyalty.map((entry) => ({ ...entry })) : undefined,
    },
    consequences: {
      complete: (contract.consequences.complete ?? []).map((effect) => ({ ...effect })),
      fail: (contract.consequences.fail ?? []).map((effect) => ({ ...effect })),
    },
  };
}

function manifestTotal(stock: Partial<ResourceStock> | undefined): number {
  if (!stock) return 0;
  return RESOURCE_KINDS.reduce((sum, res) => sum + Math.max(0, stock[res] ?? 0), 0);
}

function supplySummary(stock: Partial<ResourceStock> | undefined): string {
  if (!stock) return '';
  const parts: string[] = [];
  for (const res of RESOURCE_KINDS) {
    const amount = stock[res] ?? 0;
    if (amount > 0) parts.push(`${res.toUpperCase()} ${Math.round(amount)}`);
  }
  return parts.join(' · ');
}

function signed(value: number): string {
  const rounded = Math.round(value);
  return `${rounded >= 0 ? '+' : ''}${rounded}`;
}

export class ContractBoard {
  private contracts: Contract[] = [];
  private cooldowns: Record<string, number> = {};
  private nextContractNumber = 1;
  private lastReplaceHours = Number.NaN;
  private standing: Record<string, number> = {};
  private readonly defs: ContractDef[];

  constructor(defs: ContractDef[], private readonly config: ContractBoardConfig) {
    this.defs = defs.map((def) => ({
      ...def,
      target: { ...def.target },
      requirements: { ...def.requirements },
      winCondition: def.winCondition ? { ...def.winCondition } : undefined,
      windowHours: [def.windowHours[0], def.windowHours[1]],
      rewards: {
        supply: def.rewards.supply ? { ...def.rewards.supply } : undefined,
        standing: def.rewards.standing ? { ...def.rewards.standing } : undefined,
        loyalty: def.rewards.loyalty ? def.rewards.loyalty.map((entry) => ({ ...entry })) : undefined,
      },
      consequences: {
        complete: (def.consequences.complete ?? []).map((effect) => ({ ...effect })),
        fail: (def.consequences.fail ?? []).map((effect) => ({ ...effect })),
      },
    }));
  }

  reset(saved?: ContractSaveState | null): void {
    this.contracts = [];
    this.cooldowns = {};
    this.nextContractNumber = 1;
    this.lastReplaceHours = Number.NaN;
    this.standing = {};
    if (!saved) return;
    this.contracts = (saved.contracts ?? []).map((contract) => cloneContract(contract));
    this.cooldowns = { ...(saved.cooldowns ?? {}) };
    this.nextContractNumber = Math.max(1, Math.floor(saved.nextContractNumber || 1));
    this.lastReplaceHours = Number.isFinite(saved.lastReplaceHours) ? saved.lastReplaceHours : Number.NaN;
    this.standing = { ...(saved.standing ?? {}) };
  }

  serialize(): ContractSaveState {
    return {
      contracts: this.contracts.map((contract) => cloneContract(contract)),
      cooldowns: { ...this.cooldowns },
      nextContractNumber: this.nextContractNumber,
      lastReplaceHours: Number.isFinite(this.lastReplaceHours) ? this.lastReplaceHours : 0,
      standing: { ...this.standing },
    };
  }

  restore(state: ContractSaveState | null | undefined): void {
    this.reset(state ?? null);
  }

  getContracts(): Contract[] {
    return this.contracts;
  }

  getOffers(): Contract[] {
    return this.contracts.filter((contract) => contract.state === 'offered');
  }

  getOpen(): Contract[] {
    return this.contracts.filter((contract) => contract.state === 'accepted' || contract.state === 'active');
  }

  getStanding(): Record<string, number> {
    return { ...this.standing };
  }

  /** Runs expiry, activation and completion checks, then refills offers when due. */
  update(ctx: BoardContext): BoardEvent[] {
    const events: BoardEvent[] = [];
    for (const contract of this.contracts) this.evaluateContract(contract, ctx, events);
    this.generateOffers(ctx, events);
    return events;
  }

  /** Accepts an offered contract; activates it right away when the intel requirement is met. */
  accept(id: string, ctx: BoardContext): BoardEvent[] {
    const events: BoardEvent[] = [];
    const contract = this.contracts.find((item) => item.id === id && item.state === 'offered');
    if (!contract) return events;
    if (ctx.campaignHours > contract.window.endHours) {
      contract.state = 'expired';
      contract.closedAt = ctx.campaignHours;
      events.push({ type: 'expired', contract });
      return events;
    }
    contract.state = 'accepted';
    contract.acceptedAt = ctx.campaignHours;
    contract.window.endHours = ctx.campaignHours + Math.max(0.01, contract.windowHours[1]);
    events.push({ type: 'accepted', contract });
    this.evaluateContract(contract, ctx, events);
    return events;
  }

  /** Completes matching active ambush contracts from a destroyed convoy event. */
  notifyConvoyDestroyed(event: ConvoyEvent, ctx: BoardContext): BoardEvent[] {
    const events: BoardEvent[] = [];
    const need = manifestTotal(event.manifest);
    const denied = manifestTotal(event.denied ?? event.manifest);
    const deniedPct = need > 0 ? (denied / need) * 100 : 100;
    for (const contract of this.contracts) {
      if (contract.state !== 'active' || contract.kind !== 'ambush_convoy') continue;
      const target = contract.target;
      if (target.owner && event.owner !== target.owner) continue;
      if (target.templateId && event.templateId !== target.templateId) continue;
      const required = contract.winCondition?.cargoDeniedPct ?? 0;
      contract.progress = clamp(Math.max(contract.progress, deniedPct / 100), 0, 1);
      if (deniedPct + 0.001 >= required) this.complete(contract, ctx, events);
    }
    return events;
  }

  /** Completes matching active resupply contracts from an arrived convoy event. */
  notifyConvoyArrived(event: ConvoyEvent, ctx: BoardContext): BoardEvent[] {
    const events: BoardEvent[] = [];
    const templateId = event.templateId;
    for (const contract of this.contracts) {
      if (contract.state !== 'active' || contract.kind !== 'resupply_run') continue;
      const target = contract.target;
      const expected = target.convoyTemplateId ?? target.templateId;
      if (expected && templateId !== expected) continue;
      if (target.owner && event.owner !== target.owner) continue;
      if (target.destinationNode && event.destination !== target.destinationNode) continue;
      const delivered = manifestTotal(event.manifest);
      if (delivered <= 0) continue;
      contract.progress = 1;
      this.complete(contract, ctx, events);
    }
    return events;
  }

  /** Completes matching active defend_fob contracts. */
  notifyFobDefended(sectorId: SectorId, ctx: BoardContext): BoardEvent[] {
    const events: BoardEvent[] = [];
    for (const contract of this.contracts) {
      if (contract.state !== 'active' || contract.kind !== 'defend_fob') continue;
      if (contract.target.sector !== sectorId) continue;
      this.complete(contract, ctx, events);
    }
    return events;
  }

  /** Fails matching open defend_fob contracts when the FOB is destroyed. */
  notifyFobLost(sectorId: SectorId, ctx: BoardContext): BoardEvent[] {
    const events: BoardEvent[] = [];
    for (const contract of this.contracts) {
      if (contract.kind !== 'defend_fob') continue;
      if (contract.target.sector !== sectorId) continue;
      if (contract.state !== 'accepted' && contract.state !== 'active') continue;
      contract.state = 'failed';
      contract.closedAt = ctx.campaignHours;
      events.push({ type: 'failed', contract });
    }
    return events;
  }

  /**
   * Raises a defend_fob offer for a sector when an enemy raid targets the FOB
   * area. Replaces the oldest offer when the board is full.
   */
  triggerDefendFob(sectorId: SectorId, ctx: BoardContext): BoardEvent[] {
    const events: BoardEvent[] = [];
    const def = this.defs.find((item) => item.kind === 'defend_fob' && item.target.sector === sectorId);
    if (!def) return events;
    if (ctx.fobCount <= 0) return events;
    if (
      this.contracts.some(
        (contract) =>
          contract.templateId === def.id &&
          contract.target.sector === sectorId &&
          (contract.state === 'offered' || contract.state === 'accepted' || contract.state === 'active'),
      )
    ) {
      return events;
    }
    if ((this.cooldowns[def.id] ?? -Infinity) > ctx.campaignHours) return events;
    const offers = this.contracts.filter((contract) => contract.state === 'offered');
    if (offers.length >= Math.max(1, this.config.maxOffered)) {
      const oldest = offers.sort((a, b) => a.createdAt - b.createdAt)[0];
      oldest.state = 'expired';
      oldest.closedAt = ctx.campaignHours;
      events.push({ type: 'expired', contract: oldest });
    }
    const contract = this.createOffer(def, ctx);
    this.contracts.push(contract);
    events.push({ type: 'offered', contract });
    return events;
  }

  private evaluateContract(contract: Contract, ctx: BoardContext, events: BoardEvent[]): void {
    if (
      contract.state === 'complete' ||
      contract.state === 'failed' ||
      contract.state === 'expired'
    ) {
      return;
    }
    const now = ctx.campaignHours;
    if (now > contract.window.endHours) {
      if (contract.state === 'offered') {
        contract.state = 'expired';
        contract.closedAt = now;
        events.push({ type: 'expired', contract });
      } else {
        contract.state = 'failed';
        contract.closedAt = now;
        events.push({ type: 'failed', contract });
      }
      return;
    }

    const sectorId = contract.target.sector ?? '';
    const intel = sectorId ? ctx.intelOf(sectorId) : 0;

    if (contract.state === 'accepted') {
      const need = contract.requirements.minIntel ?? 0;
      contract.progress = need > 0 ? clamp(intel / need, 0, 1) : 1;
      if (intel + 0.001 >= need) {
        contract.state = 'active';
        contract.activatedAt = now;
        contract.progress = 0;
        events.push({ type: 'activated', contract });
      }
    }

    if (contract.state === 'active') {
      if (contract.kind === 'recon_sector') {
        const need = Math.max(1, contract.requirements.intelTarget ?? 100);
        contract.progress = clamp(intel / need, 0, 1);
        if (intel + 0.001 >= need) this.complete(contract, ctx, events);
      } else {
        const need = Math.max(1, contract.requirements.minIntel ?? 0);
        contract.progress = clamp(intel / need, 0, 1);
      }
    }
  }

  private complete(contract: Contract, ctx: BoardContext, events: BoardEvent[]): void {
    if (contract.state === 'complete') return;
    contract.state = 'complete';
    contract.progress = 1;
    contract.closedAt = ctx.campaignHours;
    this.cooldowns[contract.templateId] = ctx.campaignHours + Math.max(0.01, contract.cooldownHours);
    const standing = contract.rewards.standing ?? {};
    for (const [faction, delta] of Object.entries(standing)) {
      this.standing[faction] = (this.standing[faction] ?? 0) + delta;
    }
    events.push({ type: 'completed', contract });
  }

  private generateOffers(ctx: BoardContext, events: BoardEvent[]): void {
    const offered = this.contracts.filter((contract) => contract.state === 'offered').length;
    if (offered >= Math.max(1, this.config.maxOffered)) return;
    const due =
      !Number.isFinite(this.lastReplaceHours) ||
      ctx.campaignHours - this.lastReplaceHours >= Math.max(0, this.config.replaceHours);
    if (!due) return;
    this.lastReplaceHours = ctx.campaignHours;

    const candidates = this.defs
      .filter((def) => this.canOffer(def, ctx))
      .sort((a, b) => b.weight - a.weight);

    const slots = Math.max(1, this.config.maxOffered) - offered;
    for (let i = 0; i < candidates.length && i < slots; i++) {
      const contract = this.createOffer(candidates[i], ctx);
      this.contracts.push(contract);
      events.push({ type: 'offered', contract });
    }
  }

  private createOffer(def: ContractDef, ctx: BoardContext): Contract {
    const id = `con_${String(this.nextContractNumber).padStart(3, '0')}`;
    this.nextContractNumber++;
    const offerHours = Math.max(0.1, this.config.offerHours);
    return {
      id,
      templateId: def.id,
      kind: def.kind,
      issuer: def.issuer,
      title: def.title,
      brief: def.brief,
      target: { ...def.target },
      requirements: { ...def.requirements },
      winCondition: def.winCondition ? { ...def.winCondition } : undefined,
      windowHours: [def.windowHours[0], def.windowHours[1]],
      window: { startHours: ctx.campaignHours, endHours: ctx.campaignHours + offerHours },
      rewards: {
        supply: def.rewards.supply ? { ...def.rewards.supply } : undefined,
        standing: def.rewards.standing ? { ...def.rewards.standing } : undefined,
        loyalty: def.rewards.loyalty ? def.rewards.loyalty.map((entry) => ({ ...entry })) : undefined,
      },
      consequences: {
        complete: def.consequences.complete.map((effect) => ({ ...effect })),
        fail: def.consequences.fail.map((effect) => ({ ...effect })),
      },
      cooldownHours: def.cooldownHours ?? this.config.cooldownHours,
      state: 'offered',
      progress: 0,
      createdAt: ctx.campaignHours,
      acceptedAt: null,
      activatedAt: null,
      closedAt: null,
    };
  }

  private canOffer(def: ContractDef, ctx: BoardContext): boolean {
    const now = ctx.campaignHours;
    if ((this.cooldowns[def.id] ?? -Infinity) > now) return false;
    if (
      this.contracts.some(
        (contract) =>
          contract.templateId === def.id &&
          (contract.state === 'offered' || contract.state === 'accepted' || contract.state === 'active'),
      )
    ) {
      return false;
    }
    if (def.kind === 'defend_fob' && ctx.fobCount <= 0) return false;
    if (def.kind === 'recon_sector' && def.target.sector) {
      if (ctx.intelOf(def.target.sector) >= (def.requirements.intelTarget ?? 100)) return false;
    }
    return true;
  }
}

/**
 * Applies a contract result: rewards to the issuer depot, loyalty changes,
 * consequence orders and loyalty/unrest effects. Returns journal drafts and
 * director events for the caller to show and persist.
 */
export function applyContractEffects(
  contract: Contract,
  outcome: 'complete' | 'fail',
  deps: ContractEffectDeps,
): AppliedContractEffects {
  const journal: ContractJournalDraft[] = [];
  const directorEvents: DirectorEvent[] = [];
  const day = Math.floor(deps.campaignHours / 24);
  const t = Math.round(deps.campaignHours * 100) / 100;
  const sectorName = (id: SectorId) => deps.sectorNames[id] ?? id;

  if (outcome === 'fail') {
    journal.push({
      day,
      t,
      type: 'contract_failed',
      text: `Contract failed: ${contract.title}.`,
      magnitude: 1,
    });
    for (const effect of contract.consequences.fail ?? []) {
      applyEffect(effect, contract, deps, journal, directorEvents, day, t);
    }
    return { journal, directorEvents };
  }

  // Rewards: supply goes to the issuer's depot.
  const rewardParts: string[] = [];
  const supplyText = supplySummary(contract.rewards.supply);
  if (supplyText) {
    const depot = deps.graph
      .getNodes()
      .find((node) => node.kind === 'depot' && node.owner === contract.issuer && node.operational);
    if (depot) {
      for (const res of RESOURCE_KINDS as ResourceKind[]) {
        const amount = contract.rewards.supply?.[res] ?? 0;
        if (amount <= 0) continue;
        depot.stock[res] = clamp(depot.stock[res] + amount, 0, depot.capacity[res]);
      }
      rewardParts.push(`${supplyText} to ${depot.name}`);
    }
  }
  const standing = contract.rewards.standing ?? {};
  for (const [faction, delta] of Object.entries(standing)) {
    rewardParts.push(`${deps.factionNames[faction] ?? faction} standing ${signed(delta)}`);
  }
  journal.push({
    day,
    t,
    type: 'contract_complete',
    text: `Contract complete: ${contract.title}.${rewardParts.length > 0 ? ` Reward: ${rewardParts.join(' · ')}.` : ''}`,
    magnitude: 1,
  });

  for (const entry of contract.rewards.loyalty ?? []) {
    const state = deps.states[entry.sector];
    if (!state) continue;
    const applied = applyLoyaltyDelta(state, entry.delta, deps.loyalty);
    journal.push({
      day,
      t,
      type: 'loyalty',
      text: `Loyalty: ${sectorName(entry.sector)} ${Math.round(applied.before)} → ${Math.round(applied.after)} (${signed(applied.delta)}, ${contract.title}).`,
      sector: entry.sector,
      magnitude: applied.delta,
    });
  }

  for (const effect of contract.consequences.complete ?? []) {
    applyEffect(effect, contract, deps, journal, directorEvents, day, t);
  }

  return { journal, directorEvents };
}

function applyEffect(
  effect: ContractEffectDef,
  contract: Contract,
  deps: ContractEffectDeps,
  journal: ContractJournalDraft[],
  directorEvents: DirectorEvent[],
  day: number,
  t: number,
): void {
  if (effect.type === 'faction.order') {
    if (!effect.faction || !effect.order) return;
    const targetId = !effect.target || effect.target === 'target_sector' ? contract.target.sector ?? '' : effect.target;
    if (!targetId) return;
    const order = deps.director.enqueueOrder(
      effect.faction,
      effect.order,
      { kind: 'sector', id: targetId },
      effect.priority ?? 0.7,
      effect.reason ?? 'contract',
      deps.campaignHours,
    );
    if (order) directorEvents.push({ type: 'order_created', order });
    return;
  }
  if (effect.type === 'loyalty') {
    if (!effect.sector) return;
    const state = deps.states[effect.sector];
    if (!state) return;
    const applied = applyLoyaltyDelta(state, effect.delta ?? 0, deps.loyalty);
    journal.push({
      day,
      t,
      type: 'loyalty',
      text: `Loyalty: ${deps.sectorNames[effect.sector] ?? effect.sector} ${Math.round(applied.before)} → ${Math.round(applied.after)} (${signed(applied.delta)}, ${contract.title}).`,
      sector: effect.sector,
      magnitude: applied.delta,
    });
    return;
  }
  if (effect.type === 'sector.unrest') {
    if (!effect.sector) return;
    const state = deps.states[effect.sector];
    if (!state) return;
    const before = state.unrest;
    state.unrest = clamp(state.unrest + (effect.delta ?? 0), 0, 1);
    journal.push({
      day,
      t,
      type: 'unrest',
      text: `Unrest: ${deps.sectorNames[effect.sector] ?? effect.sector} ${Math.round(before * 100)}% → ${Math.round(state.unrest * 100)}% (${contract.title}).`,
      sector: effect.sector,
      magnitude: Math.round((state.unrest - before) * 100),
    });
  }
}
