import type { SectorBounds, SectorId, SectorState } from '../types';
import { addIntel, distanceToSector, intelBand, sectorContains } from '../campaign/SectorState';

/**
 * Player intel per sector (milestone M3).
 *
 * Pure logic: no Three.js, Rapier or DOM. Direct sight or an aimed optic raises
 * Halcyon intel in the sector the player watches. Intel decays when the sector
 * stays unobserved past the grace period. Map reveal bands come from
 * `intelBand()`: 20 sites, 40 convoys and garrison, 60 stock, 80 live tracking.
 */

export interface IntelConfig {
  sightRangeM: number;
  sightGainPerSec: number;
  opticRangeMult: number;
  opticGainMult: number;
  edgeRangeM: number;
  decayPerHour: number;
  observeGraceSec: number;
  /** Real seconds per campaign hour (campaignDaySeconds / 24). */
  secondsPerHour: number;
}

export interface IntelSector {
  id: SectorId;
  bounds: SectorBounds;
}

export interface IntelUpdateArgs {
  dtSec: number;
  dtHours: number;
  campaignHours: number;
  player: { x: number; z: number };
  sectors: readonly IntelSector[];
  /** Live sector state objects (mutated in place). */
  states: Record<SectorId, SectorState>;
  /** True while aiming through an optic or binoculars. */
  optic: boolean;
}

export interface IntelEvent {
  sectorId: SectorId;
  intel: number;
  band: number;
  bandChanged: boolean;
}

export interface IntelSaveState {
  lastObserved: Record<string, number>;
  bands: Record<string, number>;
}

export class IntelSystem {
  private lastObserved: Record<string, number> = {};
  private bands: Record<string, number> = {};

  constructor(private readonly config: IntelConfig) {}

  reset(saved?: IntelSaveState | null): void {
    this.lastObserved = {};
    this.bands = {};
    if (!saved) return;
    for (const [id, value] of Object.entries(saved.lastObserved ?? {})) {
      if (typeof value === 'number' && Number.isFinite(value)) this.lastObserved[id] = value;
    }
    for (const [id, value] of Object.entries(saved.bands ?? {})) {
      if (typeof value === 'number' && Number.isFinite(value)) this.bands[id] = value;
    }
  }

  /** Intel points per real second for a point relative to a sector (0 = not observed). */
  rateFor(x: number, z: number, sector: IntelSector, optic: boolean): number {
    const inside = sectorContains(sector.bounds, x, z);
    const dist = distanceToSector(sector.bounds, x, z);
    const edgeRange = Math.max(0.01, this.config.edgeRangeM) * (optic ? this.config.opticRangeMult : 1);
    if (!inside && dist > edgeRange) return 0;
    const fade = inside ? 1 : 1 - (dist / edgeRange) * 0.6;
    const opticMult = optic ? this.config.opticGainMult : 1;
    return this.config.sightGainPerSec * fade * opticMult;
  }

  /** Gains intel in observed sectors, decays unobserved ones and reports band changes. */
  update(args: IntelUpdateArgs): IntelEvent[] {
    const { dtSec, dtHours, campaignHours, player, sectors, states, optic } = args;
    const events: IntelEvent[] = [];
    const graceHours = this.config.observeGraceSec / Math.max(1, this.config.secondsPerHour);

    for (const sector of sectors) {
      const state = states[sector.id];
      if (!state) continue;
      const rate = this.rateFor(player.x, player.z, sector, optic);
      if (rate > 0) {
        this.lastObserved[sector.id] = campaignHours;
        const beforeBand = intelBand(state.intel.halcyon);
        if (state.intel.halcyon < 100) addIntel(state, 'halcyon', rate * dtSec);
        const band = intelBand(state.intel.halcyon);
        if (band !== beforeBand) {
          this.bands[sector.id] = band;
          events.push({ sectorId: sector.id, intel: state.intel.halcyon, band, bandChanged: true });
        }
        continue;
      }
      const last = this.lastObserved[sector.id];
      if (last === undefined || !(dtHours > 0)) continue;
      if (campaignHours - last > graceHours && state.intel.halcyon > 0) {
        addIntel(state, 'halcyon', -this.config.decayPerHour * dtHours);
      }
    }
    return events;
  }

  serialize(): IntelSaveState {
    return { lastObserved: { ...this.lastObserved }, bands: { ...this.bands } };
  }

  restore(state: IntelSaveState | null | undefined): void {
    this.reset(state ?? null);
  }
}
