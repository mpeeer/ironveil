import type { ResourceStock, Vector3Like } from '../types';
import type { FobConfig, FobModuleDef } from '../campaign/WorldGen';
import { RESOURCE_KINDS, type SupplyGraph } from './SupplyGraph';

/**
 * Forward Operating Base (milestone M4). Pure logic: no Three.js or DOM.
 *
 * One FOB site (content/sites.json `fob` block). The player surveys the site,
 * then builds modules in order by holding E when the site stock has the cost.
 * The FOB becomes a supply node on the graph so Halcyon convoys deliver to it.
 * Built modules drain upkeep per campaign hour; if the stock cannot pay, the
 * newest modules go offline first. A raid damages the FOB: above the offline
 * health threshold modules stay up at reduced health, below it they go offline
 * until the player repairs with parts.
 */

export interface FobModuleState {
  id: string;
  built: boolean;
  progress: number;
  online: boolean;
}

export interface FobSaveState {
  surveyed: boolean;
  destroyed: boolean;
  health: number;
  modules: Array<{ id: string; built: boolean; progress: number }>;
  lastUpkeepHours: number;
  repairProgress: number;
  nodeStock: ResourceStock;
  nodeOperational: boolean;
}

export interface FobEffects {
  cacheStorage: boolean;
  armoryResupply: boolean;
  aidStationHeal: boolean;
  helipad: boolean;
  radioMast: boolean;
}

export type FobPromptAction = 'survey' | 'build' | 'repair' | 'blocked';

export interface FobPrompt {
  action: FobPromptAction;
  moduleId: string | null;
  label: string;
  hint: string;
  progress: number;
  buildSec: number;
}

export interface FobEvent {
  type: 'surveyed' | 'module_built' | 'repaired' | 'raid' | 'fob_lost' | 'upkeep_shortage';
  moduleId?: string;
  name?: string;
  healthBefore?: number;
  healthAfter?: number;
  destroyed?: boolean;
  offline?: string[];
}

export interface FobUpdateOptions {
  player: { x: number; z: number } | null;
  holding: boolean;
  graph: SupplyGraph;
}

export interface FobUpdateResult {
  events: FobEvent[];
  prompt: FobPrompt | null;
}

export interface FobStatus {
  surveyed: boolean;
  destroyed: boolean;
  health: number;
  nodeId: string;
  sector: string;
  pos: [number, number];
  modules: Array<{ id: string; name: string; built: boolean; progress: number; online: boolean }>;
  effects: FobEffects;
  nextModuleId: string | null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function emptyStock(): ResourceStock {
  return { fuel: 0, ammo: 0, meds: 0, parts: 0, replacements: 0 };
}

function copyStock(stock: ResourceStock): ResourceStock {
  return { ...stock };
}

function covers(stock: ResourceStock, cost: Partial<ResourceStock>): boolean {
  for (const res of RESOURCE_KINDS) {
    const amount = cost[res] ?? 0;
    if (amount > 0 && stock[res] + 1e-9 < amount) return false;
  }
  return true;
}

function costText(cost: Partial<ResourceStock>): string {
  const parts: string[] = [];
  for (const res of RESOURCE_KINDS) {
    const amount = cost[res] ?? 0;
    if (amount > 0) parts.push(`${Math.round(amount)} ${res.toUpperCase()}`);
  }
  return parts.join(' · ');
}

function missingText(stock: ResourceStock, cost: Partial<ResourceStock>): string {
  const parts: string[] = [];
  for (const res of RESOURCE_KINDS) {
    const amount = cost[res] ?? 0;
    if (amount > 0 && stock[res] + 1e-9 < amount) {
      parts.push(`${res.toUpperCase()} ${Math.floor(stock[res])}/${Math.round(amount)}`);
    }
  }
  return parts.join(' · ');
}

export class FobSystem {
  private surveyed = false;
  private destroyed = false;
  private health = 1;
  private modules: FobModuleState[] = [];
  private lastUpkeepHours = Number.NaN;
  private repairProgress = 0;
  private lastOfflineKey = '';
  private readonly moduleDefs: FobModuleDef[];

  constructor(
    private readonly config: FobConfig,
    moduleDefs: FobModuleDef[],
  ) {
    this.moduleDefs = moduleDefs.filter((def) => def.id !== 'survey');
    this.reset();
  }

