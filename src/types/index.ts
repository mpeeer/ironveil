/**
 * Shared contracts for every IRONVEIL system.
 * Runtime systems import these types only; no gameplay logic lives here.
 */

import { defaultKeyBindings, type KeyBindings } from '../core/keybinds';

export type GameState = 'menu' | 'playing' | 'paused' | 'won' | 'lost';

export type PauseReason = 'user' | 'lock' | 'error';

export type Stance = 'stand' | 'crouch' | 'prone';

export enum Team {
  Player = 'player',
  Friendly = 'friendly',
  Hostile = 'hostile',
}

export type AlertLevel = 'idle' | 'suspicious' | 'alerted';

export type SurfaceKind =
  | 'terrain'
  | 'concrete'
  | 'metal'
  | 'wood'
  | 'sandbag'
  | 'hesco'
  | 'rock'
  | 'foliage'
  | 'drum'
  | 'glass'
  | 'fabric';

export type InteractableKind = 'generator' | 'terminal' | 'supply';

export type PropKind =
  | 'crate'
  | 'barrel'
  | 'cover'
  | 'tree'
  | 'rock'
  | 'generator'
  | 'terminal'
  | 'supply'
  | 'glass'
  | 'panel'
  | 'tarp';

export interface Vector3Like {
  x: number;
  y: number;
  z: number;
}

export interface PlayerSettings {
  /** Radians of yaw/pitch per mouse pixel. */
  sensitivity: number;
  invertY: boolean;
  /** Vertical base field of view in degrees. */
  fov: number;
  /** 0..1 master volume. */
  masterVolume: number;
  /** Toggle sun shadows. */
  shadows: boolean;
  /** Internal render resolution scale, 0.5..1. */
  renderScale: number;
  /** Key and mouse binding for each game action. */
  keyBindings: KeyBindings;
}

export const DEFAULT_PLAYER_SETTINGS: Readonly<PlayerSettings> = Object.freeze({
  sensitivity: 0.0022,
  invertY: false,
  fov: 78,
  masterVolume: 0.7,
  shadows: true,
  renderScale: 1,
  keyBindings: defaultKeyBindings(),
});

export interface WorldConfig {
  seed: number;
  terrainSize: number;
  terrainSegments: number;
}

export interface ColliderMetadata {
  kind: 'terrain' | 'structure' | 'prop' | 'character';
  surface: SurfaceKind;
  propId?: string;
}

export interface RaycastHit {
  distance: number;
  point: Vector3Like;
  normal: Vector3Like;
  colliderHandle: number;
  metadata: ColliderMetadata | null;
}

export interface CharacterMoveResult {
  movement: Vector3Like;
  grounded: boolean;
}

/** One frame of tactical input, consumed once per simulation tick. */
export interface InputFrame {
  forward: number;
  right: number;
  sprint: boolean;
  jumpPressed: boolean;
  jumpHeld: boolean;
  crouchPressed: boolean;
  /** True while C or Ctrl is held down (used as descend in helicopters). */
  crouchHeld: boolean;
  pronePressed: boolean;
  interactPressed: boolean;
  interactHeld: boolean;
  mapPressed: boolean;
  /** M key: opens the map in overview zoom. */
  mapFullPressed: boolean;
  /** T key: tasks close air support at the map cursor or current waypoint. */
  airSupportPressed: boolean;
  firePressed: boolean;
  fireHeld: boolean;
  aimHeld: boolean;
  /** Hold with aim to steady the weapon: less sway, faster bloom recovery, tighter cone. */
  steadyHeld: boolean;
  reloadPressed: boolean;
  medicPressed: boolean;
  /** Q: squad orders on foot, seat switch in vehicles. */
  commandPressed: boolean;
  fireModePressed: boolean;
  /** V: toggle first-person / third-person camera. */
  perspectivePressed: boolean;
  /** G: throw a grenade. */
  grenadePressed: boolean;
  /** I: toggle the inventory screen. */
  inventoryPressed: boolean;
  /** J: toggle the contract board (M3). */
  contractsPressed: boolean;
  /** L: toggle the field journal screen (M5). */
  journalPressed: boolean;
  /** F: enter or exit a vehicle. */
  vehiclePressed: boolean;
  zoomInPressed: boolean;
  zoomOutPressed: boolean;
  wheelDelta: number;
  /** Zero-based weapon slot from the weapon-slot bindings, or null when none was pressed this frame. */
  switchWeaponPressed: number | null;
  /** Zero-based option from the raw digit keys 1-9 for menus, or null when none was pressed this frame. */
  menuPick: number | null;
  lookX: number;
  lookY: number;
  pointerLocked: boolean;
}

