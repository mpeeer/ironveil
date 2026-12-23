import type {
  FactionId,
  IntelMap,
  SectorBounds,
  SectorId,
  SectorState,
  SectorTier,
} from '../types';

/**
 * Pure sector state helpers. No Three.js, Rapier or DOM imports, so this file
 * can run in Node tests and in the browser.
 */

const FACTION_IDS: readonly FactionId[] = ['halcyon', 'cinder', 'saltworks', 'neutral'];

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function createIntel(
  halcyon = 0,
  cinder = 0,
  saltworks = 0,
  neutral = 0,
): IntelMap {
  return { halcyon, cinder, saltworks, neutral };
}

export function defaultSectorState(): SectorState {
  return {
    control: 'neutral',
    controlStrength: 0.5,
    loyalty: 50,
    unrest: 0,
    intel: createIntel(),
    garrison: {},
    alert: 0,
    lastEventAt: 0,
  };
}

/** Builds a complete sector state from a partial initial definition. */
export function createSectorState(init: Partial<SectorState> = {}): SectorState {
  const base = defaultSectorState();
  const intel = createIntel();
  if (init.intel) {
    for (const faction of FACTION_IDS) {
      const value = init.intel[faction];
      if (typeof value === 'number' && Number.isFinite(value)) intel[faction] = clamp(value, 0, 100);
    }
  }
  const garrison: Record<string, number> = {};
  if (init.garrison) {
    for (const [faction, count] of Object.entries(init.garrison)) {
      if (typeof count === 'number' && Number.isFinite(count)) garrison[faction] = Math.max(0, Math.floor(count));
    }
  }
  return {
    control: init.control ?? base.control,
    controlStrength: clamp(init.controlStrength ?? base.controlStrength, 0, 1),
    loyalty: clamp(init.loyalty ?? base.loyalty, 0, 100),
    unrest: clamp(init.unrest ?? base.unrest, 0, 1),
    intel,
    garrison,
    alert: clamp(init.alert ?? base.alert, 0, 1),
    lastEventAt: init.lastEventAt ?? base.lastEventAt,
  };
}

export function cloneSectorState(state: SectorState): SectorState {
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

/** True when a world point lies inside the sector bounds. */
export function sectorContains(bounds: SectorBounds, x: number, z: number): boolean {
  return x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ;
}

/** Distance from a world point to the nearest edge of the sector bounds (0 inside). */
export function distanceToSector(bounds: SectorBounds, x: number, z: number): number {
  const dx = x < bounds.minX ? bounds.minX - x : x > bounds.maxX ? x - bounds.maxX : 0;
  const dz = z < bounds.minZ ? bounds.minZ - z : z > bounds.maxZ ? z - bounds.maxZ : 0;
  return Math.hypot(dx, dz);
}

export function distanceToSectorCenter(center: readonly [number, number], x: number, z: number): number {
  return Math.hypot(center[0] - x, center[1] - z);
}

/** Applies an intel gain or loss for one faction, clamped to 0..100. */
export function addIntel(state: SectorState, faction: FactionId, delta: number): number {
  const next = clamp(state.intel[faction] + delta, 0, 100);
  state.intel[faction] = next;
  return next;
}

/** Intel band for map reveal rules (docs/02 §2). */
export function intelBand(intel: number): 0 | 1 | 2 | 3 | 4 {
  if (intel >= 80) return 4;
  if (intel >= 60) return 3;
  if (intel >= 40) return 2;
  if (intel >= 20) return 1;
  return 0;
}

/**
 * Tier for a sector from the player's position:
 * - live: the player is inside the sector (or within `liveRadius` of it),
 * - warm: within `warmRadius` of the sector bounds,
 * - cold: farther out, or not yet visited before and outside the warm ring,
 * - frozen: never visited and outside the warm ring.
 */
export function assignSectorTier(
  bounds: SectorBounds,
  x: number,
  z: number,
  liveRadius: number,
  warmRadius: number,
  visited: boolean,
): SectorTier {
  const dist = distanceToSector(bounds, x, z);
  if (dist <= liveRadius) return 'live';
  if (dist <= warmRadius) return 'warm';
  return visited ? 'cold' : 'frozen';
}

/** Finds the sector that contains a point, or null when outside all sectors. */
export function findSectorAt<T extends { id: SectorId; bounds: SectorBounds }>(
  sectors: readonly T[],
  x: number,
  z: number,
): T | null {
  for (const sector of sectors) {
    if (sectorContains(sector.bounds, x, z)) return sector;
  }
  return null;
}

/** Deterministic 32-bit hash for selection/validation checks. */
export function stateHash(state: SectorState): number {
  let h = 2166136261;
  const text = JSON.stringify(state);
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