  get nodeId(): string {
    return this.config.node.id;
  }

  get siteId(): string {
    return this.config.siteId;
  }

  get sectorId(): string {
    return this.config.node.sector;
  }

  get pos(): [number, number] {
    return [this.config.node.pos[0], this.config.node.pos[1]];
  }

  get isSurveyed(): boolean {
    return this.surveyed && !this.destroyed;
  }

  get isDestroyed(): boolean {
    return this.destroyed;
  }

  reset(): void {
    this.surveyed = false;
    this.destroyed = false;
    this.health = 1;
    this.modules = this.moduleDefs.map((def) => ({ id: def.id, built: false, progress: 0, online: false }));
    this.lastUpkeepHours = Number.NaN;
    this.repairProgress = 0;
    this.lastOfflineKey = '';
  }

  serialize(): FobSaveState {
    const node = this.lastNodeStock;
    return {
      surveyed: this.surveyed,
      destroyed: this.destroyed,
      health: this.health,
      modules: this.modules.map((m) => ({ id: m.id, built: m.built, progress: m.progress })),
      lastUpkeepHours: Number.isFinite(this.lastUpkeepHours) ? this.lastUpkeepHours : 0,
      repairProgress: this.repairProgress,
      nodeStock: copyStock(node),
      nodeOperational: !this.destroyed && this.surveyed,
    };
  }

  /** Last observed node stock, kept so serialize() works without the graph. */
  private lastNodeStock: ResourceStock = emptyStock();

  restore(state: FobSaveState | null | undefined, graph: SupplyGraph): void {
    this.reset();
    if (!state) return;
    this.surveyed = Boolean(state.surveyed);
    this.destroyed = Boolean(state.destroyed);
    this.health = clamp(Number.isFinite(state.health) ? state.health : 1, 0, 1);
    this.repairProgress = clamp(Number.isFinite(state.repairProgress) ? state.repairProgress : 0, 0, 1);
    this.lastUpkeepHours = Number.isFinite(state.lastUpkeepHours) ? state.lastUpkeepHours : Number.NaN;
    const saved = Array.isArray(state.modules) ? state.modules : [];
    for (const module of this.modules) {
      const entry = saved.find((item) => item.id === module.id);
      if (!entry) continue;
      module.built = Boolean(entry.built);
      module.progress = clamp(Number.isFinite(entry.progress) ? entry.progress : 0, 0, 1);
      module.online = module.built;
    }
    if (this.health <= this.config.offlineHealth) {
      for (const module of this.modules) module.online = false;
    }
    if (this.surveyed && !this.destroyed) {
      const stock = state.nodeStock ? copyStock(state.nodeStock) : emptyStock();
      this.lastNodeStock = stock;
      graph.addNode(this.config.node, { stock, operational: state.nodeOperational !== false });
    }
  }

  getStatus(): FobStatus {
    return {
      surveyed: this.surveyed,
      destroyed: this.destroyed,
      health: this.health,
      nodeId: this.nodeId,
      sector: this.sectorId,
      pos: this.pos,
      modules: this.modules.map((m) => ({
        id: m.id,
        name: this.defFor(m.id)?.name ?? m.id,
        built: m.built,
        progress: m.progress,
        online: m.online,
      })),
      effects: this.getEffects(),
      nextModuleId: this.nextModule()?.id ?? null,
    };
  }

  getEffects(): FobEffects {
    const up = this.surveyed && !this.destroyed && this.health > this.config.offlineHealth;
    const on = (id: string): boolean => up && this.modules.some((m) => m.id === id && m.built && m.online);
    return {
      cacheStorage: on('supply_cache'),
      armoryResupply: on('armory'),
      aidStationHeal: on('aid_station'),
      helipad: on('helipad'),
      radioMast: on('radio_mast'),
    };
  }

  isNear(pos: Vector3Like): boolean {
    return Math.hypot(pos.x - this.config.node.pos[0], pos.z - this.config.node.pos[1]) <= this.config.siteRadiusM;
  }

  private defFor(id: string): FobModuleDef | undefined {
    return this.moduleDefs.find((def) => def.id === id);
  }