export interface CameraPose {
  position: Vector3Like;
  eyeHeight: number;
  yaw: number;
  pitch: number;
  roll: number;
  fov: number;
  bobY: number;
  bobX: number;
}

export interface InteractableDefinition {
  id: string;
  kind: InteractableKind;
  /** Short action label shown in the HUD prompt. */
  label: string;
  hint: string;
  /** World-space point the player must stand near. */
  position: Vector3Like;
  radius: number;
  holdTime: number;
  enabled: boolean;
  /** Keeps the interactable usable after its mission objective completes. */
  repeatable?: boolean;
}

export type FoliageKind = 'bush' | 'wheat' | 'grass' | 'canopy' | 'net';

/** A soft ground-plane concealment volume. None of these block movement or bullets. */
export interface FoliageZone {
  kind: FoliageKind;
  x: number;
  z: number;
  r: number;
}

/** A powered lamp pool that exposes targets while the station generator runs. */
export interface LightZone {
  x: number;
  y: number;
  z: number;
  r: number;
}

export type StealthLevel = 'hidden' | 'concealed' | 'exposed' | 'flash';

export interface WorldLocations {
  insertion: Vector3Like;
  extraction: Vector3Like;
  station: Vector3Like;
}

export type ObjectiveKind = 'move' | 'interact' | 'eliminate' | 'destroy';
export type MissionStatus = 'active' | 'complete' | 'failed';

export interface MissionObjectiveDefinition {
  id: string;
  title: string;
  detail: string;
  kind: ObjectiveKind;
  /** Required for 'move', 'eliminate' and 'destroy' objectives. */
  target?: Vector3Like;
  /** Trigger radius for 'move' objectives. */
  radius?: number;
  /** Required for 'interact' objectives. */
  interactableId?: string;
  /** Required for 'eliminate' objectives: hostiles to kill. */
  count?: number;
  /** Required for 'destroy' objectives: world prop ids that must be destroyed. */
  targetIds?: string[];
  /** Optional 'destroy' targets that are vehicles (ids from VehicleSystem). */
  targetVehicles?: string[];
}

export interface MissionDefinition {
  id: string;
  title: string;
  objectives: MissionObjectiveDefinition[];
}

export interface MissionObjectiveView {
  id: string;
  title: string;
  detail: string;
  kind: ObjectiveKind;
  target: Vector3Like | null;
  radius: number;
  interactableId: string | null;
  count: number;
  targetIds: string[];
  targetVehicles: string[];
  completed: boolean;
}

export interface MissionSnapshot {
  missionId: string;
  title: string;
  status: MissionStatus;
  objectives: MissionObjectiveView[];
  activeObjective: MissionObjectiveView | null;
  activeIndex: number;
  elapsed: number;
  reason: string | null;
  /** Increments when the active objective or mission status changes. */
  revision: number;
}

export interface HudVehicleSnapshot {
  name: string;
  kind: string;
  speedKmh: number;
  healthPct: number;
  seatLabel: string;
  seatIndex: number;
  seatCount: number;
  /** Name of the weapon in the current seat, or null when the seat is unarmed. */
  weaponName: string | null;
  canExit: boolean;
}

/** Slim in-play snapshot: the zero-HUD layer reads these fields only. */
export interface HudSnapshot {
  objectiveTitle: string;
  objectiveDetail: string;
  objectiveIndex: number;
  objectiveTotal: number;
  objectiveDistance: number | null;
  health: number;
  maxHealth: number;
  /** True while the player is seated in a vehicle. */
  inVehicle: boolean;
  /** 0..1 scope overlay blend for the sniper rifle; 0 for all other weapons. */
  scopeT: number;
  /** M2: player suppression meter 0..1 (draws the screen-edge tint). */
  suppression: number;
}

export interface AfterActionStats {
  kills: number;
  squadAlive: number;
  squadTotal: number;
  health: number;
}

// ---------------------------------------------------------------------------
// Campaign layer shared contracts (expansion M0)
// ---------------------------------------------------------------------------

export type FactionId = 'halcyon' | 'cinder' | 'saltworks' | 'neutral';

export type ResourceKind = 'fuel' | 'ammo' | 'meds' | 'parts' | 'replacements';

export type SectorId = string;

/** Simulation tier for a sector (see docs/01). */
export type SectorTier = 'live' | 'warm' | 'cold' | 'frozen';

export type IntelMap = Record<FactionId, number>;

export interface SectorBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface SectorState {
  control: FactionId;
  controlStrength: number;
  loyalty: number;
  unrest: number;
  intel: IntelMap;
  garrison: Record<string, number>;
  alert: number;
  lastEventAt: number;
}

export type ResourceStock = Record<ResourceKind, number>;
