import type { SectorId, SectorState, SectorTier } from '../types';
import { assignSectorTier, findSectorAt } from './SectorState';
import { initialSectorStates, type SectorDef, type WorldModel } from './WorldGen';

export interface SectorRuntime {
  def: SectorDef;
  state: SectorState;
  tier: SectorTier;
  visited: boolean;
}

export interface StreamingSnapshot {
  activeSectorId: SectorId | null;
  sectors: Array<{
    id: SectorId;
    name: string;
    tier: SectorTier;
    visited: boolean;
    control: string;
    loyalty: number;
    intel: number;
  }>;
}

/**
 * Assigns Live / Warm / Cold / Frozen tiers to the slice sectors as the
 * player moves, and keeps per-sector state for the save file. The slice uses
 * the existing valley terrain, so a tier change needs no mesh load; the
 * update only records the transition and (re)enables sector-level logic.
 */
export class Streaming {
  private readonly sectors = new Map<SectorId, SectorRuntime>();
  private activeId: SectorId | null = null;

  constructor(private readonly world: WorldModel) {
    this.reset();
  }

  reset(savedStates?: Record<SectorId, SectorState>, visited?: readonly SectorId[]): void {
    const baseline = initialSectorStates(this.world);
    const visitedSet = new Set<SectorId>(visited ?? []);
    this.sectors.clear();
    for (const def of this.world.sectors) {
      const state = savedStates?.[def.id] ?? baseline[def.id];
      const isVisited = visitedSet.has(def.id);
      this.sectors.set(def.id, {
        def,
        state: savedStates?.[def.id] ?? structuredCloneState(state),
        tier: isVisited ? 'cold' : 'frozen',
        visited: isVisited,
      });
    }
    // The home sector is always the starting sector and is marked visited.
    const home = this.world.sectors.find((s) => s.id === 'duskwatch:home') ?? this.world.sectors[0];
    if (home) {
      const entry = this.sectors.get(home.id);
      if (entry) entry.visited = true;
    }
    this.activeId = null;
  }

  /** Updates tiers for the player's world position. Returns changed sector ids. */
  update(x: number, z: number): SectorId[] {
    const { live, warm } = this.world.campaign.tierRadii;
    const changed: SectorId[] = [];
    const containing = findSectorAt(this.world.sectors, x, z);
    const nextActive = containing?.id ?? null;

    for (const entry of this.sectors.values()) {
      const next = assignSectorTier(entry.def.bounds, x, z, live, warm, entry.visited);
      if (next === 'live') entry.visited = true;
      if (entry.tier !== next) {
        entry.tier = next;
        changed.push(entry.def.id);
      }
    }
    this.activeId = nextActive;
    return changed;
  }

  get activeSectorId(): SectorId | null {
    return this.activeId;
  }

  getSectorAt(x: number, z: number): SectorRuntime | null {
    const def = findSectorAt(this.world.sectors, x, z);
    if (!def) return null;
    return this.sectors.get(def.id) ?? null;
  }

  getRuntime(id: SectorId): SectorRuntime | null {
    return this.sectors.get(id) ?? null;
  }

  /**
   * Live sector state objects for campaign systems (intel, director, contracts,
   * loyalty). They mutate the stored state in place; callers must not replace
   * the objects.
   */
  getStateRefs(): Record<SectorId, SectorState> {
    const out: Record<SectorId, SectorState> = {};
    for (const entry of this.sectors.values()) out[entry.def.id] = entry.state;
    return out;
  }

  /** Sector state map for the save file (cloned, safe to serialize). */
  getStates(): Record<SectorId, SectorState> {
    const out: Record<SectorId, SectorState> = {};
    for (const entry of this.sectors.values()) {
      out[entry.def.id] = structuredCloneState(entry.state);
    }
    return out;
  }

  getVisited(): SectorId[] {
    return [...this.sectors.values()].filter((entry) => entry.visited).map((entry) => entry.def.id);
  }

  getSnapshot(): StreamingSnapshot {
    return {
      activeSectorId: this.activeId,
      sectors: [...this.sectors.values()].map((entry) => ({
        id: entry.def.id,
        name: entry.def.name,
        tier: entry.tier,
        visited: entry.visited,
        control: entry.state.control,
        loyalty: entry.state.loyalty,
        intel: entry.state.intel.halcyon,
      })),
    };
  }
}

function structuredCloneState(state: SectorState): SectorState {
  return {
    control: state.control,
    controlStrength: state.controlStrength,
    loyalty: state.loyalty,
    unrest: state.unrest,
    intel: { ...state.intel },
    garrison: { ...state.garrison },
    alert: state.alert,
    lastEventAt: state.lastEventAt,
  };
}