  private nextModule(): FobModuleState | null {
    return this.modules.find((m) => !m.built) ?? null;
  }

  /**
   * Advances build/repair progress and upkeep, and returns the current site
   * prompt for the player position. `holding` is the player's E key.
   */
  update(dtSec: number, campaignHours: number, opts: FobUpdateOptions): FobUpdateResult {
    const events: FobEvent[] = [];
    const { graph } = opts;

    this.tickUpkeep(campaignHours, graph, events);

    const prompt = this.buildPrompt(opts.player, graph);
    if (prompt && opts.holding && (prompt.action === 'survey' || prompt.action === 'build' || prompt.action === 'repair')) {
      if (prompt.action === 'survey') {
        this.survey(graph, events);
      } else if (prompt.action === 'build' && prompt.moduleId) {
        const module = this.modules.find((m) => m.id === prompt.moduleId);
        const def = this.defFor(prompt.moduleId);
        const node = graph.getNode(this.nodeId);
        if (module && def && node) {
          const duration = Math.max(0.01, def.buildSec);
          module.progress = clamp(module.progress + Math.max(0, dtSec) / duration, 0, 1);
          if (module.progress >= 1 && covers(node.stock, def.cost)) {
            for (const res of RESOURCE_KINDS) {
              const amount = def.cost[res] ?? 0;
              if (amount > 0) node.stock[res] = clamp(node.stock[res] - amount, 0, node.capacity[res]);
            }
            module.built = true;
            module.progress = 1;
            module.online = true;
            this.syncNodeStock(graph);
            events.push({ type: 'module_built', moduleId: def.id, name: def.name });
          }
        }
      } else if (prompt.action === 'repair') {
        const node = graph.getNode(this.nodeId);
        if (node) {
          this.repairProgress = clamp(this.repairProgress + Math.max(0, dtSec) / Math.max(0.01, this.config.repairSec), 0, 1);
          if (this.repairProgress >= 1 && covers(node.stock, this.config.repairCost)) {
            for (const res of RESOURCE_KINDS) {
              const amount = this.config.repairCost[res] ?? 0;
              if (amount > 0) node.stock[res] = clamp(node.stock[res] - amount, 0, node.capacity[res]);
            }
            this.health = 1;
            this.repairProgress = 0;
            for (const module of this.modules) if (module.built) module.online = true;
            this.lastOfflineKey = '';
            this.syncNodeStock(graph);
            events.push({ type: 'repaired', healthBefore: 0, healthAfter: 1 });
          }
        }
      }
    }

    const nextPrompt = this.buildPrompt(opts.player, graph);
    return { events, prompt: nextPrompt };
  }

  private survey(graph: SupplyGraph, events: FobEvent[]): void {
    this.surveyed = true;
    this.destroyed = false;
    this.health = 1;
    this.repairProgress = 0;
    this.lastUpkeepHours = Number.NaN;
    for (const module of this.modules) {
      module.built = false;
      module.progress = 0;
      module.online = false;
    }
    this.lastNodeStock = emptyStock();
    graph.addNode(this.config.node, { stock: copyStock(this.lastNodeStock), operational: true });
    events.push({ type: 'surveyed' });
  }

  private buildPrompt(player: { x: number; z: number } | null, graph: SupplyGraph): FobPrompt | null {
    if (!player) return null;
    if (Math.hypot(player.x - this.config.node.pos[0], player.z - this.config.node.pos[1]) > this.config.siteRadiusM) return null;
    if (!this.surveyed || this.destroyed) {
      return {
        action: 'survey',
        moduleId: 'survey',
        label: 'SURVEY FOB SITE',
        hint: 'HOLD E TO MARK SITE · ENABLES CONVOY SUPPLY',
        progress: 0,
        buildSec: 0,
      };
    }
    const node = graph.getNode(this.nodeId);
    const stock = node?.stock ?? emptyStock();
    if (this.health < 1) {
      const ok = covers(stock, this.config.repairCost);
      const pct = Math.round(this.health * 100);
      return {
        action: ok ? 'repair' : 'blocked',
        moduleId: null,
        label: `REPAIR FOB ALPHA · ${pct}%`,
        hint: ok ? `HOLD E TO REPAIR · ${costText(this.config.repairCost)}` : `NEED PARTS · ${missingText(stock, this.config.repairCost)}`,
        progress: this.repairProgress,
        buildSec: this.config.repairSec,
      };
    }
    const next = this.nextModule();
    if (!next) return null;
    const def = this.defFor(next.id);
    if (!def) return null;
    const ok = covers(stock, def.cost);
    const cost = costText(def.cost);
    return {
      action: ok ? 'build' : 'blocked',
      moduleId: def.id,
      label: `BUILD ${def.name.toUpperCase()}`,
      hint: ok ? `HOLD E · ${def.buildSec} S · ${cost}` : `NEED ${missingText(stock, def.cost)}`,
      progress: next.progress,
      buildSec: def.buildSec,
    };
  }

