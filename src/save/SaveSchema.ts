import type { SectorId, SectorState, Stance } from '../types';
import type { SupplySaveState } from '../logistics/SupplyGraph';
import type { IntelSaveState } from '../intel/IntelSystem';
import type { DirectorSaveState } from '../campaign/CampaignDirector';
import type { ContractSaveState } from '../campaign/ContractBoard';
import type { FobSaveState } from '../logistics/FobSystem';

/**
 * Current save schema (docs/01 §5.6). Bump on any breaking change.
 * v2 adds the journal and the supply graph (M1).
 * v3 adds player wounds (M2).
 * v4 adds intel, the campaign director and the contract board (M3).
 * v5 adds the FOB state (M4).
 * Older saves migrate forward on load.
 */
export const SAVE_VERSION = 5;

export interface SaveMeta {
  saveId: string;
  createdAt: string;
  updatedAt: string;
  playtimeSec: number;
  worldSeed: number;
  timeOfDay: number;
  weatherCloud: number;
  campaignDay: number;
}

export interface SaveWeaponSlot {
  id: string;
  ammoInMag: number;
  reserve: number;
  fireModeIndex: number;
}

export interface SavePlayer {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  stance: Stance;
  thirdPerson: boolean;
  health: number;
  stamina: number;
  medkits: number;
  grenades: number;
  weaponSlot: number;
  weapons: SaveWeaponSlot[];
  waypoint: { x: number; y: number; z: number } | null;
  /** M2: per-zone wounds and bleeding flags (empty when healthy). */
  wounds: SaveWoundEntry[];
}

export interface SaveWoundEntry {
  zone: string;
  severity: string;
  bleeding: boolean;
}

export interface SavePropState {
  destroyed: boolean;
  hp: number;
}

export interface SaveVehicleState {
  id: string;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  destroyed: boolean;
}

export interface SaveWorld {
  generatorOn: boolean;
  relayOnline: boolean;
  supplyOpen: boolean;
  props: Record<string, SavePropState>;
  vehicles: SaveVehicleState[];
}

export interface SaveMission {
  operation: string;
  status: 'active' | 'complete' | 'failed';
  activeIndex: number;
  elapsed: number;
  completedIds: string[];
  kills: number;
}

export interface SaveJournalEntry {
  day: number;
  t: number;
  type: string;
  text: string;
  faction?: string;
  magnitude?: number;
  sector?: string;
}

export interface SaveData {
  version: number;
  meta: SaveMeta;
  player: SavePlayer;
  world: SaveWorld;
  mission: SaveMission;
  sectors: Record<SectorId, SectorState>;
  visitedSectors: SectorId[];
  journal: SaveJournalEntry[];
  logistics: SupplySaveState | null;
  /** M3: intel observations, campaign director state and contract board. */
  intel: IntelSaveState | null;
  director: DirectorSaveState | null;
  contracts: ContractSaveState | null;
  /** M4: forward operating base state. */
  fobs: FobSaveState | null;
}

export interface SaveValidation {
  ok: boolean;
  errors: string[];
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Structural validation for a loaded save object. Returns the problems found. */
export function validateSave(data: unknown): SaveValidation {
  const errors: string[] = [];
  if (!isObject(data)) return { ok: false, errors: ['save is not an object'] };

  if (!isNumber(data.version)) errors.push('missing version');
  if (!isObject(data.meta)) errors.push('missing meta');
  if (!isObject(data.player)) errors.push('missing player');
  if (!isObject(data.world)) errors.push('missing world');
  if (!isObject(data.mission)) errors.push('missing mission');
  if (!isObject(data.sectors)) errors.push('missing sectors');
  if (errors.length > 0) return { ok: false, errors };

  const player = data.player as Record<string, unknown>;
  for (const key of ['x', 'y', 'z', 'yaw', 'pitch', 'health', 'stamina', 'medkits', 'grenades', 'weaponSlot']) {
    if (!isNumber(player[key])) errors.push(`player.${key} is not a number`);
  }
  if (player.stance !== 'stand' && player.stance !== 'crouch' && player.stance !== 'prone') {
    errors.push('player.stance is invalid');
  }
  if (!Array.isArray(player.weapons)) errors.push('player.weapons is not an array');
  if (!Array.isArray(player.wounds)) errors.push('player.wounds is not an array');

  const mission = data.mission as Record<string, unknown>;
  if (typeof mission.operation !== 'string') errors.push('mission.operation is not a string');
  if (mission.status !== 'active' && mission.status !== 'complete' && mission.status !== 'failed') {
    errors.push('mission.status is invalid');
  }
  if (!isNumber(mission.activeIndex) || !isNumber(mission.elapsed) || !isNumber(mission.kills)) {
    errors.push('mission numeric fields are invalid');
  }
  if (!Array.isArray(mission.completedIds)) errors.push('mission.completedIds is not an array');

  const world = data.world as Record<string, unknown>;
  if (!Array.isArray(world.vehicles)) errors.push('world.vehicles is not an array');
  if (!isObject(world.props)) errors.push('world.props is not an object');

  if (!Array.isArray(data.visitedSectors)) errors.push('visitedSectors is not an array');
  if (!Array.isArray(data.journal)) errors.push('journal is not an array');
  if (data.logistics !== null && !isObject(data.logistics)) errors.push('logistics is invalid');
  if (data.intel !== undefined && data.intel !== null && !isObject(data.intel)) errors.push('intel is invalid');
  if (data.director !== undefined && data.director !== null && !isObject(data.director)) errors.push('director is invalid');
  if (data.contracts !== undefined && data.contracts !== null && !isObject(data.contracts)) errors.push('contracts is invalid');
  if (data.fobs !== undefined && data.fobs !== null && !isObject(data.fobs)) errors.push('fobs is invalid');

  return { ok: errors.length === 0, errors };
}

/**
 * Converts raw stored JSON into the current schema.
 * Unknown future versions are rejected; older versions go through a migration
 * slot (none exist yet because version 1 is the first save format).
 */
export function migrateSave(raw: unknown): SaveData | null {
  if (!isObject(raw)) return null;
  const version = raw.version;
  if (!isNumber(version) || version > SAVE_VERSION) return null;
  const candidate = version === SAVE_VERSION ? raw : migrateLegacy(raw, version);
  if (!candidate) return null;
  const check = validateSave(candidate);
  if (!check.ok) return null;
  return candidate as unknown as SaveData;
}

function migrateLegacy(raw: Record<string, unknown>, version: number): unknown {
  if (version === 1) {
    return {
      ...raw,
      version: SAVE_VERSION,
      journal: [],
      logistics: null,
      intel: null,
      director: null,
      contracts: null,
      fobs: null,
      player: { ...(raw.player as Record<string, unknown>), wounds: [] },
    };
  }
  if (version === 2) {
    return {
      ...raw,
      version: SAVE_VERSION,
      intel: null,
      director: null,
      contracts: null,
      fobs: null,
      player: { ...(raw.player as Record<string, unknown>), wounds: [] },
    };
  }
  if (version === 3) {
    return {
      ...raw,
      version: SAVE_VERSION,
      intel: null,
      director: null,
      contracts: null,
      fobs: null,
    };
  }
  if (version === 4) {
    return {
      ...raw,
      version: SAVE_VERSION,
      fobs: null,
    };
  }
  return null;
}

/** Byte size of the serialized save, used to enforce the save size budget. */
export function saveByteLength(data: SaveData): number {
  return new TextEncoder().encode(JSON.stringify(data)).length;
}