  private tickUpkeep(campaignHours: number, graph: SupplyGraph, events: FobEvent[]): void {
    if (!this.surveyed || this.destroyed) {
      this.lastUpkeepHours = Number.NaN;
      return;
    }
    if (!Number.isFinite(this.lastUpkeepHours)) {
      this.lastUpkeepHours = campaignHours;
      this.syncNodeStock(graph);
      return;
    }
    const dtHours = campaignHours - this.lastUpkeepHours;
    if (!(dtHours > 0)) {
      this.syncNodeStock(graph);
      return;
    }
    this.lastUpkeepHours = campaignHours;
    const node = graph.getNode(this.nodeId);
    if (!node) {
      this.syncNodeStock(graph);
      return;
    }

    const built = this.modules.filter((m) => m.built);
    let online: FobModuleState[] = [];
    if (this.health > this.config.offlineHealth) {
      online = built.slice();
      const fits = (): boolean =>
        RESOURCE_KINDS.every((res) => {
          const rate = this.config.upkeepPerHourPerModule[res] ?? 0;
          return rate <= 0 || node.stock[res] + 1e-9 >= online.length * rate * dtHours;
        });
      while (online.length > 0 && !fits()) online.pop();
      for (const res of RESOURCE_KINDS) {
        const rate = this.config.upkeepPerHourPerModule[res] ?? 0;
        if (rate <= 0 || online.length === 0) continue;
        const drain = online.length * rate * dtHours;
        node.stock[res] = clamp(node.stock[res] - drain, 0, node.capacity[res]);
      }
    }

    const onlineSet = new Set(online.map((m) => m.id));
    for (const module of this.modules) module.online = module.built && onlineSet.has(module.id);
    const offline = this.modules.filter((m) => m.built && !m.online).map((m) => m.id);
    const key = offline.join(',');
    if (key !== this.lastOfflineKey) {
      this.lastOfflineKey = key;
      if (offline.length > 0) events.push({ type: 'upkeep_shortage', offline });
    }
    this.syncNodeStock(graph);
  }

  private syncNodeStock(graph: SupplyGraph): void {
    const node = graph.getNode(this.nodeId);
    if (node) this.lastNodeStock = copyStock(node.stock);
  }

  /** A raid hits the FOB: damages it, or destroys it when health reaches zero. */
  applyRaid(): FobEvent[] {
    if (!this.surveyed || this.destroyed) return [];
    const before = this.health;
    this.health = Math.round(clamp(this.health - Math.max(0, this.config.raidDamage), 0, 1) * 10000) / 10000;
    if (this.health <= 0) {
      this.destroyed = true;
      this.surveyed = false;
      this.health = 0;
      this.repairProgress = 0;
      for (const module of this.modules) {
        module.built = false;
        module.progress = 0;
        module.online = false;
      }
      this.lastOfflineKey = '';
      this.lastNodeStock = emptyStock();
      return [{ type: 'fob_lost', healthBefore: before, healthAfter: 0, destroyed: true }];
    }
    const offline: string[] = [];
    if (this.health <= this.config.offlineHealth) {
      for (const module of this.modules) {
        if (module.built) {
          module.online = false;
          offline.push(module.id);
        }
      }
      this.lastOfflineKey = offline.join(',');
    }
    return [{ type: 'raid', healthBefore: before, healthAfter: this.health, destroyed: false, offline }];
  }

  /** Removes the FOB node from the graph when it is lost. */
  removeNode(graph: SupplyGraph): void {
    graph.removeNode(this.nodeId);
  }
}
