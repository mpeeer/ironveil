import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './style.css';

import { AudioSystem } from './core/Audio';
import { Input, type InputPauseReason } from './core/Input';
import { Physics, type CharacterController } from './core/Physics';
import { Renderer } from './core/Renderer';
import { HUD, type BriefingInfo, type OperationCard } from './ui/HUD';
import { CommandMenu } from './ui/CommandMenu';
import { InventoryPanel, type InventoryState } from './ui/Inventory';
import { loadAssetLibrary } from './assets/AssetLibrary';
import {
  TacticalMap,
  MAP_BOUNDS,
  MAP_CANVAS,
  type MapConvoy,
  type MapNode,
  type MapPlace,
  type MapState,
} from './ui/TacticalMap';
import { Environment } from './world/Environment';
import { MissionManager } from './world/MissionManager';
import { Streaming } from './campaign/Streaming';
import { generateWorld, type WorldModel } from './campaign/WorldGen';
import { IntelSystem } from './intel/IntelSystem';
import {
  CampaignDirector,
  type BattleForce,
  type DirectorContext,
  type DirectorEvent,
  type OrderTarget,
} from './campaign/CampaignDirector';
import {
  ContractBoard,
  applyContractEffects,
  type BoardContext,
  type BoardEvent,
  type Contract,
  type ContractEffectDeps,
} from './campaign/ContractBoard';
import { ContractPanel, type ContractPanelState } from './ui/ContractPanel';
import { JournalPanel, type JournalPanelState } from './ui/JournalPanel';
import { runCalibration, type CalibrationResult, type LiveBattleOptions } from './combat/BattleCalibration';
import { FobSystem, type FobEvent, type FobPrompt } from './logistics/FobSystem';
import { applyLoyaltyDelta } from './campaign/Loyalty';
import { SaveStore } from './save/SaveStore';
import { SAVE_VERSION, type SaveData, type SaveJournalEntry } from './save/SaveSchema';
import { ConvoySystem, type ConvoyEvent } from './logistics/ConvoySystem';
import { RESOURCE_KINDS } from './logistics/SupplyGraph';
import { BallisticsSystem, pointSegmentDistance, type ImpactEvent, type HitTarget } from './combat/Ballistics';
import { WeaponSystem, WEAPON_SLOT_LABELS, type ShotRequest } from './combat/Weapons';
import { HealthSystem } from './combat/HealthSystem';
import {
  WoundSystem,
  WOUND_CONFIG,
  aidStationTreat,
  pickTreatmentZone,
  zoneLabel,
  type WoundTick,
  type WoundZone,
} from './combat/Wounds';
import { SuppressionSystem, SUPPRESSION_CONFIG } from './combat/Suppression';
import { CommsSystem, type CommsContext } from './combat/Comms';
import {
  SQUAD_COMMAND_TOASTS,
  validateOrder,
  type FlankSide,
  type OrderValidationContext,
  type SquadOrderRequest,
} from './combat/SquadCommands';
import { loadSummary, staminaAimMod, staminaReloadMult, staminaTreatmentMult } from './combat/Stamina';
import { EnemyManager, createSoldierModel, type AIWorld, type CombatTarget, type EnemyEvent, type SoldierModel, type SoldierPalette } from './ai/EnemyAI';
import { NavMeshRuntime, PerceptionSystem } from './ai/Perception';
import { SquadManager, type SquadEvent, type SquadOrder } from './ai/SquadAI';
import { AirSupportSystem, type AirSupportEvent, type AirSupportRequestResult } from './support/AirSupport';
import {
  VehicleSystem,
  type VehicleActiveState,
  type VehicleDamageResult,
  type VehicleEjection,
  type VehicleInput,
  type VehicleShot,
} from './vehicles/Vehicles';
import {
  DEFAULT_PLAYER_SETTINGS,
  Team,
  type GameState,
  type HudWeaponSnapshot,
  type InputFrame,
  type InteractableDefinition,
  type MissionDefinition,
  type MissionSnapshot,
  type PauseReason,
  type PlayerSettings,
  type Stance,
  type ThreatLevel,
  type Vector3Like,
  type WorldConfig,
} from './types';

const WORLD_CONFIG: WorldConfig = {
  seed: 20310314,
  terrainSize: 240,
  // A 2.5 m faceted grid keeps the valley read as low-poly and cuts terrain
  // triangles by a third compared with the original 120 x 120 mesh.
  terrainSegments: 96,
};

type MoveKey = Stance | 'sprint';

const PLAYER = {
  radius: 0.36,
  height: 1.8,
  eyeHeight: { stand: 1.68, crouch: 1.08, prone: 0.56 } satisfies Record<Stance, number>,
  speed: { stand: 4.3, crouch: 2.25, prone: 1.05, sprint: 6.7 } satisfies Record<MoveKey, number>,
  stride: { stand: 1.78, crouch: 1.3, prone: 1.0, sprint: 2.4 } satisfies Record<MoveKey, number>,
  accelGround: 14,
  accelAir: 2.6,
  idleDecel: 17,
  gravity: 17.5,
  jumpSpeed: 5.4,
  sprintDrain: 17,
  staminaRegen: 12,
  staminaDelay: 0.65,
  exhaustClear: 18,
  maxPitch: 1.45,
} as const;

const SETTINGS_KEY = 'ironveil-settings-v1';
/** Real seconds for one full 24-hour day/night cycle. */
const DAY_SECONDS = 2400;
const START_HOUR = 16.9;
const MENU_HOUR = 17.2;
const MAX_GRENADES = 4;
const GRENADE_COOLDOWN = 1.15;

const PLAYER_PALETTE: SoldierPalette = {
  uniform: 0x515c44,
  vest: 0x333c2d,
  helmet: 0x434b39,
  skin: 0x9a7e63,
  accent: 0xf2a541,
};

const ORDER_TOASTS: Record<SquadOrder, string> = SQUAD_COMMAND_TOASTS;

const BEARINGS = ['NORTH', 'NORTH-EAST', 'EAST', 'SOUTH-EAST', 'SOUTH', 'SOUTH-WEST', 'WEST', 'NORTH-WEST'] as const;

const WEATHER_LABELS: Array<{ value: number; label: string }> = [
  { value: 0, label: 'CLEAR' },
  { value: 0.4, label: 'HAZY' },
  { value: 0.8, label: 'OVERCAST' },
];

type OperationId = 'valley-relay' | 'thunder-run' | 'station-assault' | 'supply-denial' | 'convoy-strike';

interface OperationMeta {
  id: OperationId;
  title: string;
  summary: string;
  primary: string;
  exfil: string;
  deployLabel: string;
  note: string;
  completeCopy: string;
  objectives: string[];
}

const OPERATIONS: readonly OperationMeta[] = Object.freeze([
  {
    id: 'valley-relay',
    title: 'VALLEY RELAY',
    summary: 'Restore the K-7 relay station and exfiltrate west under fire.',
    primary: 'Restore the relay',
    exfil: 'West ridge pickup',
    deployLabel: 'VALLEY RELAY',
    note: 'A hostile motorized patrol runs the valley road: an armed LTV and a truck carrying infantry. Use cover. Sprint only when you must. Open the map and press T to call a Viper 1 gun run if a fight stalls.',
    completeCopy: 'Relay restored. You are clear of the station and on the way out of the valley.',
    objectives: [
      'Advance to the relay station K-7',
      'Start the station generator',
      'Bring the relay online at the terminal',
      'Exfiltrate to the west ridge pickup',
    ],
  },
  {
    id: 'thunder-run',
    title: 'THUNDER RUN',
    summary: 'Lead a full combined-arms push: task air support, break the convoy and clear the K-7 garrison.',
    primary: 'Break the valley defense',
    exfil: 'West ridge pickup',
    deployLabel: 'THUNDER RUN',
    note: 'Combined-arms assault. Open the tactical map (Tab), move the cursor onto the hostile convoy and press T to task one of two Viper 1 gun runs. Armour, Bravo squad and the helicopter are available. Break the convoy, kill at least seven hostiles and exfiltrate west.',
    completeCopy: 'The valley defense is broken. Viper 1 is off station and you are clear of K-7.',
    objectives: [
      'Seize the road checkpoint',
      'Destroy the hostile convoy',
      'Break the K-7 garrison',
      'Exfiltrate to the west ridge pickup',
    ],
  },
  {
    id: 'station-assault',
    title: 'STATION ASSAULT',
    summary: 'Break the hostile garrison holding Relay Station K-7, then leave the valley.',
    primary: 'Eliminate the garrison',
    exfil: 'West ridge pickup',
    deployLabel: 'STATION ASSAULT',
    note: 'Advance north along the valley road. Hostile patrols hold the approach and the pad. Your Bravo squad and the M1151 near the insertion point can help. Kill at least four hostiles, then walk out to the west ridge.',
    completeCopy: 'Relay Station K-7 is secure. The hostile garrison is broken and you are clear of the valley.',
    objectives: [
      'Advance to the relay station K-7',
      'Eliminate at least 4 hostiles',
      'Exfiltrate to the west ridge pickup',
    ],
  },
  {
    id: 'supply-denial',
    title: 'SUPPLY DENIAL',
    summary: 'Destroy the fuel barrels and supply crate at the station, then exfiltrate west.',
    primary: 'Destroy the enemy supplies',
    exfil: 'West ridge pickup',
    deployLabel: 'SUPPLY DENIAL',
    note: 'Shoot the fuel barrels or use grenades. The fuel dump sits east of the generator, and a supply crate is stacked west of the command post. One explosion can set off nearby barrels, so keep your distance.',
    completeCopy: 'Enemy fuel and supplies are destroyed. You are clear of the station and on the way out.',
    objectives: [
      'Move to the station supply area',
      'Destroy both fuel barrels and the supply crate',
      'Exfiltrate to the west ridge pickup',
    ],
  },
  {
    id: 'convoy-strike',
    title: 'CONVOY STRIKE',
    summary: 'Ambush the hostile convoy on the valley road, destroy both vehicles, then exfiltrate west.',
    primary: 'Destroy the hostile convoy',
    exfil: 'West ridge pickup',
    deployLabel: 'CONVOY STRIKE',
    note: 'A hostile LTV with a .50 cal gunner and a cargo truck patrol the valley road south of the station. Destroy both vehicles. The truck dismounts three infantry when it spots you, and the LTV gunner hurts. The tank near the insertion point can end the fight fast.',
    completeCopy: 'The hostile convoy is burning on the valley road. You are clear of the station and on the way out.',
    objectives: [
      'Move to the road south of the station',
      'Destroy the hostile LTV and cargo truck',
      'Exfiltrate to the west ridge pickup',
    ],
  },
]);

const OPERATION_MAP: Record<string, OperationMeta> = Object.fromEntries(OPERATIONS.map((op) => [op.id, op]));

const OPERATION_CARDS: OperationCard[] = OPERATIONS.map((op) => ({
  id: op.id,
  title: op.title,
  summary: op.summary,
  objectives: op.objectives,
}));

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Compass word from one world point toward another (north is -Z, east is +X). */
function bearingWord(from: Vector3Like, to: Vector3Like): string {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const deg = (((Math.atan2(dx, -dz) * 180) / Math.PI) % 360 + 360) % 360;
  return BEARINGS[Math.round(deg / 45) % 8];
}

/** Tactical-map grid reference: columns A.. by 20 m of X, rows 1.. by 20 m of Z. */
function gridReference(point: Vector3Like): string {
  const col = clamp(Math.floor((point.x - MAP_BOUNDS.minX) / 20), 0, 11);
  const row = clamp(Math.floor((point.z - MAP_BOUNDS.minZ) / 20) + 1, 1, 9);
  return `${String.fromCharCode(65 + col)}${row}`;
}

function loadSettings(): PlayerSettings {
  const settings: PlayerSettings = { ...DEFAULT_PLAYER_SETTINGS };
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return settings;
    const data = JSON.parse(raw) as Partial<PlayerSettings>;
    if (typeof data.sensitivity === 'number' && Number.isFinite(data.sensitivity)) settings.sensitivity = clamp(data.sensitivity, 0.0005, 0.008);
    if (typeof data.fov === 'number' && Number.isFinite(data.fov)) settings.fov = clamp(data.fov, 55, 110);
    if (typeof data.masterVolume === 'number' && Number.isFinite(data.masterVolume)) settings.masterVolume = clamp(data.masterVolume, 0, 1);
    if (typeof data.renderScale === 'number' && Number.isFinite(data.renderScale)) settings.renderScale = clamp(data.renderScale, 0.5, 1);
    if (typeof data.invertY === 'boolean') settings.invertY = data.invertY;
    if (typeof data.shadows === 'boolean') settings.shadows = data.shadows;
  } catch {
    // Corrupt or unavailable storage: keep defaults.
  }
  return settings;
}

function saveSettings(settings: PlayerSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Private mode or full storage: settings still apply for this session.
  }
}

/**
 * First-person operator state and movement, kept in main.ts so the requested
 * folder layout stays intact. Rendering, collision, input and audio are delegated.
 */
class PlayerController {
  readonly character: CharacterController;
  feet: Vector3Like;
  eyePosition: Vector3Like;
  forward: Vector3Like = { x: 0, y: 0, z: -1 };

  yaw = 0;
  pitch = 0;
  stance: Stance = 'stand';
  eyeHeight: number = PLAYER.eyeHeight.stand;
  stamina = 100;
  sprinting = false;
  grounded = true;
  horizontalSpeed = 0;
  /** Extra look scaling for aim-down-sights zoom, applied in applyLook(). */
  lookScale = 1;
  /** M2: move-speed multiplier from wounds, suppression and carried load. */
  moveSpeedMod = 1;
  /** M2: leg wounds block sprinting. */
  sprintAllowed = true;
  /** M2: stamina drain multiplier from carried load and torso wounds. */
  staminaDrainMod = 1;

  private velocityX = 0;
  private velocityZ = 0;
  private verticalVelocity = 0;
  private exhausted = false;
  private staminaIdle = 0;
  private stepDistance = 0;
  private bobAmount = 0;
  private bobPhase = 0;
  private strafeAxis = 0;
  private lean = 0;
  private landDip = 0;
  private pendingLandImpact = 0;
  private fov: number;

  constructor(
    physics: Physics,
    private readonly renderer: Renderer,
    private readonly audio: AudioSystem,
    spawn: Vector3Like,
    private readonly settings: PlayerSettings,
  ) {
    this.feet = { ...spawn };
    this.fov = settings.fov;
    this.eyePosition = { x: spawn.x, y: spawn.y + this.eyeHeight, z: spawn.z };
    this.character = physics.createCharacter(spawn, {
      radius: PLAYER.radius,
      height: PLAYER.height,
    });
  }

  get viewFov(): number {
    return this.fov;
  }

  reset(spawn: Vector3Like, yaw: number): void {
    this.character.teleport(spawn);
    this.character.setSnapToGround(true);

    this.feet = { ...spawn };
    this.eyePosition = { x: spawn.x, y: spawn.y + PLAYER.eyeHeight.stand, z: spawn.z };
    this.forward = { x: 0, y: 0, z: -1 };
    this.yaw = yaw;
    this.pitch = 0;
    this.stance = 'stand';
    this.eyeHeight = PLAYER.eyeHeight.stand;
    this.stamina = 100;
    this.sprinting = false;
    this.grounded = true;
    this.horizontalSpeed = 0;
    this.lookScale = 1;

    this.velocityX = 0;
    this.velocityZ = 0;
    this.verticalVelocity = 0;
    this.exhausted = false;
    this.staminaIdle = 0;
    this.stepDistance = 0;
    this.bobAmount = 0;
    this.bobPhase = 0;
    this.strafeAxis = 0;
    this.lean = 0;
    this.landDip = 0;
    this.pendingLandImpact = 0;
    this.fov = this.settings.fov;
  }

  restoreStamina(): void {
    this.stamina = 100;
    this.exhausted = false;
    this.staminaIdle = 0;
  }

  /** Weapon kick: raises the view and nudges the aim to the side. */
  addRecoil(pitchKick: number, yawKick: number): void {
    this.pitch = clamp(this.pitch + pitchKick, -PLAYER.maxPitch, PLAYER.maxPitch);
    this.yaw += yawKick;
  }

  /** Consumes mouse look. Used on foot and in vehicles. */
  applyLook(frame: InputFrame): void {
    const invert = this.settings.invertY ? -1 : 1;
    this.yaw -= frame.lookX * this.settings.sensitivity * this.lookScale;
    this.pitch = clamp(
      this.pitch - frame.lookY * this.settings.sensitivity * invert * this.lookScale,
      -PLAYER.maxPitch,
      PLAYER.maxPitch,
    );
  }

  /** Moves the player to a world spot (vehicle exit / ejection). */
  placeAt(position: Vector3Like, yaw: number): void {
    this.character.teleport(position);
    this.character.setSnapToGround(true);
    this.feet = { ...position };
    this.yaw = yaw;
    this.pitch = 0;
    this.stance = 'stand';
    this.eyeHeight = PLAYER.eyeHeight.stand;
    this.eyePosition = { x: position.x, y: position.y + this.eyeHeight, z: position.z };
    this.velocityX = 0;
    this.velocityZ = 0;
    this.verticalVelocity = 0;
    this.grounded = true;
    this.sprinting = false;
    this.horizontalSpeed = 0;
    this.stepDistance = 0;
    this.bobAmount = 0;
    this.lookScale = 1;
  }

  /** Pins the capsule to the active vehicle so AI, audio and mission checks use its position. */
  setVehicleAnchor(position: Vector3Like): void {
    const cosPitch = Math.cos(this.pitch);
    this.stance = 'stand';
    this.eyeHeight = 1.55;
    this.feet = { x: position.x, y: position.y, z: position.z };
    this.eyePosition = { x: position.x, y: position.y + 1.55, z: position.z };
    this.forward = {
      x: -Math.sin(this.yaw) * cosPitch,
      y: Math.sin(this.pitch),
      z: -Math.cos(this.yaw) * cosPitch,
    };
    this.sprinting = false;
    this.horizontalSpeed = 0;
    this.grounded = true;
    this.character.teleport({ x: position.x, y: position.y + 0.05, z: position.z });
  }

  /** Consumes stance, stamina and movement input, then commits corrected motion. */
  prepareMovement(dt: number, frame: InputFrame): void {
    this.applyLook(frame);

    if (frame.crouchPressed) {
      this.stance = this.stance === 'crouch' ? 'stand' : 'crouch';
      this.sprinting = false;
    }
    if (frame.pronePressed) {
      this.stance = this.stance === 'prone' ? 'stand' : 'prone';
      this.sprinting = false;
    }

    let forward = frame.forward;
    let right = frame.right;
    const magnitude = Math.hypot(forward, right);
    if (magnitude > 1) {
      forward /= magnitude;
      right /= magnitude;
    }
    this.strafeAxis = right;

    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    // yaw = 0 faces world -Z (north along the valley road).
    const wishX = -sin * forward + cos * right;
    const wishZ = -cos * forward - sin * right;
    const hasInput = Math.abs(forward) + Math.abs(right) > 0.01;

    const wantsSprint =
      frame.sprint &&
      forward > 0.1 &&
      this.stance === 'stand' &&
      this.grounded &&
      !this.exhausted &&
      hasInput;
    this.sprinting = wantsSprint && this.stamina > 0 && this.sprintAllowed;

    if (this.sprinting) {
      this.stamina = Math.max(0, this.stamina - PLAYER.sprintDrain * this.staminaDrainMod * dt);
      this.staminaIdle = 0;
      if (this.stamina <= 0) {
        this.sprinting = false;
        this.exhausted = true;
      }
    } else {
      this.staminaIdle += dt;
      if (this.staminaIdle >= PLAYER.staminaDelay) {
        this.stamina = Math.min(100, this.stamina + PLAYER.staminaRegen * dt);
        if (this.exhausted && this.stamina >= PLAYER.exhaustClear) this.exhausted = false;
      }
    }

    let speed = this.sprinting ? PLAYER.speed.sprint : PLAYER.speed[this.stance];
    if (this.stance === 'stand' && forward < -0.1) speed *= 0.78;
    speed *= this.moveSpeedMod;
    if (!hasInput) speed = 0;

    const acceleration = this.grounded ? (hasInput ? PLAYER.accelGround : PLAYER.idleDecel) : PLAYER.accelAir;
    const blend = 1 - Math.exp(-acceleration * dt);
    this.velocityX += (wishX * speed - this.velocityX) * blend;
    this.velocityZ += (wishZ * speed - this.velocityZ) * blend;

    const wasGrounded = this.grounded;
    let jumped = false;
    if (frame.jumpPressed && this.grounded && this.stance === 'stand') {
      this.verticalVelocity = PLAYER.jumpSpeed;
      this.grounded = false;
      jumped = true;
      this.character.setSnapToGround(false);
      this.audio.jump();
    }

    let desiredY: number;
    if (this.grounded && !jumped) {
      // A small downward press keeps the controller attached to slopes and steps.
      this.verticalVelocity = -0.6;
      desiredY = -0.4 * dt;
      this.character.setSnapToGround(true);
    } else {
      this.verticalVelocity -= PLAYER.gravity * dt;
      desiredY = this.verticalVelocity * dt;
      this.character.setSnapToGround(this.verticalVelocity <= 0);
    }

    const result = this.character.computeMovement({
      x: this.velocityX * dt,
      y: desiredY,
      z: this.velocityZ * dt,
    });
    this.character.commit(result.movement);

    const impactSpeed = -this.verticalVelocity;
    this.grounded = result.grounded;
    if (this.grounded && this.verticalVelocity < 0) this.verticalVelocity = 0;
    if (!wasGrounded && this.grounded) this.pendingLandImpact = Math.max(0, impactSpeed);

    // Use the collision-corrected displacement so walls remove velocity instead of accumulating it.
    this.velocityX = result.movement.x / dt;
    this.velocityZ = result.movement.z / dt;
  }

  /**
   * Reads back the stepped body, advances camera bob/stamina visuals and applies the
   * first-person camera pose. When `applyCamera` is false the caller drives a
   * third-person camera instead.
   */
  finishMovement(dt: number, adsT = 0, adsFov = this.settings.fov, applyCamera = true): void {
    this.feet = this.character.syncFromBody();

    const speed = Math.hypot(this.velocityX, this.velocityZ);
    this.horizontalSpeed = speed;
    const moving = this.grounded && speed > 0.35;
    const stride = PLAYER.stride[this.sprinting ? 'sprint' : this.stance];

    if (moving) {
      this.stepDistance += speed * dt;
      if (this.stepDistance >= stride) {
        this.stepDistance -= stride;
        const intensity = this.sprinting
          ? 1
          : this.stance === 'crouch'
            ? 0.34
            : this.stance === 'prone'
              ? 0.16
              : 0.62;
        this.audio.footstep(intensity, this.stance, 'terrain');
      }
    } else {
      this.stepDistance = 0;
    }

    this.bobPhase = (this.stepDistance / stride) * Math.PI;
    const bobTarget =
      moving && this.stance !== 'prone'
        ? this.sprinting
          ? 1.25
          : this.stance === 'crouch'
            ? 0.55
            : 0.82
        : 0;
    this.bobAmount += (bobTarget - this.bobAmount) * (1 - Math.exp(-10 * dt));

    const bobY = Math.abs(Math.sin(this.bobPhase)) * 0.03 * this.bobAmount;
    const bobX = Math.sin(this.bobPhase) * 0.016 * this.bobAmount;

    this.lean += (this.strafeAxis - this.lean) * (1 - Math.exp(-8 * dt));
    const roll = -this.lean * 0.014 * this.bobAmount;

    if (this.pendingLandImpact > 0) {
      const impact = this.pendingLandImpact;
      this.pendingLandImpact = 0;
      this.landDip = Math.min(0.16, impact * 0.018);
      if (impact > 2.2) this.audio.land(clamp(impact / 11, 0.12, 1));
    }
    this.landDip *= Math.exp(-11 * dt);

    const targetEye = PLAYER.eyeHeight[this.stance];
    this.eyeHeight += (targetEye - this.eyeHeight) * (1 - Math.exp(-12 * dt));

    const baseFov = this.settings.fov;
    const stanceFov = baseFov + (this.sprinting ? 3.2 : 0) - (this.stance === 'prone' ? 2 : 0);
    const targetFov = stanceFov + (adsFov - stanceFov) * clamp(adsT, 0, 1);
    this.fov += (targetFov - this.fov) * (1 - Math.exp(-14 * dt));

    this.eyePosition = { x: this.feet.x, y: this.feet.y + this.eyeHeight, z: this.feet.z };
    const cosPitch = Math.cos(this.pitch);
    this.forward = {
      x: -Math.sin(this.yaw) * cosPitch,
      y: Math.sin(this.pitch),
      z: -Math.cos(this.yaw) * cosPitch,
    };

    if (!applyCamera) return;

    this.renderer.applyCameraPose({
      position: this.feet,
      eyeHeight: this.eyeHeight,
      yaw: this.yaw,
      pitch: this.pitch,
      roll,
      fov: this.fov,
      bobY: bobY - this.landDip,
      bobX,
    });
  }
}

function buildMission(environment: Environment, operation: OperationId): MissionDefinition {
  const generator = environment.getInteractable('generator');
  const terminal = environment.getInteractable('terminal');
  if (!generator || !terminal) throw new Error('The station interactables are missing.');

  const stationTarget = { ...environment.locations.station, y: environment.locations.station.y + 1.2 };
  const exfilTarget = { ...environment.locations.extraction, y: environment.locations.extraction.y + 0.5 };
  const exfil = {
    id: 'exfil',
    title: 'Exfiltrate to the pickup point',
    detail: 'Move to the amber extraction marker west of the valley road.',
    kind: 'move' as const,
    target: exfilTarget,
    radius: 4.6,
  };

  if (operation === 'thunder-run') {
    return {
      id: 'operation-thunder-run',
      title: 'OPERATION // THUNDER RUN',
      objectives: [
        {
          id: 'reach-checkpoint',
          title: 'Seize the road checkpoint',
          detail: 'Push north to the road bend south of the convoy. Open the map and press T to task a Viper 1 gun run before closing in.',
          kind: 'move',
          target: { x: 2, y: environment.heightAt(2, 35) + 1.2, z: 35 },
          radius: 10.5,
        },
        {
          id: 'destroy-convoy',
          title: 'Destroy the hostile convoy',
          detail: 'Destroy the armed LTV and the cargo truck. A Viper 1 gun run or the M1 tank makes short work of armour.',
          kind: 'destroy',
          target: { x: 0, y: environment.heightAt(0, 10) + 1.2, z: 10 },
          targetVehicles: ['e-ltv-1', 'e-truck-1'],
        },
        {
          id: 'break-garrison',
          title: 'Break the K-7 garrison',
          detail: 'Eliminate at least seven hostiles in the valley. Use cover, Bravo squad and close air support.',
          kind: 'eliminate',
          target: stationTarget,
          count: 7,
        },
        exfil,
      ],
    };
  }

  if (operation === 'station-assault') {
    return {
      id: 'operation-station-assault',
      title: 'OPERATION // STATION ASSAULT',
      objectives: [
        {
          id: 'reach-station',
          title: 'Advance to the relay station',
          detail: 'Move north along the valley road. Hostile patrols hold the approach and the pad.',
          kind: 'move',
          target: stationTarget,
          radius: 16.5,
        },
        {
          id: 'eliminate-garrison',
          title: 'Eliminate the hostile garrison',
          detail: 'Kill at least 4 hostiles in the valley. Use cover, grenades and your Bravo squad.',
          kind: 'eliminate',
          target: stationTarget,
          count: 4,
        },
        exfil,
      ],
    };
  }

  if (operation === 'convoy-strike') {
    return {
      id: 'operation-convoy-strike',
      title: 'OPERATION // CONVOY STRIKE',
      objectives: [
        {
          id: 'reach-ambush',
          title: 'Move to the road south of the station',
          detail: 'Advance north along the valley road. The hostile convoy patrols between the station and the ridge.',
          kind: 'move',
          target: { x: 2, y: environment.heightAt(2, 36) + 1.2, z: 36 },
          radius: 12,
        },
        {
          id: 'destroy-convoy',
          title: 'Destroy the hostile LTV and cargo truck',
          detail: 'Kill both convoy vehicles. Use the tank, grenades or massed rifle fire. The truck dismounts infantry on contact.',
          kind: 'destroy',
          target: { x: 0, y: environment.heightAt(0, 28) + 1.2, z: 28 },
          targetVehicles: ['e-ltv-1', 'e-truck-1'],
        },
        exfil,
      ],
    };
  }

  if (operation === 'supply-denial') {
    return {
      id: 'operation-supply-denial',
      title: 'OPERATION // SUPPLY DENIAL',
      objectives: [
        {
          id: 'reach-supply',
          title: 'Move to the station supply area',
          detail: 'Push north to Relay Station K-7. The fuel dump is east of the generator; the crate stack is west of the command post.',
          kind: 'move',
          target: { x: 4, y: environment.stationY + 1.2, z: -17 },
          radius: 15,
        },
        {
          id: 'destroy-supplies',
          title: 'Destroy the fuel barrels and supply crate',
          detail: 'Destroy both fuel barrels east of the generator and the supply crate west of the command post. Explosions set off nearby barrels.',
          kind: 'destroy',
          targetIds: ['barrel-pad-a', 'barrel-pad-b', 'crate-pad-0'],
        },
        exfil,
      ],
    };
  }

  return {
    id: 'operation-valley-relay',
    title: 'OPERATION // VALLEY RELAY',
    objectives: [
      {
        id: 'reach-station',
        title: 'Advance to the relay station',
        detail: 'Move north along the valley road. Hostile patrols hold the approach and the pad.',
        kind: 'move',
        target: stationTarget,
        radius: 16.5,
      },
      {
        id: 'start-generator',
        title: 'Start the station generator',
        detail: 'Find the generator east of the terminal. Hold E to bring power online.',
        kind: 'interact',
        interactableId: generator.id,
      },
      {
        id: 'relay-online',
        title: 'Bring the relay online',
        detail: 'Use the terminal in front of the command post. Hold E to finish the uplink.',
        kind: 'interact',
        interactableId: terminal.id,
      },
      exfil,
    ],
  };
}

/** Maps weapon slots or top-level equipment to the inventory screen. */
export interface DebugState {
  [key: string]: unknown;
}

/**
 * Game orchestration: state machine, frame loop, and interaction between systems.
 *
 * One playing frame:
 *   Input → map / inventory / command overlays → on-foot movement or vehicle
 *   driving → Physics.step → camera → weapons / turret fire → noise → AI →
 *   Ballistics.step (impacts) → Interaction → MissionManager → HUD → Renderer.
 */
interface BlastOptions {
  radius: number;
  damage: number;
  /** Fraction of the blast felt by the player. */
  playerFactor: number;
  /** Fraction of the blast felt by Bravo squad. */
  squadFactor: number;
  vehicleRadius?: number;
  vehicleDamage?: number;
  /** Limit hull damage to hostile vehicles (close air support). */
  enemyVehiclesOnly?: boolean;
  /** When set, also destroys props in radius and chains barrel explosions. */
  propDamage?: number;
}

class Game {
  private state: GameState = 'menu';
  private lastTime = 0;
  private visualTime = 0;

  private currentInteractable: InteractableDefinition | null = null;
  private interactProgress = 0;
  private interactConsumed = false;
  private lastObjectiveKey = '';
  private missionSnapshot: MissionSnapshot | null = null;

  private kills = 0;
  private mapOpen = false;
  private mapZoom = 1;
  private mapCursor = { x: 0, z: 0 };
  private inventoryOpen = false;
  private noiseTimer = 0;
  private radioToastCooldown = 0;
  private woundedNotified = false;

  // Vehicles and equipment.
  private thirdPerson = false;
  private avatarPhase = 0;
  private grenades = MAX_GRENADES;
  private grenadeCooldown = 0;
  private waypoint: Vector3Like | null = null;
  private vehicleDustTimer = 0;
  private vehicleAudioTimer = 0;

  // World clock and weather.
  private timeOfDay = START_HOUR;
  private weatherCloud = 0;
  private weatherTarget = 0;
  private weatherTimer = 100;

  // Rolling render stats for the low-poly performance readout.
  private perfFrames = 0;
  private perfTime = 0;

  private currentOperation: OperationId = 'valley-relay';

  // Campaign layer: sectors, streaming tiers, supply graph, journal and save.
  private playtimeSec = 0;
  private autosaveTimer = 0;
  /** Monotonic campaign clock in hours (campaign day = campaignTime / 24). */
  private campaignTime = START_HOUR;
  private journal: SaveJournalEntry[] = [];
  private lastSaveBytes = 0;
  private saveNotice = '';

  // M2 combat rules: wounds, suppression, comms and derived player modifiers.
  private readonly wounds = new WoundSystem();
  private readonly suppression = new SuppressionSystem();
  private readonly comms = new CommsSystem();
  private playerAimMod = 1;
  private playerReloadMod = 1;
  private playerLoadKg = 0;
  private playerLoadBand = 'light';

  // M3 campaign systems: contract board panel state.
  private contractsOpen = false;
  // M5 slice polish: field journal panel, radio feed and frame/tick perf counters.
  private journalOpen = false;
  private perfState = {
    frames: 0,
    frameMsTotal: 0,
    maxFrameMs: 0,
    frameIntervalMsTotal: 0,
    maxIntervalMs: 0,
    over33Ms: 0,
    simMsTotal: 0,
    renderMsTotal: 0,
    streamingMsTotal: 0,
    supplyMsTotal: 0,
    campaignMsTotal: 0,
    aiMsTotal: 0,
  };
  private perfLastRaf = 0;

  // M4 FOB: site prompt, armory and aid station effect timers.
  private fobPrompt: FobPrompt | null = null;
  private fobArmoryTimer = 0;
  private fobAidTimer = 0;

  private constructor(
    private readonly physics: Physics,
    private readonly renderer: Renderer,
    private readonly environment: Environment,
    private readonly mission: MissionManager,
    private readonly input: Input,
    private readonly audio: AudioSystem,
    private readonly player: PlayerController,
    private readonly hud: HUD,
    private readonly weapons: WeaponSystem,
    private readonly ballistics: BallisticsSystem,
    private readonly health: HealthSystem,
    private readonly nav: NavMeshRuntime,
    private readonly enemies: EnemyManager,
    private readonly squad: SquadManager,
    private readonly tacticalMap: TacticalMap,
    private readonly commandMenu: CommandMenu,
    private readonly contractPanel: ContractPanel,
    private readonly journalPanel: JournalPanel,
    private readonly vehicles: VehicleSystem,
    private readonly airSupport: AirSupportSystem,
    private readonly inventory: InventoryPanel,
    private readonly playerAvatar: SoldierModel,
    private readonly world: WorldModel,
    private readonly streaming: Streaming,
    private readonly convoys: ConvoySystem,
    private readonly intel: IntelSystem,
    private readonly director: CampaignDirector,
    private readonly contracts: ContractBoard,
    private readonly fobs: FobSystem,
    private readonly saveStore: SaveStore,
    private readonly settings: PlayerSettings,
    private readonly debug: boolean,
  ) {
    this.bind();
    this.hud.setOperations(OPERATION_CARDS);
    this.applyBriefing();
    this.showMenu();
  }

  static async create(): Promise<Game> {
    const canvas = document.getElementById('game-canvas');
    const uiRoot = document.getElementById('ui-root');
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Canvas #game-canvas is missing.');
    if (!uiRoot) throw new Error('UI root #ui-root is missing.');

    const debug = new URLSearchParams(window.location.search).has('debug');
    const settings = loadSettings();

    // CC0 gun, flora and squad-kit props must be ready before the world is built.
    await loadAssetLibrary();

    const physics = new Physics();
    await physics.init();

    const renderer = new Renderer(canvas, settings.fov);
    renderer.setQuality(settings.shadows, settings.renderScale);
    const environment = new Environment(renderer.scene, physics, WORLD_CONFIG);
    const heightAt = (x: number, z: number): number => environment.heightAt(x, z);
    const world = generateWorld();
    const streaming = new Streaming(world);
    const saveStore = new SaveStore({
      maxBytes: Math.min(world.campaign.save.maxBytes, 2 * 1024 * 1024),
    });

    const vehicles = new VehicleSystem(renderer.scene, physics, environment);
    // Viper 1 tracks a moving hostile vehicle if the tasked point is close to one.
    const airSupport = new AirSupportSystem(renderer.scene, heightAt, (targetPoint) => {
      let best: { x: number; z: number } | null = null;
      let bestDist = 11.5;
      for (const v of vehicles.getEnemyStates()) {
        if (v.destroyed) continue;
        const d = Math.hypot(v.x - targetPoint.x, v.z - targetPoint.z);
        if (d < bestDist) {
          bestDist = d;
          best = { x: v.x, z: v.z };
        }
      }
      return best;
    });
    const convoys = new ConvoySystem(world, vehicles);
    const intel = new IntelSystem({
      ...world.campaign.intel,
      secondsPerHour: world.campaign.campaignDaySeconds / 24,
    });
    const director = new CampaignDirector(world.campaign.director, { seed: world.seed });
    const contracts = new ContractBoard(world.contracts.templates, world.contracts.board);
    const fobs = new FobSystem(world.fob, world.fobModules);

    const audio = new AudioSystem();
    audio.setVolume(settings.masterVolume);

    const input = new Input(debug);
    input.attach(canvas);

    // Combat systems.
    const weapons = new WeaponSystem();
    renderer.attachViewModel(weapons.viewModel);
    const ballistics = new BallisticsSystem(renderer.scene, physics, environment);
    const health = new HealthSystem({ maxHealth: 100, medkits: 2, maxMedkits: 3 });

    // AI navigation and perception, then the two AI managers.
    // One physics step refreshes Rapier's query pipeline so downward rays see the colliders.
    physics.refreshQueries();
    const perception = new PerceptionSystem(physics);
    const nav = new NavMeshRuntime(physics, {
      minX: -54,
      maxX: 54,
      minZ: -46,
      maxZ: 72,
      cellSize: 1.6,
      heightAt: (x, z) => environment.heightAt(x, z),
    });
    nav.build();
    const aiWorld: AIWorld = {
      scene: renderer.scene,
      nav,
      perception,
      physics,
      heightAt: (x, z) => environment.heightAt(x, z),
    };
    const enemies = new EnemyManager(aiWorld);
    const squad = new SquadManager(aiWorld);

    // UI: HUD builds the main template first, then the overlays append themselves.
    const hud = new HUD(uiRoot);
    const tacticalMap = new TacticalMap(uiRoot, heightAt);
    const commandMenu = new CommandMenu(uiRoot);
    const contractPanel = new ContractPanel(document.body);
    const journalPanel = new JournalPanel(document.body);
    const inventory = new InventoryPanel(uiRoot);
    hud.setSettings(settings);

    const mission = new MissionManager(environment, buildMission(environment, 'valley-relay'), {
      isVehicleDestroyed: (id) => vehicles.isDestroyed(id),
      getVehiclePosition: (id) => {
        const view = vehicles.getViews().find((v) => v.id === id);
        return view ? { x: view.x, y: 0, z: view.z } : null;
      },
    });

    const spawn: Vector3Like = {
      x: environment.locations.insertion.x,
      y: environment.locations.insertion.y + 0.08,
      z: environment.locations.insertion.z,
    };
    const player = new PlayerController(physics, renderer, audio, spawn, settings);

    // Third-person body for the player, shown when the camera is pulled back.
    const playerAvatar = createSoldierModel(PLAYER_PALETTE, null);
    playerAvatar.group.name = 'player-avatar';
    playerAvatar.group.visible = false;
    renderer.scene.add(playerAvatar.group);

    return new Game(
      physics,
      renderer,
      environment,
      mission,
      input,
      audio,
      player,
      hud,
      weapons,
      ballistics,
      health,
      nav,
      enemies,
      squad,
      tacticalMap,
      commandMenu,
      contractPanel,
      journalPanel,
      vehicles,
      airSupport,
      inventory,
      playerAvatar,
      world,
      streaming,
      convoys,
      intel,
      director,
      contracts,
      fobs,
      saveStore,
      settings,
      debug,
    );
  }

  run(): void {
    requestAnimationFrame(this.frame);
    if (this.debug) this.startRun();
  }

  private bind(): void {
    this.hud.onDeploy = () => this.startRun();
    this.hud.onResume = () => this.resumeRun();
    this.hud.onRestart = () => this.restartRun();
    this.hud.onMainMenu = () => this.returnToMenu();
    this.hud.onSelectOperation = (id) => {
      if (this.state !== 'menu' || !OPERATION_MAP[id]) return;
      this.currentOperation = id as OperationId;
      this.applyBriefing();
      this.startRun();
    };
    this.hud.onContinue = () => this.continueRun();
    this.hud.onSave = () => this.saveGame(true);
    this.hud.onSettingsChange = (next) => this.handleSettingsChange(next);
    this.commandMenu.onOrder = (order, option) => this.handleSquadOrder(order, option);
    this.contractPanel.onAccept = (id) => this.handleAcceptContract(id);

    this.input.setCallbacks({
      onPauseRequested: (reason) => this.onInputPause(reason),
      onLockError: () => this.onLockError(),
    });

    window.addEventListener('resize', this.onResize);
    (window as Window & { __IRONVEIL__?: Game }).__IRONVEIL__ = this;
  }

  private readonly onResize = (): void => {
    this.renderer.resize(window.innerWidth, window.innerHeight);
  };

  private applyBriefing(): void {
    const op = OPERATION_MAP[this.currentOperation];
    const briefing: BriefingInfo = {
      title: op.title,
      deployLabel: `DEPLOY // ${op.deployLabel}`,
      primary: op.primary,
      exfil: op.exfil,
      note: op.note,
    };
    this.hud.setBriefing(briefing);
  }

  private handleSettingsChange(next: PlayerSettings): void {
    Object.assign(this.settings, next);
    saveSettings(this.settings);
    this.renderer.setQuality(this.settings.shadows, this.settings.renderScale);
    this.audio.setVolume(this.settings.masterVolume);
  }

  /** Read-only state summary for debugging and automated checks. */
  debugState(): Record<string, unknown> {
    const snapshot = this.mission.getSnapshot();
    return {
      state: this.state,
      mapOpen: this.mapOpen,
      mapZoom: this.mapZoom,
      mapCursor: { ...this.mapCursor },
      inventoryOpen: this.inventoryOpen,
      commandOpen: this.commandMenu.isOpen,
      contractPanelOpen: this.contractsOpen,
      journalOpen: this.journalOpen,
      journalCount: this.journal.length,
      perf: this.perf,
      panelOpen: this.hud.isPanelOpen,
      operation: this.currentOperation,
      player: {
        x: this.player.feet.x,
        y: this.player.feet.y,
        z: this.player.feet.z,
        yaw: this.player.yaw,
        pitch: this.player.pitch,
        stance: this.player.stance,
        grounded: this.player.grounded,
        stamina: this.player.stamina,
        speed: this.player.horizontalSpeed,
        thirdPerson: this.thirdPerson,
        fov: this.player.viewFov,
      },
      health: {
        current: this.health.current,
        state: this.health.state,
        medkits: this.health.medkitCount,
      },
      wounds: {
        entries: this.wounds.serialize(),
        effects: this.wounds.effects,
        bleedPerMin: this.wounds.bleedPerMin,
        treatment: this.wounds.treatment ? { ...this.wounds.treatment } : null,
        treatmentProgress: this.wounds.treatmentProgress,
      },
      suppression: this.suppression.get('player'),
      comms: {
        state: this.comms.currentState,
        pending: this.comms.pendingOrders.map((o) => ({ id: o.id, order: o.request.order, side: o.request.side, mode: o.mode })),
      },
      load: { kg: this.playerLoadKg, band: this.playerLoadBand },
      playerAimMod: this.playerAimMod,
      playerReloadMod: this.playerReloadMod,
      weapon: {
        id: this.weapons.equipped.id,
        name: this.weapons.equipped.name,
        slot: this.weapons.equippedSlot,
        role: this.weapons.equipped.role ?? '',
        caliber: this.weapons.equipped.caliber,
        magazineSize: this.weapons.equipped.magazineSize,
        scopeT: this.weapons.scopeT,
        ammoInMag: this.weapons.ammoInMag,
        reserve: this.weapons.reserve,
        fireMode: this.weapons.fireMode,
        reloading: this.weapons.isReloading,
        adsT: this.weapons.adsT,
        spread: this.weapons.spread,
        spreadMod: this.weapons.accuracySpreadMod,
        reloadMod: this.weapons.reloadTimeMod,
        slots: this.weapons.getInventory(),
      },
      grenades: this.grenades,
      activeGrenades: this.ballistics.activeGrenades,
      vehicles: this.vehicles.getViews(),
      enemyVehicles: this.vehicles.getEnemyStates(),
      airSupport: this.airSupport.getStatus(),
      vehicle: this.vehicles.getActiveState(),
      vehicleHud: this.vehicles.getActiveHud(),
      vehicleWeapon: this.vehicles.getActiveWeaponState(),
      waypoint: this.waypoint ? { ...this.waypoint } : null,
      timeOfDay: this.timeOfDay,
      weather: this.weatherCloud,
      settings: { ...this.settings },
      kills: this.kills,
      enemies: this.enemies.getEnemyView(),
      enemyTactics: this.enemies.getTacticalState(),
      squad: this.squad.getStates(),
      contacts: this.enemies.getContacts(),
      projectiles: this.ballistics.activeProjectiles,
      objective: snapshot.activeObjective?.id ?? null,
      missionTitle: snapshot.title,
      missionStatus: snapshot.status,
      missionObjectives: snapshot.objectives.map((o) => ({ id: o.id, kind: o.kind, completed: o.completed, target: o.target, count: o.count, targetIds: o.targetIds, targetVehicles: o.targetVehicles })),
      navReady: this.nav.isReady,
      streaming: this.streaming.getSnapshot(),
      campaignTime: this.campaignTime,
      convoys: this.convoys.getViews().map((view) => ({
        ...view,
        liveVehicles: this.convoys.getLiveVehicleIds(view.id),
      })),
      supplyNodes: this.convoys.graph.getNodes().map((node) => ({
        id: node.id,
        owner: node.owner,
        operational: node.operational,
        stock: { ...node.stock },
        capacity: { ...node.capacity },
      })),
      journal: this.journal.slice(-10),
      contracts: this.contracts.getContracts().map((contract) => ({
        id: contract.id,
        templateId: contract.templateId,
        kind: contract.kind,
        title: contract.title,
        state: contract.state,
        progress: contract.progress,
        target: { ...contract.target },
        window: { ...contract.window },
      })),
      contractStanding: this.contracts.getStanding(),
      fob: {
        ...this.fobs.getStatus(),
        prompt: this.fobPrompt ? { ...this.fobPrompt } : null,
      },
      directorOrders: this.director.getOrders().map((order) => ({
        ...order,
        target: { ...order.target },
        allocated: { ...order.allocated },
      })),
      playtimeSec: this.playtimeSec,
      autosaveTimer: this.autosaveTimer,
      save: {
        available: this.saveStore.available,
        hasSave: this.saveStore.hasSave(),
        bytes: this.saveStore.sizeBytes(),
        lastBytes: this.lastSaveBytes,
        error: this.saveStore.error,
        notice: this.saveNotice,
      },
    };
  }

  private spawnPoint(): Vector3Like {
    return {
      x: this.environment.locations.insertion.x,
      y: this.environment.locations.insertion.y + 0.08,
      z: this.environment.locations.insertion.z,
    };
  }

  private syncViewVisibility(): void {
    const active = this.state === 'playing';
    const driving = this.vehicles.isDriving;
    const firstPerson = !this.thirdPerson || this.weapons.adsActive;
    this.weapons.setViewModelVisible(active && !driving && firstPerson);
    this.playerAvatar.group.visible = active && !driving && !firstPerson;
  }

  private showMenu(): void {
    this.state = 'menu';
    this.input.setEnabled(false);
    this.audio.setVehicleAudio(null, 0);
    this.renderer.setTimeOfDay(MENU_HOUR, 0.05);
    this.syncViewVisibility();
    this.refreshSaveAvailability();
    this.hud.setSaveStatus('');
    this.hud.showStart();
    this.lastTime = performance.now();
  }

  private closeOverlays(): void {
    this.mapOpen = false;
    this.tacticalMap.hide();
    this.commandMenu.hide();
    this.contractsOpen = false;
    this.contractPanel.hide();
    this.journalOpen = false;
    this.journalPanel.hide();
    this.inventoryOpen = false;
    this.inventory.hide();
  }

  /** Restores the world, combat state, vehicles and AI to the start of the operation. */
  private resetWorld(): void {
    this.convoys.reset();
    this.streaming.reset();
    this.intel.reset();
    this.director.reset();
    this.contracts.reset();
    this.fobs.reset();
    this.fobPrompt = null;
    this.fobArmoryTimer = 0;
    this.fobAidTimer = 0;
    this.vehicles.reset();
    this.airSupport.reset();
    this.environment.reset();
    this.mission.load(buildMission(this.environment, this.currentOperation));
    this.ballistics.clear();
    this.weapons.reset();
    this.health.reset();
    this.wounds.reset();
    this.suppression.clear();
    this.comms.clear();
    this.player.moveSpeedMod = 1;
    this.player.sprintAllowed = true;
    this.player.staminaDrainMod = 1;
    this.playerAimMod = 1;
    this.playerReloadMod = 1;
    this.playerLoadKg = 0;
    this.playerLoadBand = 'light';

    const spawn = this.spawnPoint();
    this.player.reset(spawn, 0);
    this.streaming.update(spawn.x, spawn.z);
    this.enemies.reset();
    this.squad.reset(spawn, 0);
    this.squad.setKnownContact(null);

    this.kills = 0;
    this.noiseTimer = 0;
    this.radioToastCooldown = 0;
    this.woundedNotified = false;
    this.missionSnapshot = null;
    this.playtimeSec = 0;
    this.autosaveTimer = 0;
    this.campaignTime = START_HOUR;
    this.journal = [];
    this.lastSaveBytes = this.saveStore.sizeBytes();
    this.saveNotice = '';
    // First contract offers of the run (silent: no toasts while resetting).
    this.handleBoardEvents(this.contracts.update(this.boardContext()), false);

    this.thirdPerson = false;
    this.avatarPhase = 0;
    this.grenades = MAX_GRENADES;
    this.grenadeCooldown = 0;
    this.waypoint = null;
    this.environment.setWaypoint(null);
    this.vehicleDustTimer = 0;
    this.vehicleAudioTimer = 0;
    this.timeOfDay = START_HOUR;
    this.weatherCloud = 0;
    this.weatherTarget = 0;
    this.weatherTimer = 100;
    this.renderer.setTimeOfDay(this.timeOfDay, this.weatherCloud);
    this.audio.setVehicleAudio(null, 0);

    this.mapZoom = 1;
    this.mapCursor = { x: spawn.x, z: spawn.z };
    this.closeOverlays();
    this.hud.clearFeeds();
    this.perfReset();
    this.resetInteraction();
    this.playerAvatar.group.visible = false;
    this.playerAvatar.legL.rotation.x = 0;
    this.playerAvatar.legR.rotation.x = 0;
  }

  // -------------------------------------------------------------------------
  // State transitions
  // -------------------------------------------------------------------------

  private startRun(): void {
    if (this.state !== 'menu') return;

    this.resetWorld();
    this.state = 'playing';
    this.lastObjectiveKey = '';
    this.resetInteraction();
    this.syncViewVisibility();

    this.audio.setPaused(false);
    void this.audio.init();

    this.hud.showPlaying();
    this.input.setEnabled(true);
    this.lastTime = performance.now();
    this.requestControl();
  }

  // -------------------------------------------------------------------------
  // Save / load (M0)
  // -------------------------------------------------------------------------

  /** Captures the current world, player, mission and sector state. */
  private buildSave(): SaveData {
    const now = new Date().toISOString();
    const previous = this.saveStore.load();
    const missionState = this.mission.getState();
    const weaponState = this.weapons.getSaveState();
    const build = this.environment.getBuildState();
    const waypoint = this.waypoint;

    return {
      version: SAVE_VERSION,
      meta: {
        saveId: 'local-1',
        createdAt: previous?.meta.createdAt ?? now,
        updatedAt: now,
        playtimeSec: this.playtimeSec,
        worldSeed: this.world.seed,
        timeOfDay: this.timeOfDay,
        weatherCloud: this.weatherCloud,
        campaignDay: this.campaignTime / 24,
      },
      player: {
        x: this.player.feet.x,
        y: this.player.feet.y,
        z: this.player.feet.z,
        yaw: this.player.yaw,
        pitch: this.player.pitch,
        stance: this.player.stance,
        thirdPerson: this.thirdPerson,
        health: this.health.current,
        stamina: this.player.stamina,
        medkits: this.health.medkitCount,
        grenades: this.grenades,
        weaponSlot: weaponState.equippedSlot,
        weapons: weaponState.slots,
        waypoint: waypoint ? { ...waypoint } : null,
        wounds: this.wounds.serialize(),
      },
      world: {
        generatorOn: build.generatorOn,
        relayOnline: build.relayOnline,
        supplyOpen: build.supplyOpen,
        props: build.props,
        vehicles: this.vehicles.getSaveState(),
      },
      mission: {
        operation: this.currentOperation,
        status: missionState.status,
        activeIndex: missionState.activeIndex,
        elapsed: missionState.elapsed,
        completedIds: [...missionState.completedIds],
        kills: this.kills,
      },
      sectors: this.streaming.getStates(),
      visitedSectors: this.streaming.getVisited(),
      journal: this.journal.map((entry) => ({ ...entry })),
      logistics: this.convoys.serialize(this.campaignTime),
      intel: this.intel.serialize(),
      director: this.director.serialize(),
      contracts: this.contracts.serialize(),
      fobs: this.fobs.serialize(),
    };
  }

  /** Restores a validated save after resetWorld() prepared the mission. */
  private applySave(save: SaveData): void {
    const p = save.player;
    const ground = this.environment.heightAt(p.x, p.z);
    const feet = { x: p.x, y: ground + 0.08, z: p.z };
    this.player.placeAt(feet, p.yaw);
    this.player.pitch = p.pitch;
    this.player.stance = p.stance;
    this.player.eyeHeight = PLAYER.eyeHeight[p.stance];
    this.player.stamina = clamp(p.stamina, 0, 100);
    this.player.eyePosition = { x: feet.x, y: feet.y + this.player.eyeHeight, z: feet.z };
    this.thirdPerson = Boolean(p.thirdPerson);

    this.health.restore(p.health, p.medkits);
    this.wounds.restore(p.wounds);
    this.suppression.clear();
    this.comms.clear();
    this.grenades = clamp(Math.floor(p.grenades), 0, MAX_GRENADES);
    this.weapons.applySaveState({ equippedSlot: p.weaponSlot, slots: p.weapons });

    this.environment.applyBuildState({
      generatorOn: save.world.generatorOn,
      relayOnline: save.world.relayOnline,
      supplyOpen: save.world.supplyOpen,
      props: save.world.props,
    });
    this.vehicles.applySaveState(save.world.vehicles);

    this.mission.restoreState({
      activeIndex: save.mission.activeIndex,
      elapsed: save.mission.elapsed,
      status: save.mission.status,
      reason: null,
      completedIds: save.mission.completedIds,
    });

    this.kills = Math.max(0, Math.floor(save.mission.kills));
    this.waypoint = p.waypoint ? { ...p.waypoint } : null;
    this.environment.setWaypoint(this.waypoint);

    this.timeOfDay = clamp(save.meta.timeOfDay, 0, 23.999);
    this.weatherCloud = clamp(save.meta.weatherCloud, 0, 1);
    this.weatherTarget = this.weatherCloud;
    this.campaignTime = Math.max(0, save.meta.campaignDay * 24);
    this.journal = Array.isArray(save.journal) ? save.journal.map((entry) => ({ ...entry })) : [];
    this.playtimeSec = Math.max(0, save.meta.playtimeSec);
    this.renderer.setTimeOfDay(this.timeOfDay, this.weatherCloud);

    this.streaming.reset(save.sectors, save.visitedSectors);
    this.streaming.update(feet.x, feet.z);
    this.convoys.restore(save.logistics);
    this.intel.restore(save.intel);
    this.director.restore(save.director);
    this.contracts.restore(save.contracts);
    this.fobs.restore(save.fobs, this.convoys.graph);
    this.fobPrompt = null;
    this.fobArmoryTimer = 0;
    this.fobAidTimer = 0;

    this.missionSnapshot = null;
    this.noiseTimer = 0;
    this.radioToastCooldown = 0;
    this.woundedNotified = this.health.current < 30;
    this.grenadeCooldown = 0;
  }

  /** Writes the save slot. Manual saves also update the pause-menu status line. */
  saveGame(manual = false): boolean {
    if (this.state !== 'playing' && this.state !== 'paused') return false;
    const result = this.saveStore.save(this.buildSave());
    this.lastSaveBytes = result.bytes;
    if (result.ok) {
      this.autosaveTimer = 0;
      const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      this.saveNotice = `SAVED // ${(result.bytes / 1024).toFixed(1)} KB // ${stamp}`;
      this.refreshSaveAvailability();
    } else {
      this.saveNotice = `SAVE FAILED // ${result.error ?? 'UNKNOWN ERROR'}`;
    }
    if (manual) this.hud.setSaveStatus(this.saveNotice);
    return result.ok;
  }

  private refreshSaveAvailability(): void {
    const save = this.saveStore.load();
    if (!save) {
      this.hud.setSaveAvailable(false);
      return;
    }
    const op = OPERATION_MAP[save.mission.operation];
    this.hud.setSaveAvailable(true, op ? `CONTINUE // ${op.title}` : 'CONTINUE OPERATION');
  }

  private continueRun(): void {
    if (this.state !== 'menu') return;
    const save = this.saveStore.load();
    if (!save) {
      this.refreshSaveAvailability();
      return;
    }
    const op = OPERATION_MAP[save.mission.operation];
    this.currentOperation = (op ? save.mission.operation : 'valley-relay') as OperationId;
    this.applyBriefing();

    this.resetWorld();
    this.applySave(save);

    this.state = 'playing';
    this.lastObjectiveKey = '';
    this.resetInteraction();
    this.syncViewVisibility();

    this.audio.setPaused(false);
    void this.audio.init();

    this.hud.showPlaying();
    this.input.setEnabled(true);
    this.lastTime = performance.now();
    this.requestControl();
  }

  private resumeRun(): void {
    if (this.state !== 'paused') return;

    this.state = 'playing';
    this.resetInteraction();
    this.closeOverlays();
    this.audio.setPaused(false);
    void this.audio.init();

    this.syncViewVisibility();
    this.hud.showPlaying();
    this.input.setEnabled(true);
    this.lastTime = performance.now();
    this.requestControl();
  }

  private restartRun(): void {
    if (this.state !== 'paused' && this.state !== 'won' && this.state !== 'lost') return;

    this.resetWorld();
    this.state = 'playing';
    this.lastObjectiveKey = '';
    this.resetInteraction();
    this.syncViewVisibility();

    this.audio.setPaused(false);
    void this.audio.init();

    this.hud.showPlaying();
    this.input.setEnabled(true);
    this.lastTime = performance.now();
    this.requestControl();
  }

  private returnToMenu(): void {
    if (this.state === 'playing') return;
    if (!this.debug) this.input.exitPointerLock();
    this.resetWorld();
    this.audio.setPaused(false);
    this.showMenu();
  }

  private pause(reason: PauseReason): void {
    if (this.state !== 'playing') return;

    this.state = 'paused';
    this.input.setEnabled(false);
    if (!this.debug) this.input.exitPointerLock();
    this.audio.setPaused(true);
    this.closeOverlays();
    this.resetInteraction();
    this.syncViewVisibility();
    this.hud.showPaused(reason);
    this.saveGame(false);
    this.hud.setSaveStatus(this.saveNotice);
  }

  private onInputPause(reason: InputPauseReason): void {
    this.pause(reason === 'lock' ? 'lock' : 'user');
  }

  private onLockError(): void {
    this.pause('error');
  }

  private requestControl(): void {
    if (this.debug) return;
    this.input.requestPointerLock();
  }

  private completeMission(snapshot: MissionSnapshot): void {
    if (this.state !== 'playing') return;

    this.state = 'won';
    this.input.setEnabled(false);
    this.audio.setVehicleAudio(null, 0);
    if (!this.debug) this.input.exitPointerLock();
    this.resetInteraction();
    this.closeOverlays();
    this.environment.setObjectiveMarker(null);
    this.audio.objectiveCue();
    this.syncViewVisibility();
    this.hud.showComplete(
      snapshot,
      {
        kills: this.kills,
        squadAlive: this.squad.aliveCount,
        squadTotal: this.squad.totalCount,
        health: this.health.current,
      },
      OPERATION_MAP[this.currentOperation]?.completeCopy,
    );
  }

  private failMission(snapshot: MissionSnapshot): void {
    if (this.state !== 'playing') return;

    this.state = 'lost';
    this.input.setEnabled(false);
    this.audio.setVehicleAudio(null, 0);
    if (!this.debug) this.input.exitPointerLock();
    this.audio.setPaused(true);
    this.resetInteraction();
    this.closeOverlays();
    this.environment.setObjectiveMarker(null);
    this.syncViewVisibility();
    this.hud.showFailed(snapshot);
  }

  // -------------------------------------------------------------------------
  // Vehicles
  // -------------------------------------------------------------------------

  private tryEnterVehicle(): void {
    const near = this.vehicles.findNearest(this.player.feet);
    if (!near) return;
    if (!this.vehicles.enter(near.id)) return;
    this.resetInteraction();
    this.player.pitch = clamp(this.player.pitch, -0.6, 0.4);
    this.player.forward = {
      x: -Math.sin(this.player.yaw) * Math.cos(this.player.pitch),
      y: Math.sin(this.player.pitch),
      z: -Math.cos(this.player.yaw) * Math.cos(this.player.pitch),
    };
    this.audio.uiClick();
    this.hud.toast(`VEHICLE // ${near.name}`, 'info');
  }

  private placeOnFoot(exit: VehicleEjection): void {
    const snapped = this.nav.nearestWalkable(exit.position, 3.5) ?? exit.position;
    const pos = { x: snapped.x, y: this.environment.heightAt(snapped.x, snapped.z) + 0.08, z: snapped.z };
    this.player.placeAt(pos, exit.yaw);
    this.audio.setVehicleAudio(null, 0);
    this.audio.uiClick();
  }

  private ejectPlayer(exit: VehicleEjection): void {
    this.placeOnFoot(exit);
    this.hud.toast('VEHICLE DESTROYED // EJECTED', 'warn');
  }

  private handleVehicleDestroyed(result: VehicleDamageResult): void {
    this.audio.explosion(result.position);
    this.ballistics.spawnExplosion(result.position);
    this.hud.toast(`VEHICLE DESTROYED // ${result.name}`, 'warn');
    const eject = this.vehicles.takeEjection();
    if (eject) this.ejectPlayer(eject);
  }

  private applyVehicleCamera(state: VehicleActiveState): void {
    const pitch = clamp(this.player.pitch, -0.8, 0.5);
    const base = { x: state.position.x, y: state.position.y + state.height * 0.72, z: state.position.z };
    const cp = Math.cos(pitch);
    const fx = -Math.sin(this.player.yaw) * cp;
    const fy = Math.sin(pitch);
    const fz = -Math.cos(this.player.yaw) * cp;
    const distByKind: Record<string, number> = { ltv: 8.2, truck: 10.5, apc: 10.5, tank: 12, heli: 12.5 };
    const dist = distByKind[state.kind] ?? 9;
    const off = { x: -fx * dist, y: -fy * dist + 1.2, z: -fz * dist };
    const len = Math.hypot(off.x, off.y, off.z) || 1;
    const dir = { x: off.x / len, y: off.y / len, z: off.z / len };
    let scale = 1;
    const hit = this.physics.castRay(base, dir, len + 0.2);
    if (hit && hit.distance < len) scale = Math.max(0.22, (hit.distance - 0.2) / len);
    const pos = { x: base.x + off.x * scale, y: base.y + off.y * scale, z: base.z + off.z * scale };
    const ground = this.environment.heightAt(pos.x, pos.z) + 0.35;
    if (pos.y < ground) pos.y = ground;
    const fov = this.settings.fov + clamp(Math.abs(state.speed) * 0.22, 0, 4);
    this.renderer.applyExternalCamera(pos, this.player.yaw, pitch, fov);
  }

  private applyThirdPersonCamera(dt: number): void {
    const feet = this.player.feet;
    const base = { x: feet.x, y: feet.y + this.player.eyeHeight + 0.32, z: feet.z };
    const f = this.player.forward;
    const rightX = Math.cos(this.player.yaw);
    const rightZ = -Math.sin(this.player.yaw);
    const off = { x: -f.x * 3.1 + rightX * 0.55, y: -f.y * 3.1 + 0.12, z: -f.z * 3.1 + rightZ * 0.55 };
    const len = Math.hypot(off.x, off.y, off.z) || 1;
    const dir = { x: off.x / len, y: off.y / len, z: off.z / len };
    let scale = 1;
    const hit = this.physics.castRay(base, dir, len + 0.15);
    if (hit && hit.distance < len) scale = Math.max(0.16, (hit.distance - 0.12) / len);
    const pos = { x: base.x + off.x * scale, y: base.y + off.y * scale, z: base.z + off.z * scale };
    const ground = this.environment.heightAt(pos.x, pos.z) + 0.28;
    if (pos.y < ground) pos.y = ground;
    this.renderer.applyExternalCamera(pos, this.player.yaw, this.player.pitch, this.player.viewFov);

    const avatar = this.playerAvatar;
    avatar.group.position.set(feet.x, feet.y, feet.z);
    avatar.group.rotation.y = this.player.yaw + Math.PI;
    const moving = this.player.grounded && this.player.horizontalSpeed > 0.4;
    this.avatarPhase += dt * (moving ? (this.player.sprinting ? 12.5 : 7.8) : 0);
    const swing = moving ? Math.sin(this.avatarPhase) * (this.player.sprinting ? 0.72 : 0.5) : 0;
    avatar.legL.rotation.x = swing;
    avatar.legR.rotation.x = -swing;
    avatar.group.visible = true;
  }

  // -------------------------------------------------------------------------
  // Interaction
  // -------------------------------------------------------------------------

  private resetInteraction(): void {
    this.currentInteractable = null;
    this.interactProgress = 0;
    this.interactConsumed = false;
    this.hud.setPrompt(null);
  }

  private findNearestInteractable(): InteractableDefinition | null {
    let best: InteractableDefinition | null = null;
    let bestDistance = Infinity;

    for (const item of this.environment.interactables) {
      if (!item.enabled) continue;

      const dx = item.position.x - this.player.feet.x;
      const dz = item.position.z - this.player.feet.z;
      const horizontal = Math.hypot(dx, dz);
      if (horizontal > item.radius) continue;
      if (Math.abs(item.position.y - this.player.eyePosition.y) > 2.8) continue;

      if (horizontal < bestDistance) {
        bestDistance = horizontal;
        best = item;
      }
    }
    return best;
  }

  private updateInteraction(dt: number, frame: InputFrame): void {
    if (this.fobPrompt) {
      // The FOB site prompt owns the E key while the player stands at the site.
      this.currentInteractable = null;
      this.interactProgress = 0;
      this.interactConsumed = false;
      return;
    }
    if (!frame.interactHeld) {
      this.interactProgress = 0;
      this.interactConsumed = false;
    }

    const nearest = this.findNearestInteractable();
    if (nearest !== this.currentInteractable) {
      this.currentInteractable = nearest;
      this.interactProgress = 0;
      this.interactConsumed = false;
    }
    if (!nearest) return;

    if (frame.interactHeld && !this.interactConsumed) {
      const quarterBefore = Math.floor(this.interactProgress * 4);
      this.interactProgress = Math.min(1, this.interactProgress + dt / Math.max(nearest.holdTime, 0.05));

      if (this.interactProgress < 1 && Math.floor(this.interactProgress * 4) > quarterBefore) {
        this.audio.interactTick(this.interactProgress);
      }

      if (this.interactProgress >= 1) this.finishInteraction(nearest);
    }
  }

  private finishInteraction(item: InteractableDefinition): void {
    this.interactConsumed = true;

    const applied = this.environment.useInteractable(item.id);
    if (!applied) {
      this.interactProgress = 0;
      this.interactConsumed = false;
      return;
    }

    const advanced = this.mission.completeInteraction(item.id);
    if (advanced) {
      this.interactProgress = 0;
      this.audio.interactComplete();
      return;
    }

    if (item.kind === 'supply') {
      this.player.restoreStamina();
      this.health.resupply();
      this.weapons.refill();
      this.grenades = MAX_GRENADES;
      this.audio.interactComplete();
      this.hud.toast('SUPPLIES SECURED // AMMO, MEDKITS, FRAGS, STAMINA RESTORED', 'success');
    } else {
      this.interactProgress = 0;
      this.interactConsumed = false;
    }
  }

  // -------------------------------------------------------------------------
  // Player combat
  // -------------------------------------------------------------------------

  private playerTargetList(): HitTarget[] {
    return [...this.enemies.getHitTargets(), ...this.vehicles.getHitTargets()];
  }

  private playerFire(shot: ShotRequest): void {
    const muzzle = this.weapons.muzzlePosition();
    this.ballistics.fire({
      origin: shot.origin,
      direction: shot.direction,
      visualOrigin: muzzle,
      spec: shot.spec,
      ownerTeam: Team.Player,
      ownerId: 'player',
      targets: this.playerTargetList(),
    });
    this.audio.playerShot(shot.spec.skin);

    const stimulus = { position: this.player.feet, radius: shot.spec.noiseRadius, loudness: 1, kind: 'gunfire' as const };
    this.enemies.hearSound(stimulus);
    this.squad.hearSound(stimulus);
  }

  private vehicleFire(shot: VehicleShot): void {
    this.ballistics.fire({
      origin: shot.origin,
      direction: shot.direction,
      spec: shot.spec,
      ownerTeam: Team.Player,
      ownerId: 'player-vehicle',
      targets: [...this.enemies.getHitTargets(), ...this.vehicles.getHitTargets()],
      explosion: shot.explosion,
    });
    if (shot.explosion) this.audio.explosion(shot.origin);
    else this.audio.playerShot('rifle');

    const stimulus = { position: this.player.feet, radius: shot.spec.noiseRadius, loudness: 1, kind: 'gunfire' as const };
    this.enemies.hearSound(stimulus);
    this.squad.hearSound(stimulus);
  }

  private throwGrenade(): void {
    if (this.grenadeCooldown > 0 || this.grenades <= 0) return;
    const f = this.player.forward;
    const rightX = Math.cos(this.player.yaw);
    const rightZ = -Math.sin(this.player.yaw);
    const eye = this.player.eyePosition;
    const origin = {
      x: eye.x + f.x * 0.45 + rightX * 0.22,
      y: eye.y - 0.08,
      z: eye.z + f.z * 0.45 + rightZ * 0.22,
    };
    const velocity = {
      x: f.x * 15 + rightX * 1.2,
      y: f.y * 15 + 4.4,
      z: f.z * 15 + rightZ * 1.2,
    };
    this.ballistics.throwGrenade(origin, velocity, 2.6);
    this.grenades--;
    this.grenadeCooldown = GRENADE_COOLDOWN;
    this.audio.uiClick();
  }

  private useMedkit(): void {
    if (this.health.current <= 0) return;
    if (this.wounds.treatment) {
      this.hud.toast('TREATMENT ALREADY IN PROGRESS', 'info');
      return;
    }
    // Wounds need a timed treatment (M2); low stamina and suppression slow it down.
    if (this.wounds.hasWound) {
      if (this.health.medkitCount <= 0) {
        this.hud.toast('NO MEDKITS LEFT', 'warn');
        return;
      }
      const zone = pickTreatmentZone(this.wounds.state) ?? undefined;
      const speed = staminaTreatmentMult(this.player.stamina) * (1 - 0.25 * Math.min(0.6, this.suppression.get('player')));
      const duration = WOUND_CONFIG.treatment.medkitSec / Math.max(0.4, speed);
      const job = this.wounds.beginTreatment('medkit', zone, duration);
      if (job) {
        this.audio.medkit();
        this.hud.toast(`TREATING ${job.zone ? zoneLabel(job.zone) : 'WOUND'} // ${duration.toFixed(0)} S`, 'info');
        return;
      }
    }
    if (this.health.useMedkit()) {
      this.audio.medkit();
      this.hud.toast('MEDKIT APPLIED // +55 HEALTH', 'success');
    } else if (this.health.medkitCount <= 0) {
      this.hud.toast('NO MEDKITS LEFT', 'warn');
    } else if (this.health.current >= this.health.maxHealth) {
      this.hud.toast('HEALTH ALREADY FULL', 'info');
    }
  }

  /** Completes a medkit treatment: consumes one medkit, heals and reports the outcome. */
  private finishTreatment(completed: NonNullable<WoundTick['completed']>): void {
    if (completed.kind !== 'medkit') return;
    if (this.health.medkitCount > 0) {
      this.health.restore(this.health.current, this.health.medkitCount - 1);
      this.health.heal(WOUND_CONFIG.treatment.medkitHeal);
    }
    this.audio.medkit();
    if (completed.improved && completed.zone) {
      this.hud.toast(`WOUND TREATED // ${zoneLabel(completed.zone)}`, 'success');
    } else if (completed.stoppedBleed) {
      this.hud.toast('BLEEDING STOPPED // WOUND NEEDS AN AID STATION', 'info');
    } else {
      this.hud.toast('TREATMENT COMPLETE', 'success');
    }
  }

  private woundLabel(): string {
    const zone = pickTreatmentZone(this.wounds.state);
    if (!zone) return '';
    return `${zoneLabel(zone)} ${this.wounds.state.zones[zone].toUpperCase()}`;
  }

  private applyPlayerDamage(amount: number, zone?: WoundZone): void {
    if (this.state !== 'playing' || amount <= 0) return;

    // Armour absorbs most incoming damage while the player is seated in a vehicle.
    if (this.vehicles.isDriving) {
      const result = this.vehicles.damageActive(amount * 0.65);
      this.audio.playerHit();
      this.hud.damageFlash();
      if (result?.destroyed) {
        const eject = this.vehicles.takeEjection();
        if (eject) {
          this.handleVehicleDestroyedNoEject(result);
          this.ejectPlayer(eject);
        }
        this.health.damage(22);
        this.audio.playerHit();
        if (this.health.current <= 0) this.killPlayer();
      }
      return;
    }

    const died = this.health.damage(amount);
    // M2: a hit rolls a hit zone and adds a light/serious/critical wound (bleeds over time).
    const wound = this.wounds.applyHit(amount, zone);
    if (wound.zone && (wound.severity === 'serious' || wound.severity === 'critical')) {
      this.hud.toast(`WOUND // ${zoneLabel(wound.zone)} ${wound.severity.toUpperCase()}`, 'warn');
    }
    this.audio.playerHit();
    this.hud.damageFlash();

    if (died || this.health.current <= 0) {
      this.killPlayer();
      return;
    }

    if (!this.woundedNotified && this.health.current < 30) {
      this.woundedNotified = true;
      this.hud.toast('CRITICALLY WOUNDED // USE MEDKIT [H]', 'warn');
    }
  }

  private handleVehicleDestroyedNoEject(result: VehicleDamageResult): void {
    this.audio.explosion(result.position);
    this.ballistics.spawnExplosion(result.position);
    this.hud.toast(`VEHICLE DESTROYED // ${result.name}`, 'warn');
  }

  private killPlayer(): void {
    this.mission.fail('Operator down. You were killed in action before the operation could be completed.');
    this.handleSnapshot(this.mission.getSnapshot());
  }

  // -------------------------------------------------------------------------
  // Close air support
  // -------------------------------------------------------------------------

  private requestAirSupport(x: number, z: number): void {
    const target = { x, y: this.environment.heightAt(x, z), z };
    const result = this.airSupport.request(target, this.player.feet);
    if (!result.ok) {
      this.audio.dryFire();
      this.hud.toast(this.airSupportFailure(result), 'warn');
      return;
    }
    this.audio.radioBeep(false);
    if (this.mapOpen) this.closeMap();
    this.hud.toast(`VIPER 1 // GUN RUN TASKED ON GRID ${gridReference(target)} // CLEAR 22 M`, 'info');
  }

  private airSupportFailure(result: AirSupportRequestResult): string {
    if (result.ok) return '';
    switch (result.reason) {
      case 'busy':
        return 'VIPER 1 // GUN RUN ALREADY IN PROGRESS';
      case 'empty':
        return 'VIPER 1 // WINCHESTER, NO SORTIES LEFT';
      case 'cooldown':
        return `VIPER 1 // REARMING, READY IN ${Math.ceil(this.airSupport.getStatus().cooldown)}S`;
      case 'too-close':
        return 'AIR SUPPORT // TARGET TOO CLOSE, KEEP 22 M CLEAR';
      case 'too-far':
        return 'AIR SUPPORT // TARGET OUT OF RANGE';
    }
  }

  private processAirSupportEvents(events: AirSupportEvent[]): void {
    for (const event of events) {
      switch (event.type) {
        case 'inbound':
          this.audio.radioBeep(true);
          this.audio.airFlyby(event.target);
          this.hud.toast('VIPER 1 // INBOUND, GUN RUN', 'warn');
          break;
        case 'round':
          this.ballistics.spawnTracer(event.from, event.to, 0xffd27a, 0.13);
          this.audio.airCannon();
          break;
        case 'impact':
          this.resolveAirStrikeImpact(event.position);
          if (this.state !== 'playing') return;
          break;
        case 'complete':
          this.audio.radioBeep(false);
          this.hud.toast('VIPER 1 // EGRESSING, GUN RUN COMPLETE', 'info');
          break;
      }
    }
  }

  private resolveAirStrikeImpact(position: Vector3Like): void {
    if (this.state !== 'playing') return;
    this.audio.airImpact(position);
    this.ballistics.spawnExplosion(position);
    // Gun runs hit infantry and props like a heavy blast, but hulls take a wider,
    // heavier hit that is limited to hostile vehicles.
    this.applyBlast(position, {
      radius: 8.5,
      damage: 68,
      playerFactor: 0.65,
      squadFactor: 0.45,
      vehicleRadius: 11.5,
      vehicleDamage: 68 * 1.7,
      enemyVehiclesOnly: true,
      propDamage: 70,
    });
  }

  /** Area blast shared by barrels, grenades, tank shells and air support. */
  private resolveExplosion(center: Vector3Like, radius: number, damage: number): void {
    if (this.state !== 'playing') return;
    this.audio.explosion(center);
    this.ballistics.spawnExplosion(center);
    this.applyBlast(center, { radius, damage, playerFactor: 0.7, squadFactor: 1 });
  }

  /** Applies one area blast to the player, AI, vehicles, and optionally props. */
  private applyBlast(center: Vector3Like, opts: BlastOptions): void {
    const { radius, damage, playerFactor, squadFactor } = opts;
    const from = { x: center.x, y: center.y + 0.5, z: center.z };
    const pd = Math.hypot(this.player.feet.x - center.x, this.player.feet.y + 0.9 - center.y, this.player.feet.z - center.z);
    if (pd <= radius) {
      const to = { x: this.player.feet.x, y: this.player.feet.y + 0.9, z: this.player.feet.z };
      if (this.physics.hasLineOfSight(from, to)) {
        this.applyPlayerDamage(damage * (0.2 + 0.8 * (1 - pd / radius)) * playerFactor);
      }
    }
    if (this.state !== 'playing') return;

    // M2: an explosion near a soldier adds a suppression burst.
    const blastRadius = radius * 1.25;
    const burstBase = SUPPRESSION_CONFIG.burst.explosionBase;
    if (pd <= blastRadius) this.suppression.burst('player', burstBase * (1 - pd / blastRadius));
    for (const e of this.enemies.getEnemyView()) {
      if (!e.alive) continue;
      const d = Math.hypot(e.feet.x - center.x, e.feet.z - center.z);
      if (d <= blastRadius) this.suppression.burst(e.id, burstBase * (1 - d / blastRadius));
    }
    for (const m of this.squad.getStates()) {
      if (!m.alive) continue;
      const d = Math.hypot(m.position.x - center.x, m.position.z - center.z);
      if (d <= blastRadius) this.suppression.burst(m.id, burstBase * (1 - d / blastRadius));
    }

    this.enemies.applyAreaDamage(center, radius, damage, true);
    this.squad.applyAreaDamage(center, radius, damage * squadFactor);

    const wrecked = this.vehicles.applyAreaDamage(
      center,
      opts.vehicleRadius ?? radius,
      opts.vehicleDamage ?? damage,
      opts.enemyVehiclesOnly ?? false,
    );
    for (const w of wrecked) {
      this.audio.explosion(w.position);
      this.ballistics.spawnExplosion(w.position);
      this.hud.toast(`VEHICLE DESTROYED // ${w.name}`, 'warn');
    }
    const eject = this.vehicles.takeEjection();
    if (eject) {
      this.ejectPlayer(eject);
      this.health.damage(20);
      if (this.health.current <= 0) {
        this.killPlayer();
        return;
      }
    }

    if (opts.propDamage === undefined) return;
    const destroyedProps = this.environment.damagePropsInRadius(center, radius, opts.propDamage);
    for (const prop of destroyedProps) {
      this.ballistics.spawnExplosion(prop.position);
      if (prop.kind === 'barrel') {
        this.hud.toast('BARREL DETONATED', 'warn');
        this.resolveExplosion(prop.position, 4.6, 95);
        if (this.state !== 'playing') return;
      }
    }
  }

  private handleImpact(event: ImpactEvent): void {
    if (this.state !== 'playing') return;

    // M2: a player round passing near a hostile adds suppression.
    if (event.kind === 'near_miss') {
      if (event.targetId) this.suppression.addRound(event.targetId, event.caliber ?? '5.56');
      return;
    }

    if (event.kind === 'explosion') {
      this.resolveExplosion(event.position, event.explosionRadius ?? 5, event.explosionDamage ?? 100);
      return;
    }

    if (event.kind === 'character' && event.targetId) {
      if (event.targetId.startsWith('veh:')) {
        const id = event.targetId.slice(4);
        const result = this.vehicles.applyDamage(id, event.damage * 0.32);
        if (result.applied) {
          this.audio.hitMarker(false);
          this.hud.hitMarker(false);
        }
        if (result.destroyed) this.handleVehicleDestroyed(result);
        return;
      }
      const result = this.enemies.takeDamage(event.targetId, event.damage, this.player.feet, true);
      if (result !== 'ignored') {
        const killed = result === 'killed';
        this.audio.hitMarker(Boolean(event.headshot));
        if (killed) this.audio.killConfirm();
        this.hud.hitMarker(Boolean(event.headshot), killed);
        if (killed) this.hud.killFeed?.(event.headshot ? 'HEADSHOT' : 'HOSTILE DOWN', Boolean(event.headshot));
      }
      return;
    }

    if (event.exploded && event.propId) {
      const prop = this.environment.getProp(event.propId);
      const center = prop ? prop.position : event.position;
      this.hud.toast('BARREL DETONATED', 'warn');
      this.resolveExplosion(center, event.explosionRadius ?? 4.6, event.explosionDamage ?? 95);
    }
  }

  // -------------------------------------------------------------------------
  // AI events → audio, visuals, health, toasts
  // -------------------------------------------------------------------------

  private processEnemyEvents(events: EnemyEvent[]): void {
    for (const event of events) {
      switch (event.type) {
        case 'shot': {
          this.audio.worldShot(event.from, 'rifle');
          this.ballistics.spawnTracer(event.from, event.to, 0xff8a5c, 0.08);
          // M2: near misses suppress the player and nearby squad soldiers.
          if (!event.hit) {
            const radius = SUPPRESSION_CONFIG.nearMissRadiusM;
            const chest = { x: this.player.feet.x, y: this.player.feet.y + 1.0, z: this.player.feet.z };
            if (this.segmentNearPoint(chest, event.from, event.to, radius)) this.suppression.addRound('player', '5.56');
            for (const m of this.squad.getStates()) {
              if (!m.alive) continue;
              const pos = { x: m.position.x, y: m.position.y + 1.0, z: m.position.z };
              if (this.segmentNearPoint(pos, event.from, event.to, radius)) this.suppression.addRound(m.id, '5.56');
            }
          } else if (event.targetId === 'player') {
            this.suppression.burst('player', SUPPRESSION_CONFIG.burst.buddyHit);
          } else if (event.targetId) {
            this.suppression.burst(event.targetId, SUPPRESSION_CONFIG.burst.buddyHit);
          }
          break;
        }
        case 'damage': {
          if (event.team === Team.Player) {
            this.applyPlayerDamage(event.amount);
          } else {
            this.suppression.burst(event.targetId, SUPPRESSION_CONFIG.burst.buddyHit);
            this.squad.takeDamage(event.targetId, event.amount);
          }
          break;
        }
        case 'radio': {
          this.audio.radioBeep(true);
          if (this.radioToastCooldown <= 0) {
            this.radioToastCooldown = 5;
            this.hud.toast('HOSTILE RADIO // CONTACT REPORTED', 'warn');
          }
          break;
        }
        case 'killed': {
          if (event.byPlayer) this.kills++;
          break;
        }
      }
    }
  }

  private processSquadEvents(events: SquadEvent[]): void {
    for (const event of events) {
      switch (event.type) {
        case 'shot': {
          this.audio.worldShot(event.from, 'rifle');
          this.ballistics.spawnTracer(event.from, event.to, 0xffe2a0, 0.08);
          // M2: squad fire suppresses the target it is aimed at (or hostiles near the round).
          this.suppressFromSquadShot(event.targetId, event.to);
          break;
        }
        case 'damage': {
          this.suppression.burst(event.targetId, 0.15);
          const result = this.enemies.takeDamage(event.targetId, event.amount, this.player.feet, false);
          if (result !== 'ignored') {
            this.audio.hitMarker(event.headshot);
            this.hud.hitMarker(event.headshot);
          }
          break;
        }
        case 'callout': {
          this.audio.radioBeep(false);
          const dist = Math.round(Math.hypot(event.position.x - this.player.feet.x, event.position.z - this.player.feet.z));
          this.hud.toast(`${event.name} // CONTACT ${bearingWord(this.player.feet, event.position)} ${dist} M`, 'warn');
          break;
        }
        case 'down': {
          this.audio.spatialCue(event.position, 'danger');
          this.hud.toast(`${event.name} IS DOWN`, 'warn');
          break;
        }
      }
    }
  }

  /** True when the line segment from→to passes within `radius` of a point. */
  private segmentNearPoint(point: Vector3Like, from: Vector3Like, to: Vector3Like, radius: number): boolean {
    return pointSegmentDistance(point.x, point.y, point.z, from.x, from.y, from.z, to.x, to.y, to.z) <= radius;
  }

  /** M2: squad rounds add suppression to the aimed target, or to hostiles near the impact point. */
  private suppressFromSquadShot(targetId: string, near: Vector3Like): void {
    if (targetId) {
      this.suppression.addRound(targetId, '5.56');
      return;
    }
    for (const e of this.enemies.getEnemyView()) {
      if (!e.alive) continue;
      if (Math.hypot(e.feet.x - near.x, e.feet.z - near.z) <= 3.5) this.suppression.addRound(e.id, '5.56');
    }
  }

  // -------------------------------------------------------------------------
  // Tactical map, command menu, squad orders, inventory
  // -------------------------------------------------------------------------

  private openMap(zoom: number): void {
    if (this.commandMenu.isOpen) this.commandMenu.hide();
    if (this.inventoryOpen) {
      this.inventoryOpen = false;
      this.inventory.hide();
    }
    this.mapOpen = true;
    this.mapZoom = clamp(zoom, 1, 3);
    this.mapCursor = { x: this.player.feet.x, z: this.player.feet.z };
    this.tacticalMap.show();
    this.audio.uiClick();
  }

  private closeMap(): void {
    this.mapOpen = false;
    this.tacticalMap.hide();
    this.audio.uiClick();
  }

  private updateMapInput(frame: InputFrame): void {
    if (frame.zoomInPressed) this.mapZoom = clamp(this.mapZoom + 0.3, 1, 3);
    if (frame.zoomOutPressed) this.mapZoom = clamp(this.mapZoom - 0.3, 1, 3);
    if (frame.wheelDelta !== 0) this.mapZoom = clamp(this.mapZoom - frame.wheelDelta * 0.0014, 1, 3);

    const mpp = (MAP_BOUNDS.maxX - MAP_BOUNDS.minX) / MAP_CANVAS.width;
    const scale = (mpp / this.mapZoom) * 1.2;
    this.mapCursor.x = clamp(this.mapCursor.x + frame.lookX * scale, MAP_BOUNDS.minX + 1, MAP_BOUNDS.maxX - 1);
    this.mapCursor.z = clamp(this.mapCursor.z + frame.lookY * scale, MAP_BOUNDS.minZ + 1, MAP_BOUNDS.maxZ - 1);

    if (frame.firePressed) this.setWaypointAt(this.mapCursor.x, this.mapCursor.z);
  }

  private setWaypointAt(x: number, z: number): void {
    const wp = { x, y: this.environment.heightAt(x, z), z };
    this.waypoint = wp;
    this.environment.setWaypoint(wp);
    this.audio.uiClick();
    this.hud.toast(`WAYPOINT SET // GRID ${gridReference(wp)}`, 'info');
  }

  private buildMapState(): MapState {
    const insertion = this.environment.locations.insertion;
    const extraction = this.environment.locations.extraction;
    const snapshot = this.missionSnapshot;
    const target = snapshot?.activeObjective?.target ?? null;

    const places: MapPlace[] = [
      { name: 'STATION K-7', x: 0, z: -43, tone: 'station' },
      { name: 'EXFIL', x: extraction.x, z: extraction.z, tone: 'exfil' },
      { name: 'INSERTION', x: insertion.x, z: insertion.z, tone: 'insert' },
    ];

    const nodes: MapNode[] = [];
    for (const node of this.convoys.graph.getNodes()) {
      const intel = this.playerIntelAt(node.pos[0], node.pos[1]);
      const friendly = node.owner === 'halcyon';
      if (!friendly && intel < 20) continue;
      const owner: MapNode['owner'] = friendly ? 'halcyon' : node.owner === 'cinder' ? 'cinder' : 'other';
      const stock =
        friendly || intel >= 60
          ? (['fuel', 'ammo', 'meds'] as const)
              .map((res) => `${res.toUpperCase()} ${Math.round(node.stock[res])}`)
              .join(' · ')
          : '';
      const garrison =
        !friendly && intel >= 40
          ? `GARRISON ${this.streaming.getSectorAt(node.pos[0], node.pos[1])?.state.garrison[node.owner] ?? 0}`
          : '';
      nodes.push({ x: node.pos[0], z: node.pos[1], name: node.name, kind: node.kind, owner, stock, garrison });
    }

    const convoyMarks: MapConvoy[] = [];
    for (const view of this.convoys.getViews()) {
      const friendly = view.owner === 'halcyon';
      const intel = this.playerIntelAt(view.x, view.z);
      if (!friendly && intel < 40) continue;
      convoyMarks.push({
        x: view.x,
        z: view.z,
        yaw: view.yaw,
        label: view.label,
        cargo: view.cargo,
        owner: friendly ? 'halcyon' : view.owner === 'cinder' ? 'cinder' : 'other',
        live: view.live,
      });
    }

    return {
      playerX: this.player.feet.x,
      playerZ: this.player.feet.z,
      playerYaw: this.player.yaw,
      contacts: this.enemies.getContacts().map((c) => ({
        x: c.position.x,
        z: c.position.z,
        age: c.age,
        alerted: c.alerted,
      })),
      squad: this.squad.getStates().map((m) => ({
        name: m.name,
        x: m.position.x,
        z: m.position.z,
        alive: m.alive,
        health: m.health,
      })),
      objective: target ? { x: target.x, z: target.z } : null,
      places,
      elapsed: snapshot?.elapsed ?? 0,
      waypoint: this.waypoint ? { x: this.waypoint.x, z: this.waypoint.z } : null,
      vehicles: this.vehicles.getViews().map((v) => ({
        x: v.x,
        z: v.z,
        yaw: v.yaw,
        kind: v.kind,
        occupied: v.occupied,
        destroyed: v.destroyed,
        enemy: v.enemy,
      })),
      nodes,
      convoys: convoyMarks,
      journal: this.journal.slice(-3).map((entry) => entry.text),
      cursor: { ...this.mapCursor },
      zoom: this.mapZoom,
      airSupport: this.airSupport.getStatus(),
    };
  }

  private buildInventoryState(): InventoryState {
    const items = this.weapons.getInventory();
    const driving = this.vehicles.getActiveState();
    return {
      weapons: items,
      grenades: this.grenades,
      maxGrenades: MAX_GRENADES,
      medkits: this.health.medkitCount,
      maxMedkits: this.health.maxMedkits,
      health: this.health.current,
      maxHealth: this.health.maxHealth,
      vehicle: driving ? driving.name : null,
    };
  }

  private handleSquadOrder(order: SquadOrder, option?: { side?: FlankSide }): void {
    if (this.state !== 'playing') return;

    const contact = this.enemies.getContacts()[0] ?? null;
    this.squad.setKnownContact(contact ? contact.position : null);

    let destination: Vector3Like | null = null;
    if (order === 'move') {
      if (this.waypoint) {
        destination = this.nav.nearestWalkable(this.waypoint, 5) ?? { ...this.waypoint };
      } else {
        const fx = -Math.sin(this.player.yaw);
        const fz = -Math.cos(this.player.yaw);
        const rawX = this.player.feet.x + fx * 11;
        const rawZ = this.player.feet.z + fz * 11;
        const raw = { x: rawX, y: this.environment.heightAt(rawX, rawZ), z: rawZ };
        destination = this.nav.nearestWalkable(raw, 6) ?? raw;
      }
    }

    this.audio.uiClick();
    this.commandMenu.hide();

    // M2: validate the order, then send it over comms (voice, radio delay or buffer).
    const validation = validateOrder(order, this.squadOrderContext(contact !== null));
    if (!validation.ok) {
      this.hud.toast(validation.reason ?? 'ORDER DENIED', 'warn');
      return;
    }

    const request: SquadOrderRequest = {
      order,
      destination,
      target: contact ? { ...contact.position } : null,
      side: option?.side,
    };
    const sent = this.comms.send(request, this.playtimeSec, this.commsContext());
    if (sent.mode === 'instant') {
      this.deliverSquadOrder(request);
    } else if (sent.mode === 'radio') {
      this.hud.toast(`ORDER SENT // RADIO ${sent.delaySec.toFixed(1)} S`, 'info');
    } else {
      this.hud.toast('NO RADIO CONTACT // ORDER QUEUED', 'warn');
    }
  }

  private squadOrderContext(hasContact: boolean): OrderValidationContext {
    const alive = this.squad.getStates().filter((m) => m.alive);
    let maxSuppression = 0;
    for (const m of alive) maxSuppression = Math.max(maxSuppression, this.suppression.get(m.id));
    return {
      aliveCount: alive.length,
      ammoFrac: this.squad.getAmmoFrac(),
      maxSuppression,
      hasContact,
      hasCasualty: this.squad.hasCasualty(),
    };
  }

  /** Comms geometry: player, squad centroid and the base radio relay. */
  private commsContext(): CommsContext {
    const base = this.environment.locations.insertion;
    return {
      playerPos: this.player.feet,
      hubPos: this.squad.getCentroid(),
      relayPos: { x: base.x, y: base.y, z: base.z },
      relayActive: true,
    };
  }

  private deliverSquadOrder(request: SquadOrderRequest): void {
    if (this.state !== 'playing') return;
    this.squad.issueOrder(request.order, request.destination ?? null, {
      target: request.target ?? null,
      side: request.side,
    });
    if (request.order === 'move' && request.destination) {
      const label = this.waypoint ? 'BRAVO // MOVING TO WAYPOINT' : ORDER_TOASTS.move;
      this.hud.toast(`${label} // GRID ${gridReference(request.destination)}`, 'info');
    } else {
      this.hud.toast(ORDER_TOASTS[request.order], 'info');
    }
  }

  /** Contact transitions and radio order delivery (M2 comms). */
  /** M2 per-frame combat rules for the player: bleeding, treatment, suppression, load. */
  private tickCombatConditions(dt: number): void {
    if (this.state !== 'playing') return;
    this.suppression.update(dt);

    // Bleeding drains health until the wound is treated.
    const tick = this.wounds.update(dt);
    if (tick.bleed > 0) {
      const died = this.health.damage(tick.bleed);
      if (died || this.health.current <= 0) {
        this.killPlayer();
        return;
      }
    }
    if (tick.completed) this.finishTreatment(tick.completed);
    if (this.state !== 'playing') return;

    // Carried load: weapons, ammunition, grenades and medkits.
    const inventory = this.weapons.getInventory();
    const load = loadSummary({
      weapons: inventory.map((w) => ({ id: w.id, caliber: w.caliber, ammoInMag: w.ammoInMag, reserve: w.reserve })),
      grenades: this.grenades,
      medkits: this.health.medkitCount,
    });
    this.playerLoadKg = load.kg;
    this.playerLoadBand = load.band;

    const woundFx = this.wounds.effects;
    const supFx = this.suppression.effects('player');
    const stamina = this.player.stamina;
    const aim = woundFx.aim * supFx.aim * load.aim * staminaAimMod(stamina);
    this.playerAimMod = Math.max(0.15, aim);
    this.playerReloadMod = woundFx.reloadTime * supFx.reload * staminaReloadMult(stamina);
    this.player.moveSpeedMod = woundFx.move * supFx.move * load.move;
    this.player.sprintAllowed = !woundFx.noSprint && !woundFx.immobile;
    this.player.staminaDrainMod = load.staminaDrain / Math.max(0.3, woundFx.stamina);
  }

  private tickComms(): void {
    const events = this.comms.update(this.playtimeSec, this.commsContext());
    for (const event of events) {
      if (event.type === 'contact_lost') {
        this.audio.radioBeep(true);
        this.hud.toast('SQUAD RADIO // CONTACT LOST', 'warn');
      } else if (event.type === 'contact_restored') {
        this.audio.radioBeep(false);
        const flushed = event.flushed > 0 ? ` // ${event.flushed} ORDER(S) RECEIVED` : '';
        this.hud.toast(`SQUAD RADIO // CONTACT RESTORED${flushed}`, 'info');
      } else if (event.type === 'order_ready') {
        this.audio.radioBeep(false);
        this.deliverSquadOrder(event.order.request);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Mission → marker, audio, HUD
  // -------------------------------------------------------------------------

  private handleSnapshot(snapshot: MissionSnapshot): void {
    const key = `${snapshot.missionId}|${snapshot.revision}|${snapshot.status}|${snapshot.activeIndex}`;
    if (key === this.lastObjectiveKey) return;

    const hadObjective = this.lastObjectiveKey !== '';
    this.lastObjectiveKey = key;

    if (snapshot.status === 'complete') {
      this.completeMission(snapshot);
      return;
    }
    if (snapshot.status === 'failed') {
      this.failMission(snapshot);
      return;
    }

    const active = snapshot.activeObjective;
    if (!active) return;

    this.environment.setObjectiveMarker(active.target);
    if (hadObjective) this.audio.objectiveCue();
    this.hud.toast(`OBJECTIVE // ${active.title.toUpperCase()}`, 'info');
  }

  private updateHud(snapshot: MissionSnapshot): void {
    this.missionSnapshot = snapshot;
    const active = snapshot.activeObjective;
    if (!active) return;

    const target = active.target;
    const distance = target
      ? Math.hypot(target.x - this.player.feet.x, target.z - this.player.feet.z)
      : null;

    const alerted = this.enemies.alertedCount;
    const suspicious = this.enemies.suspiciousCount;
    let threat: ThreatLevel = 'clear';
    let threatDetail = 'NO CONTACTS';
    if (alerted > 0) {
      threat = 'combat';
      threatDetail = `${alerted} ALERTED${suspicious > 0 ? ` · ${suspicious} SEARCHING` : ''}`;
    } else if (suspicious > 0) {
      threat = 'suspicious';
      threatDetail = `${suspicious} SEARCHING`;
    }

    const driving = this.vehicles.isDriving;
    const weapon = this.weapons;
    const vehicleWeapon = this.vehicles.getActiveWeaponState();

    let weaponSnapshot: HudWeaponSnapshot;
    if (driving && vehicleWeapon) {
      weaponSnapshot = {
        name: `${vehicleWeapon.name} // TURRET`,
        role: 'VEHICLE WEAPON',
        caliber: '',
        slotIndex: 0,
        slotCount: 0,
        magazineSize: 0,
        ammoInMag: vehicleWeapon.ammo,
        reserve: -1,
        fireMode: vehicleWeapon.fireMode,
        reloading: false,
        reloadProgress: 0,
        ads: false,
        spread: 0.5,
        scopeT: 0,
        slotLabels: [],
      };
    } else {
      weaponSnapshot = {
        name: weapon.equipped.name,
        role: weapon.equipped.role ?? '',
        caliber: weapon.equipped.caliber,
        slotIndex: weapon.equippedSlot,
        slotCount: weapon.slotCount,
        magazineSize: weapon.equipped.magazineSize,
        ammoInMag: weapon.ammoInMag,
        reserve: weapon.reserve,
        fireMode: weapon.fireMode,
        reloading: weapon.isReloading,
        reloadProgress: weapon.reloadProgress,
        ads: weapon.adsActive,
        spread: weapon.spread,
        scopeT: weapon.scopeT,
        slotLabels: [...WEAPON_SLOT_LABELS],
      };
    }

    const nearVehicle = driving ? null : this.vehicles.findNearest(this.player.feet);
    const scopedSniper = !driving && weapon.equipped.skin === 'sniper' && weapon.adsT > 0.55;
    const reticleVisible = driving ? vehicleWeapon !== null : !scopedSniper;

    this.hud.update({
      objectiveTitle: active.title,
      objectiveDetail: active.detail,
      objectiveIndex: snapshot.activeIndex,
      objectiveTotal: snapshot.objectives.length,
      objectiveDistance: distance,
      heading: (-this.player.yaw * 180) / Math.PI,
      stance: this.player.stance,
      stamina: this.player.stamina,
      sprinting: this.player.sprinting,
      elapsed: snapshot.elapsed,
      health: this.health.current,
      maxHealth: this.health.maxHealth,
      medkits: this.health.medkitCount,
      squadAlive: this.squad.aliveCount,
      squadTotal: this.squad.totalCount,
      threat,
      threatDetail,
      weapon: weaponSnapshot,
      grenades: this.grenades,
      maxGrenades: MAX_GRENADES,
      vehicle: this.vehicles.getActiveHud(),
      vehiclePrompt: nearVehicle ? nearVehicle.name : null,
      reticleVisible,
      scoped: scopedSniper && weapon.scopeT > 0.55,
      scopeT: driving ? 0 : weapon.scopeT,
      bleedRate: this.wounds.bleedPerMin,
      bleedLabel: this.woundLabel(),
      treatment: this.wounds.treatmentProgress,
      suppression: this.suppression.get('player'),
      comms: this.comms.currentState,
      loadKg: this.playerLoadKg,
      loadBand: this.playerLoadBand,
    });

    const interactable = this.currentInteractable;
    if (this.fobPrompt && !driving) {
      const prompt = this.fobPrompt;
      this.hud.setPrompt({
        label: prompt.label,
        hint: prompt.hint,
        progress: prompt.action === 'blocked' || prompt.action === 'survey' ? 0 : prompt.progress,
      });
    } else if (interactable && !driving) {
      this.hud.setPrompt({
        label: interactable.label,
        hint: this.interactConsumed ? 'Complete' : interactable.hint,
        progress: this.interactConsumed ? 1 : this.interactProgress,
      });
    } else {
      this.hud.setPrompt(null);
    }
  }

  // -------------------------------------------------------------------------
  // Frame loop
  // -------------------------------------------------------------------------

  private readonly frame = (now: number): void => {
    requestAnimationFrame(this.frame);

    const frameStart = performance.now();
    const interval = this.perfLastRaf > 0 ? now - this.perfLastRaf : 0;
    this.perfLastRaf = now;
    const dt = clamp((now - this.lastTime) / 1000, 0.0001, 0.05);
    this.lastTime = now;
    this.visualTime += dt;
    this.renderer.update(dt);

    switch (this.state) {
      case 'menu': {
        this.renderer.applyPreviewCamera(this.visualTime, this.environment.previewTarget);
        this.renderer.focusSun(this.environment.previewTarget);
        this.environment.update(0, this.visualTime);
        break;
      }

      case 'playing': {
        this.playFrame(dt);
        break;
      }

      case 'paused':
      case 'won':
      case 'lost':
        // Scene stays frozen behind the overlay.
        break;
    }

    const renderStart = performance.now();
    this.renderer.render();
    if (this.state === 'playing') {
      const p = this.perfState;
      const frameMs = performance.now() - frameStart;
      p.frames++;
      p.frameMsTotal += frameMs;
      if (frameMs > p.maxFrameMs) p.maxFrameMs = frameMs;
      if (frameMs > 33) p.over33Ms++;
      p.renderMsTotal += performance.now() - renderStart;
      if (interval > 0) {
        p.frameIntervalMsTotal += interval;
        if (interval > p.maxIntervalMs) p.maxIntervalMs = interval;
      }
    }

    this.perfFrames++;
    this.perfTime += dt;
    if (this.perfTime >= 0.5) {
      const info = this.renderer.renderer.info.render;
      this.hud.setPerf(this.perfFrames / this.perfTime, info.triangles, info.calls);
      this.perfFrames = 0;
      this.perfTime = 0;
    }
  };

  /** `window.__IRONVEIL__.perf`: frame and tick timers (docs/01 §7). */
  get perf(): Record<string, unknown> {
    const p = this.perfState;
    const frames = Math.max(1, p.frames);
    const rounded = (value: number): number => Math.round(value * 100) / 100;
    const overBudget = p.over33Ms;
    return {
      frames: p.frames,
      avgFrameMs: rounded(p.frameMsTotal / frames),
      maxFrameMs: rounded(p.maxFrameMs),
      avgIntervalMs: rounded(p.frameIntervalMsTotal / frames),
      maxIntervalMs: rounded(p.maxIntervalMs),
      avgSimMs: rounded(p.simMsTotal / frames),
      avgRenderMs: rounded(p.renderMsTotal / frames),
      avgStreamingMs: rounded(p.streamingMsTotal / frames),
      avgSupplyMs: rounded(p.supplyMsTotal / frames),
      avgCampaignMs: rounded(p.campaignMsTotal / frames),
      avgAiMs: rounded(p.aiMsTotal / frames),
      framesOver33Ms: overBudget,
      budgetMs: 33,
      framesWithinBudgetPct: p.frames > 0 ? rounded(((p.frames - overBudget) / p.frames) * 100) : 100,
    };
  }

  /** Resets the frame/tick perf counters (debug command and run start). */
  perfReset(): void {
    this.perfState = {
      frames: 0,
      frameMsTotal: 0,
      maxFrameMs: 0,
      frameIntervalMsTotal: 0,
      maxIntervalMs: 0,
      over33Ms: 0,
      simMsTotal: 0,
      renderMsTotal: 0,
      streamingMsTotal: 0,
      supplyMsTotal: 0,
      campaignMsTotal: 0,
      aiMsTotal: 0,
    };
    this.perfLastRaf = 0;
  }

  /**
   * `window.__IRONVEIL__.simulateBattle` (M5): runs the same forces at Live and
   * Abstract, logs casualties and returns the comparison (docs/03 §8).
   */
  simulateBattle(
    attacker: BattleForce = { troops: 12, quality: 1, ammoFrac: 1, medFrac: 1, morale: 1, terrain: 1 },
    defender: BattleForce = { troops: 6, quality: 1, ammoFrac: 0.8, medFrac: 0.8, morale: 0.8, terrain: 0.9 },
    options: { k?: number; liveSeeds?: number; liveOptions?: LiveBattleOptions; tolerancePct?: number } = {},
  ): CalibrationResult {
    const director = this.world.campaign.director;
    const result = runCalibration({
      attacker,
      defender,
      k: options.k ?? director.battleK ?? 1,
      stepHours: director.battleStepHours ?? 0.005,
      maxHours: director.battleMaxHours ?? 0.5,
      liveSeeds: options.liveSeeds ?? 12,
      liveOptions: options.liveOptions,
      tolerancePct: options.tolerancePct ?? 15,
    });
    console.log(
      `[calibration] k=${result.k} | Live losses ${result.live.attackerLoss.toFixed(1)}/${result.live.defenderLoss.toFixed(1)} (${result.live.totalLoss.toFixed(1)} total, ${(result.live.hours * 3600).toFixed(1)} s)` +
        ` | Abstract losses ${result.abstract.attackerLoss.toFixed(1)}/${result.abstract.defenderLoss.toFixed(1)} (${result.abstract.totalLoss.toFixed(1)} total, ${(result.abstract.hours * 3600).toFixed(1)} s)` +
        ` | casualty diff ${result.casualtyDiffPct.toFixed(1)}% (tolerance ${result.tolerancePct}%) | ${result.withinTolerance ? 'PASS' : 'FAIL'}`,
    );
    return result;
  }

  private playFrame(dt: number): void {
    const inputFrame = this.input.consumeFrame();
    this.radioToastCooldown = Math.max(0, this.radioToastCooldown - dt);
    this.grenadeCooldown = Math.max(0, this.grenadeCooldown - dt);

    // --- overlay toggles -----------------------------------------------------
    if (inputFrame.mapPressed || inputFrame.mapFullPressed) {
      if (this.mapOpen) this.closeMap();
      else this.openMap(inputFrame.mapFullPressed ? 1 : 1.6);
    }

    // Tactical map pauses the simulation; the pointer stays captured so the mouse
    // moves the map cursor and LMB places a waypoint.
    if (this.mapOpen) {
      this.updateMapInput(inputFrame);
      if (inputFrame.airSupportPressed) this.requestAirSupport(this.mapCursor.x, this.mapCursor.z);
      this.tacticalMap.draw(this.buildMapState());
      return;
    }

    if (inputFrame.inventoryPressed) {
      if (this.inventoryOpen) {
        this.inventoryOpen = false;
        this.inventory.hide();
      } else {
        this.inventoryOpen = true;
        this.inventory.show();
        if (this.commandMenu.isOpen) this.commandMenu.hide();
      }
      this.audio.uiClick();
    }
    if (this.inventoryOpen) {
      if (inputFrame.switchWeaponPressed !== null && !this.vehicles.isDriving) {
        if (this.weapons.equipSlot(inputFrame.switchWeaponPressed)) this.audio.uiClick();
      }
      this.inventory.update(this.buildInventoryState());
      return;
    }

    // Outside the map, T re-tasks the last waypoint if one exists. It is handled
    // after the inventory pause check so a paused inventory cannot task sorties.
    if (inputFrame.airSupportPressed) {
      if (this.waypoint) this.requestAirSupport(this.waypoint.x, this.waypoint.z);
      else this.hud.toast('AIR SUPPORT // OPEN MAP [TAB], MOVE CURSOR TO TARGET, PRESS T', 'info');
    }

    // Contract board (J): pauses the frame like the inventory screen.
    if (inputFrame.contractsPressed) {
      if (this.contractsOpen) {
        this.contractsOpen = false;
        this.contractPanel.hide();
      } else {
        this.contractsOpen = true;
        this.contractPanel.show();
        if (this.commandMenu.isOpen) this.commandMenu.hide();
      }
      this.audio.uiClick();
    }
    if (this.contractsOpen) {
      if (inputFrame.switchWeaponPressed !== null) this.contractPanel.pick(inputFrame.switchWeaponPressed);
      this.contractPanel.update(this.buildContractPanelState());
      return;
    }

    // Field journal (L): pauses the frame like the contract board.
    if (inputFrame.journalPressed) {
      if (this.journalOpen) {
        this.journalOpen = false;
        this.journalPanel.hide();
      } else {
        this.journalOpen = true;
        this.journalPanel.update(this.buildJournalPanelState());
        this.journalPanel.show();
        if (this.commandMenu.isOpen) this.commandMenu.hide();
      }
      this.audio.uiClick();
    }
    if (this.journalOpen) {
      this.journalPanel.update(this.buildJournalPanelState());
      return;
    }

    const frameSimStart = performance.now();

    // --- world clock and weather --------------------------------------------
    this.timeOfDay = (this.timeOfDay + (dt * 24) / DAY_SECONDS) % 24;
    this.campaignTime += (dt * 24) / DAY_SECONDS;
    this.weatherTimer -= dt;
    if (this.weatherTimer <= 0) {
      this.weatherTimer = 70 + Math.random() * 70;
      const pick = WEATHER_LABELS[Math.floor(Math.random() * WEATHER_LABELS.length)];
      this.weatherTarget = pick.value;
      this.hud.toast(`WEATHER // ${pick.label}`, 'info');
    }
    this.weatherCloud += (this.weatherTarget - this.weatherCloud) * Math.min(1, dt * 0.35);
    this.renderer.setTimeOfDay(this.timeOfDay, this.weatherCloud);

    // --- on-foot / vehicle mode switches -------------------------------------
    if (!this.vehicles.isDriving) {
      if (inputFrame.vehiclePressed) {
        this.tryEnterVehicle();
        if (this.vehicles.isDriving) inputFrame.vehiclePressed = false;
      }
    } else if (inputFrame.vehiclePressed) {
      const exit = this.vehicles.exit();
      if (exit) {
        this.placeOnFoot(exit);
        inputFrame.vehiclePressed = false;
      } else {
        this.hud.toast('LAND BEFORE EXITING', 'warn');
      }
    }

    const driving = this.vehicles.isDriving;

    // --- command menu / vehicle seat (Q) -------------------------------------
    if (!driving) {
      if (inputFrame.commandPressed) {
        if (this.commandMenu.isOpen) {
          this.commandMenu.hide();
        } else {
          this.commandMenu.show();
          this.audio.uiClick();
        }
      }
      if (this.commandMenu.isOpen && inputFrame.switchWeaponPressed !== null) {
        this.commandMenu.pick(inputFrame.switchWeaponPressed);
        inputFrame.switchWeaponPressed = null;
      }
      if (this.commandMenu.isOpen) {
        // Orders are chosen from the menu, so the trigger and sights stay idle.
        inputFrame.fireHeld = false;
        inputFrame.firePressed = false;
        inputFrame.aimHeld = false;
      }
    }

    // M2: wounds, bleeding, treatment, suppression decay, load and player modifiers.
    this.tickCombatConditions(dt);
    if (this.state !== 'playing') return;

    // Shared player target for AI (vehicles read it during their update).
    const playerTarget: CombatTarget = {
      id: 'player',
      team: Team.Player,
      feet: { ...this.player.feet },
      eye: { ...this.player.eyePosition },
      stance: this.player.stance,
      speed: this.player.horizontalSpeed,
      sprinting: this.player.sprinting,
    };
    const vehicleTargets: CombatTarget[] = [playerTarget, ...this.squad.getCombatTargets()];

    if (driving) {
      this.vehicleFrame(dt, inputFrame, vehicleTargets);
    } else {
      this.footFrame(dt, inputFrame, vehicleTargets);
    }

    if (this.state !== 'playing') return;

    // --- sector streaming, playtime and autosave ------------------------------
    const previousSector = this.streaming.activeSectorId;
    const streamingStart = performance.now();
    this.streaming.update(this.player.feet.x, this.player.feet.z);
    this.perfState.streamingMsTotal += performance.now() - streamingStart;
    const activeSector = this.streaming.activeSectorId;
    if (previousSector !== null && activeSector && activeSector !== previousSector) {
      const runtime = this.streaming.getRuntime(activeSector);
      if (runtime) this.hud.toast(`SECTOR // ${runtime.def.name.toUpperCase()}`, 'info');
      this.autosaveTimer = this.world.campaign.autosaveSec;
    }
    const supplyStart = performance.now();
    this.updateConvoys();
    this.perfState.supplyMsTotal += performance.now() - supplyStart;
    this.tickIntel(dt, inputFrame.aimHeld || this.weapons.adsActive);
    const campaignStart = performance.now();
    this.tickCampaign();
    this.perfState.campaignMsTotal += performance.now() - campaignStart;
    this.tickFob(dt, inputFrame.interactHeld && !this.vehicles.isDriving);
    this.playtimeSec += dt;
    this.tickComms();
    this.autosaveTimer += dt;
    if (this.autosaveTimer >= this.world.campaign.autosaveSec) {
      this.autosaveTimer = 0;
      this.saveGame(false);
    }

    // --- hostile vehicles: gunfire, crew alerts and dismounts ----------------
    this.processVehicleEvents();
    if (this.state !== 'playing') return;

    // --- shared player target for AI -----------------------------------------
    const targets: CombatTarget[] = [
      {
        ...playerTarget,
        feet: { ...this.player.feet },
        eye: { ...this.player.eyePosition },
        stance: this.player.stance,
        speed: this.player.horizontalSpeed,
        sprinting: this.player.sprinting,
      },
      ...this.squad.getCombatTargets(),
    ];
    const hostileTargets = this.enemies.getCombatTargets();
    const contacts = this.enemies.getContacts();
    this.squad.setKnownContact(contacts.length > 0 ? contacts[0].position : null);

    const suppressionQuery = (id: string) => this.suppression.effects(id);
    const aiStart = performance.now();
    this.enemies.update(dt, this.visualTime, targets, suppressionQuery);
    this.squad.update(
      dt,
      this.visualTime,
      { feet: this.player.feet, yaw: this.player.yaw, forward: this.player.forward },
      hostileTargets,
      suppressionQuery,
    );
    this.perfState.aiMsTotal += performance.now() - aiStart;
    this.processEnemyEvents(this.enemies.drainEvents());
    this.processSquadEvents(this.squad.drainEvents());
    if (this.state !== 'playing') return;

    // --- close air support ---------------------------------------------------
    this.processAirSupportEvents(this.airSupport.update(dt));
    if (this.state !== 'playing') return;

    // --- projectiles and impacts ---------------------------------------------
    this.ballistics.step(dt, (event) => this.handleImpact(event));
    if (this.state !== 'playing') return;

    // --- audio, interaction, mission -----------------------------------------
    this.audio.updateListener(this.player.eyePosition, this.player.forward);
    this.vehicleAudioTimer -= dt;
    if (this.vehicleAudioTimer <= 0) {
      this.vehicleAudioTimer = 0.14;
      const audioState = this.vehicles.getAudioState();
      this.audio.setVehicleAudio(audioState.kind, audioState.intensity);
    }
    this.updateInteraction(dt, inputFrame);

    const snapshot = this.mission.update(this.player.feet, dt, this.kills);
    this.handleSnapshot(snapshot);

    if (this.state === 'playing') {
      this.environment.update(dt, this.visualTime);
      this.renderer.focusSun(this.player.feet);
      this.updateHud(snapshot);
      if (this.commandMenu.isOpen) this.commandMenu.setStates(this.squad.getStates());
    }
    this.perfState.simMsTotal += performance.now() - frameSimStart;
  }

  // -------------------------------------------------------------------------
  // Supply graph and convoys (M1)
  // -------------------------------------------------------------------------

  private updateConvoys(): void {
    const events = this.convoys.update(this.campaignTime, this.player.feet);
    for (const event of events) this.handleConvoyEvent(event);
  }

  private handleConvoyEvent(event: ConvoyEvent): void {
    if (event.type === 'dispatched') {
      this.audio.radioBeep(true);
      this.hud.toast(`CONVOY // ${event.label.toUpperCase()} DEPARTED ${event.originName.toUpperCase()}`, 'info');
      if (event.owner !== 'halcyon') {
        this.hud.radio('TASK FORCE NET', `${event.label} left ${event.originName} for ${event.destinationName}.`, 'warn');
      }
      return;
    }
    if (event.type === 'arrived') {
      this.hud.toast(`CONVOY // ${event.label.toUpperCase()} ARRIVED ${event.destinationName.toUpperCase()}`, 'success');
      if (event.owner === 'halcyon') {
        this.hud.radio('SUPPLY NET', `${event.label} arrived at ${event.destinationName}.`, 'success');
      }
      this.handleBoardEvents(this.contracts.notifyConvoyArrived(event, this.boardContext()));
      return;
    }
    const denied = event.denied ?? event.manifest;
    const total = RESOURCE_KINDS.reduce((sum, res) => sum + (denied[res] ?? 0), 0);
    const deniedText = RESOURCE_KINDS.filter((res) => (denied[res] ?? 0) > 0.5)
      .map((res) => `${Math.round(denied[res] ?? 0)} ${res.toUpperCase()}`)
      .join(' · ');
    const origin = this.convoys.graph.getNode(event.origin);
    const originStock =
      origin && RESOURCE_KINDS.some((res) => (denied[res] ?? 0) > 0.5)
        ? ` ${origin.name} stock: ${RESOURCE_KINDS.filter((res) => (denied[res] ?? 0) > 0.5)
            .map((res) => `${res.toUpperCase()} ${Math.round(origin.stock[res])}`)
            .join(' · ')}.`
        : '';
    this.hud.toast(`CONVOY DESTROYED // ${event.label.toUpperCase()} · DELIVERY DENIED`, 'warn');
    this.hud.radio('TASK FORCE NET', `${event.label} destroyed. ${deniedText || `${Math.round(total)} supply`} denied to ${event.destinationName}.`, 'success');
    this.hud.consequence(
      `CONSEQUENCE // ${event.label.toUpperCase()} DESTROYED · ${deniedText || `${Math.round(total)} SUPPLY`} DENIED`, 'success',
    );
    this.addJournal({
      day: Math.floor(this.campaignTime / 24),
      t: Math.round(this.campaignTime * 100) / 100,
      type: 'convoy_ambushed',
      text: `${event.label} destroyed. Denied ${deniedText || `${Math.round(total)} supply`} to ${event.destinationName}.${originStock}`,
      faction: event.owner,
      magnitude: Math.round(total),
      sector: origin?.sector,
    });
    this.handleDirectorEvents(this.director.onConvoyDestroyed(event, this.directorContext()));
    this.handleBoardEvents(this.contracts.notifyConvoyDestroyed(event, this.boardContext()));
    if (event.owner === 'halcyon' && event.destination === this.fobs.nodeId && this.fobs.isSurveyed) {
      this.handleFobRaid();
    }
  }

  // -------------------------------------------------------------------------
  // FOB (M4)
  // -------------------------------------------------------------------------

  private isFobRaidOrder(target: OrderTarget): boolean {
    if (!this.fobs.isSurveyed) return false;
    if (target.kind === 'node') return target.id === this.fobs.nodeId;
    if (target.kind === 'convoy') return this.convoys.graph.getConvoy(target.id)?.destination === this.fobs.nodeId;
    return false;
  }

  private tickFob(dt: number, holding: boolean): void {
    if (this.state !== 'playing') return;
    const result = this.fobs.update(dt, this.campaignTime, {
      player: { x: this.player.feet.x, z: this.player.feet.z },
      holding: holding && !this.vehicles.isDriving,
      graph: this.convoys.graph,
    });
    this.fobPrompt = result.prompt;
    for (const event of result.events) this.handleFobEvent(event);
    this.applyFobEffects(dt);
  }

  private handleFobRaid(): void {
    const events = this.fobs.applyRaid();
    for (const event of events) {
      if (event.type === 'fob_lost') {
        this.fobs.removeNode(this.convoys.graph);
        this.fobPrompt = null;
      }
      this.handleFobEvent(event);
    }
  }

  private handleFobEvent(event: FobEvent): void {
    const day = Math.floor(this.campaignTime / 24);
    const t = Math.round(this.campaignTime * 100) / 100;
    const sector = this.fobs.sectorId;
    if (event.type === 'surveyed') {
      this.hud.toast('FOB // SITE SURVEYED · CONVOY SUPPLY ENABLED', 'success');
      this.hud.consequence('FOB ALPHA SURVEYED // SUPPLY CONVOYS ENABLED', 'success');
      this.hud.radio('FOB ALPHA', 'Site surveyed. Supply convoys enabled from Duskwatch Base.', 'success');
      this.audio.radioBeep(false);
      this.addJournal({ day, t, type: 'fob_surveyed', text: 'FOB Alpha surveyed. Supply convoys enabled from Duskwatch Base.', sector, magnitude: 1 });
      return;
    }
    if (event.type === 'module_built') {
      this.hud.toast(`FOB // ${(event.name ?? event.moduleId ?? 'MODULE').toUpperCase()} BUILT`, 'success');
      this.hud.radio('FOB ALPHA', `${event.name ?? event.moduleId ?? 'Module'} is online.`, 'success');
      this.audio.interactComplete();
      this.addJournal({ day, t, type: 'fob_built', text: `FOB Alpha: ${event.name ?? event.moduleId} built.`, sector, magnitude: 1 });
      return;
    }
    if (event.type === 'repaired') {
      this.hud.toast('FOB // REPAIRED · MODULES ONLINE', 'success');
      this.audio.interactComplete();
      this.addJournal({ day, t, type: 'fob_repaired', text: 'FOB Alpha repaired. Modules online.', sector, magnitude: 1 });
      return;
    }
    if (event.type === 'upkeep_shortage') {
      const names = (event.offline ?? []).map((id) => this.fobs.getStatus().modules.find((m) => m.id === id)?.name ?? id);
      this.hud.toast(`FOB // UPKEEP SHORT · OFFLINE: ${names.join(', ').toUpperCase()}`, 'warn');
      this.hud.radio('FOB ALPHA', `Upkeep short. Offline: ${names.join(', ')}.`, 'warn');
      this.hud.consequence(`FOB UPKEEP SHORT // OFFLINE: ${names.join(', ').toUpperCase()}`, 'warn');
      this.addJournal({ day, t, type: 'fob_upkeep', text: `FOB Alpha upkeep short. Modules offline: ${names.join(', ')}.`, sector, magnitude: names.length });
      return;
    }
    if (event.type === 'raid') {
      const before = Math.round((event.healthBefore ?? 0) * 100);
      const after = Math.round((event.healthAfter ?? 0) * 100);
      this.hud.toast(`FOB UNDER ATTACK // HEALTH ${before}% → ${after}%`, 'warn');
      this.hud.radio('FOB ALPHA', `Under attack. Health ${before}% to ${after}%.`, 'warn');
      this.hud.consequence(`FOB UNDER ATTACK // HEALTH ${before}% → ${after}%`, 'warn');
      this.audio.radioBeep(true);
      this.addJournal({ day, t, type: 'fob_raid', text: `FOB Alpha raided. Health ${before}% → ${after}%.`, sector, magnitude: before - after });
      // The FOB still stands: the raid is broken and defend contracts complete.
      this.handleBoardEvents(this.contracts.notifyFobDefended(sector, this.boardContext()));
      return;
    }
    if (event.type === 'fob_lost') {
      this.hud.toast('FOB LOST // RAZED BY CINDER', 'warn');
      this.hud.radio('FOB ALPHA', 'FOB Alpha is lost. Supply node removed.', 'warn');
      this.hud.consequence('CONSEQUENCE // FOB ALPHA DESTROYED · LOYALTY -8', 'warn');
      this.audio.radioBeep(true);
      const state = this.streaming.getStateRefs()[sector];
      const applied = state ? applyLoyaltyDelta(state, -8, this.world.loyalty) : null;
      this.addJournal({ day, t, type: 'fob_lost', text: 'FOB Alpha destroyed. Supply node removed.', sector, magnitude: 1 });
      if (applied) {
        const name = this.streaming.getRuntime(sector)?.def.name ?? sector;
        this.addJournal({ day, t, type: 'loyalty', text: `Loyalty: ${name} ${Math.round(applied.before)} → ${Math.round(applied.after)} (-8, FOB lost).`, sector, magnitude: applied.delta });
      }
      this.handleBoardEvents(this.contracts.notifyFobLost(sector, this.boardContext()));
    }
  }

  private applyFobEffects(dt: number): void {
    const near = this.fobs.isNear(this.player.feet) && !this.vehicles.isDriving;
    if (!near) {
      this.fobArmoryTimer = 0;
      this.fobAidTimer = 0;
      return;
    }
    const effects = this.fobs.getEffects();
    if (effects.armoryResupply) {
      this.fobArmoryTimer -= dt;
      if (this.fobArmoryTimer <= 0) {
        this.fobArmoryTimer = 15;
        this.weapons.refill();
        this.grenades = MAX_GRENADES;
        this.hud.toast('FOB ARMORY // AMMO AND FRAGS RESUPPLIED', 'success');
      }
    }
    if (effects.aidStationHeal) {
      this.fobAidTimer -= dt;
      if (this.fobAidTimer <= 0) {
        this.fobAidTimer = 10;
        if (this.wounds.hasWound || this.wounds.isBleeding || this.health.current < this.health.maxHealth) {
          aidStationTreat(this.wounds.state);
          this.health.heal(25);
          this.hud.toast('FOB AID STATION // WOUNDS TREATED', 'success');
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // Director, intel and contracts (M3)
  // -------------------------------------------------------------------------

  private boardContext(): BoardContext {
    const refs = this.streaming.getStateRefs();
    return {
      campaignHours: this.campaignTime,
      intelOf: (sectorId) => refs[sectorId]?.intel.halcyon ?? 0,
      sectorName: (sectorId) => this.streaming.getRuntime(sectorId)?.def.name ?? sectorId,
      nodeName: (nodeId) => this.convoys.graph.getNode(nodeId)?.name ?? nodeId,
      fobCount: this.fobs.isSurveyed ? 1 : 0,
    };
  }

  private directorContext(): DirectorContext {
    const nodeSectors: Record<string, string> = {};
    for (const node of this.convoys.graph.getNodes()) nodeSectors[node.id] = node.sector;
    const factionNames: Record<string, string> = {};
    for (const faction of this.world.factions) factionNames[faction.id] = faction.name;
    return {
      campaignHours: this.campaignTime,
      graph: this.convoys.graph,
      states: this.streaming.getStateRefs(),
      nodeSectors,
      factionNames,
      fobNodeIds: this.fobs.isSurveyed ? [this.fobs.nodeId] : [],
    };
  }

  private effectDeps(): ContractEffectDeps {
    const sectorNames: Record<string, string> = {};
    for (const sector of this.world.sectors) sectorNames[sector.id] = sector.name;
    const nodeNames: Record<string, string> = {};
    for (const node of this.world.nodes) nodeNames[node.id] = node.name;
    const factionNames: Record<string, string> = {};
    for (const faction of this.world.factions) factionNames[faction.id] = faction.name;
    return {
      campaignHours: this.campaignTime,
      graph: this.convoys.graph,
      states: this.streaming.getStateRefs(),
      director: this.director,
      loyalty: this.world.loyalty,
      sectorNames,
      nodeNames,
      factionNames,
    };
  }

  private orderTargetName(target: OrderTarget): string {
    if (target.kind === 'sector') return this.streaming.getRuntime(target.id)?.def.name ?? target.id;
    if (target.kind === 'node') return this.convoys.graph.getNode(target.id)?.name ?? target.id;
    return this.convoys.graph.getConvoy(target.id)?.label ?? target.id;
  }

  private tickIntel(dt: number, optic: boolean): void {
    const events = this.intel.update({
      dtSec: dt,
      dtHours: (dt * 24) / DAY_SECONDS,
      campaignHours: this.campaignTime,
      player: { x: this.player.feet.x, z: this.player.feet.z },
      sectors: this.world.sectors,
      states: this.streaming.getStateRefs(),
      optic,
    });
    for (const event of events) {
      const name = (this.streaming.getRuntime(event.sectorId)?.def.name ?? event.sectorId).toUpperCase();
      const label = ['TERRAIN ONLY', 'SITES REVEALED', 'CONVOY INTEL', 'GARRISON AND STOCK', 'LIVE TRACKING'][event.band] ?? '';
      this.hud.toast(`INTEL // ${name} ${Math.round(event.intel)} · ${label}`, 'info');
      this.audio.radioBeep(true);
    }
  }

  private tickCampaign(): void {
    const directorEvents = this.director.tick(this.campaignTime, this.directorContext());
    this.handleDirectorEvents(directorEvents);
    const boardEvents = this.contracts.update(this.boardContext());
    this.handleBoardEvents(boardEvents);
  }

  private handleDirectorEvents(events: DirectorEvent[]): void {
    for (const event of events) {
      const factionName = this.world.factions.find((faction) => faction.id === event.order.faction)?.name ?? event.order.faction;
      const targetName = this.orderTargetName(event.order.target);
      const day = Math.floor(this.campaignTime / 24);
      const t = Math.round(this.campaignTime * 100) / 100;
      if (event.type === 'order_created') {
        this.hud.toast(`${factionName.toUpperCase()} ORDER // ${event.order.type.toUpperCase()} · ${targetName.toUpperCase()}`, 'warn');
        this.hud.radio(`${factionName.toUpperCase()} NET`, `${event.order.type} ordered on ${targetName}.`, 'warn');
        this.audio.radioBeep(true);
        this.addJournal({
          day,
          t,
          type: 'faction_order',
          text: `${factionName} ordered ${event.order.type.toUpperCase()} on ${targetName} (${event.order.reason}).`,
          faction: event.order.faction,
          magnitude: event.order.priority,
          sector: event.sectorId,
        });
        if (event.order.type === 'raid_convoy' && this.isFobRaidOrder(event.order.target)) {
          const triggered = this.contracts.triggerDefendFob(this.fobs.sectorId, this.boardContext());
          if (triggered.length > 0) this.handleBoardEvents(triggered);
        }
        continue;
      }
      if (event.type === 'order_failed') {
        this.hud.toast(`${factionName.toUpperCase()} ORDER FAILED // ${event.order.type.toUpperCase()} · ${targetName.toUpperCase()}`, 'warn');
        continue;
      }
      if (event.type === 'control_changed') {
        const previous = event.previousControl
          ? this.world.factions.find((faction) => faction.id === event.previousControl)?.name ?? event.previousControl
          : 'Neutral';
        this.hud.toast(`SECTOR CONTROL // ${targetName.toUpperCase()} NOW ${factionName.toUpperCase()}`, 'warn');
        this.hud.consequence(`SECTOR CONTROL // ${targetName.toUpperCase()} NOW ${factionName.toUpperCase()}`, 'warn');
        this.hud.radio(`${factionName.toUpperCase()} NET`, `${targetName} is under ${factionName} control.`, 'warn');
        this.addJournal({
          day,
          t,
          type: 'sector_control',
          text: `${factionName} took ${targetName} from ${previous}.`,
          faction: event.order.faction,
          sector: event.sectorId,
          magnitude: 1,
        });
        continue;
      }
      // order_done
      if (event.fobNodeId) {
        this.handleFobRaid();
        continue;
      }
      if (event.order.type === 'resupply') {
        if (event.convoy) this.handleConvoyEvent(event.convoy);
        continue;
      }
      if (event.order.type === 'raid_convoy') {
        if (event.convoy) this.handleConvoyEvent(event.convoy);
        continue;
      }
      if (event.order.type === 'reinforce') {
        const sector = event.sectorId ? this.streaming.getStateRefs()[event.sectorId] : undefined;
        const count = sector?.garrison[event.order.faction] ?? 0;
        this.hud.toast(`${factionName.toUpperCase()} ORDER // REINFORCE DONE · ${targetName.toUpperCase()} GARRISON ${count}`, 'info');
        this.hud.radio(`${factionName.toUpperCase()} NET`, `Reinforcements reached ${targetName}. Garrison ${count}.`, 'warn');
        this.addJournal({
          day,
          t,
          type: 'faction_order_done',
          text: `${factionName} reinforced ${targetName}. Garrison ${count}.`,
          faction: event.order.faction,
          sector: event.sectorId,
          magnitude: 1,
        });
      }
    }
  }

  private handleBoardEvents(events: BoardEvent[], announce = true): void {
    for (const event of events) {
      const contract = event.contract;
      const day = Math.floor(this.campaignTime / 24);
      const t = Math.round(this.campaignTime * 100) / 100;
      if (event.type === 'offered') {
        if (announce) {
          this.hud.toast(`CONTRACT OFFER // ${contract.title.toUpperCase()} · PRESS J`, 'info');
          this.hud.radio('HALCYON HQ', `Contract offer: ${contract.title}. Press J for the board.`, 'info');
          this.audio.radioBeep(true);
        }
        continue;
      }
      if (event.type === 'accepted') {
        this.hud.toast(`CONTRACT ACCEPTED // ${contract.title.toUpperCase()}`, 'info');
        this.hud.radio('HALCYON HQ', `Contract accepted: ${contract.title}.`, 'info');
        this.addJournal({ day, t, type: 'contract_accepted', text: `Contract accepted: ${contract.title}.`, magnitude: 1, sector: contract.target.sector });
        continue;
      }
      if (event.type === 'activated') {
        this.hud.toast(`CONTRACT ACTIVE // ${contract.title.toUpperCase()}`, 'success');
        this.hud.radio('HALCYON HQ', `Contract active: ${contract.title}.`, 'success');
        this.hud.consequence(`CONTRACT ACTIVE // ${contract.title.toUpperCase()}`, 'success');
        this.audio.radioBeep(true);
        this.addJournal({ day, t, type: 'contract_active', text: `Contract active: ${contract.title}. Intel requirement met.`, magnitude: 1, sector: contract.target.sector });
        // Make sure the contract has a convoy target on the road.
        const wantedTemplate =
          contract.kind === 'ambush_convoy'
            ? contract.target.templateId
            : contract.kind === 'resupply_run'
              ? contract.target.convoyTemplateId ?? contract.target.templateId
              : undefined;
        if (wantedTemplate && !this.convoys.graph.getConvoys().some((token) => token.templateId === wantedTemplate)) {
          const dispatched = this.convoys.graph.dispatch(wantedTemplate, this.campaignTime, true);
          if (dispatched) this.handleConvoyEvent(dispatched);
        }
        continue;
      }
      if (event.type === 'completed') {
        const applied = applyContractEffects(contract, 'complete', this.effectDeps());
        for (const draft of applied.journal) this.addJournal(draft);
        this.handleDirectorEvents(applied.directorEvents);
        this.hud.toast(`CONTRACT COMPLETE // ${contract.title.toUpperCase()}`, 'success');
        this.hud.radio('HALCYON HQ', `Contract complete: ${contract.title}. Good work.`, 'success');
        this.hud.consequence(`CONTRACT COMPLETE // ${contract.title.toUpperCase()}`, 'success');
        this.audio.radioBeep(true);
        this.autosaveTimer = this.world.campaign.autosaveSec;
        continue;
      }
      // failed or expired
      if (contract.acceptedAt !== null) {
        const applied = applyContractEffects(contract, 'fail', this.effectDeps());
        for (const draft of applied.journal) this.addJournal(draft);
        this.handleDirectorEvents(applied.directorEvents);
        this.hud.toast(`CONTRACT FAILED // ${contract.title.toUpperCase()}`, 'warn');
        this.hud.radio('HALCYON HQ', `Contract failed: ${contract.title}.`, 'warn');
        this.hud.consequence(`CONTRACT FAILED // ${contract.title.toUpperCase()}`, 'warn');
      }
    }
  }

  private handleAcceptContract(id: string): void {
    if (this.state !== 'playing') return;
    const events = this.contracts.accept(id, this.boardContext());
    if (events.length === 0) {
      this.hud.toast('CONTRACT // NOT AVAILABLE', 'warn');
      return;
    }
    this.handleBoardEvents(events);
    this.contractPanel.update(this.buildContractPanelState());
  }

  private buildContractPanelState(): ContractPanelState {
    const now = this.campaignTime;
    const refs = this.streaming.getStateRefs();
    const rewardText = (rewards: Contract['rewards']): string => {
      const parts: string[] = [];
      const supply = rewards.supply ?? {};
      const supplyParts = RESOURCE_KINDS.filter((res) => (supply[res] ?? 0) > 0).map(
        (res) => `${res.toUpperCase()} ${Math.round(supply[res] ?? 0)}`,
      );
      if (supplyParts.length > 0) parts.push(`REWARD ${supplyParts.join(' · ')}`);
      for (const entry of rewards.loyalty ?? []) {
        parts.push(`LOYALTY ${entry.delta >= 0 ? '+' : ''}${entry.delta}`);
      }
      return parts.join(' · ');
    };
    const offers = this.contracts.getOffers().map((contract) => {
      const intel = contract.target.sector ? refs[contract.target.sector]?.intel.halcyon ?? 0 : 0;
      const need = contract.requirements.minIntel ?? 0;
      const locked = intel + 0.001 < need;
      return {
        id: contract.id,
        title: contract.title.toUpperCase(),
        brief: contract.brief,
        status: locked ? `REQUIRES RECON · INTEL ${Math.floor(intel)}/${need}` : 'READY TO ACCEPT',
        locked,
        reward: rewardText(contract.rewards),
      };
    });
    const active = this.contracts.getOpen().map((contract) => {
      const intel = contract.target.sector ? refs[contract.target.sector]?.intel.halcyon ?? 0 : 0;
      const need = contract.requirements.minIntel ?? 0;
      let stateLabel = 'ACTIVE';
      let progress = '';
      if (contract.state === 'accepted') {
        stateLabel = 'RECON REQUIRED';
        progress = `INTEL ${Math.floor(intel)}/${need} · ACTIVATES AT ${need}`;
      } else if (contract.kind === 'recon_sector') {
        const targetIntel = contract.requirements.intelTarget ?? 100;
        progress = `INTEL ${Math.floor(intel)}/${targetIntel}`;
      } else if (contract.kind === 'ambush_convoy') {
        progress = `DESTROY ${(contract.target.owner ?? 'CINDER').toUpperCase()} CONVOY · ${Math.round(contract.progress * 100)}%`;
      } else if (contract.kind === 'resupply_run') {
        progress = 'WAIT FOR THE CONVOY TO ARRIVE';
      } else {
        progress = 'HOLD THE BASE';
      }
      const left = Math.max(0, contract.window.endHours - now);
      return {
        id: contract.id,
        title: contract.title.toUpperCase(),
        stateLabel,
        progress,
        windowLeft: `${left.toFixed(1)} H LEFT`,
        reward: rewardText(contract.rewards),
      };
    });
    const standing = this.contracts.getStanding();
    const standingParts = Object.entries(standing).map(([faction, value]) => {
      const name = (this.world.factions.find((item) => item.id === faction)?.name ?? faction).toUpperCase();
      return `${name} ${value >= 0 ? '+' : ''}${value}`;
    });
    return {
      offers,
      active,
      recent: [],
      standing: `STANDING // ${standingParts.join(' · ') || 'HALCYON +0'}`,
    };
  }

  private addJournal(entry: SaveJournalEntry): void {
    this.journal.push(entry);
    if (this.journal.length > 500) this.journal.splice(0, this.journal.length - 500);
    // Loyalty changes are consequences: show them on screen as well as in the journal.
    if (entry.type === 'loyalty') this.hud.consequence(entry.text, 'info');
    // A journal event is a milestone: autosave on the next frame.
    this.autosaveTimer = this.world.campaign.autosaveSec;
  }

  /** State for the field journal screen (L): newest entries first plus sector summary. */
  private buildJournalPanelState(): JournalPanelState {
    const entries = [...this.journal]
      .slice(-80)
      .reverse()
      .map((entry) => ({
        stamp: `DAY ${entry.day} · ${entry.t.toFixed(2)} H`,
        type: entry.type.replace(/_/g, ' '),
        text: entry.text,
      }));
    const refs = this.streaming.getStateRefs();
    const summary: string[] = [];
    for (const sector of this.world.sectors) {
      const state = refs[sector.id];
      if (!state) continue;
      summary.push(
        `${sector.name.toUpperCase()} // ${state.control.toUpperCase()} · LOYALTY ${Math.round(state.loyalty)} · INTEL ${Math.floor(state.intel.halcyon)}`,
      );
    }
    const fob = this.fobs.getStatus();
    if (fob.surveyed) {
      const built = fob.modules.filter((m) => m.built && m.online).length;
      summary.push(`FOB ALPHA // ${fob.destroyed ? 'DESTROYED' : `HEALTH ${Math.round(fob.health * 100)}%`} · ${built} MODULES ONLINE`);
    }
    const standing = this.contracts.getStanding();
    const parts = Object.entries(standing).map(([faction, value]) => {
      const name = this.world.factions.find((item) => item.id === faction)?.name ?? faction;
      return `${name.toUpperCase()} ${value >= 0 ? '+' : ''}${value}`;
    });
    return {
      entries,
      summary,
      standing: `STANDING // ${parts.join(' · ') || 'HALCYON +0'}`,
      total: this.journal.length,
    };
  }

  private playerIntelAt(x: number, z: number): number {
    const runtime = this.streaming.getSectorAt(x, z);
    return runtime ? runtime.state.intel.halcyon : 0;
  }

  /** Resolves hostile vehicle shots, crew alerts and dismounts into game state. */
  private processVehicleEvents(): void {
    for (const alert of this.vehicles.drainAlerts()) {
      this.audio.radioBeep(true);
      if (this.radioToastCooldown <= 0) {
        this.radioToastCooldown = 6;
        const dist = Math.round(Math.hypot(alert.x - this.player.feet.x, alert.z - this.player.feet.z));
        this.hud.toast(`HOSTILE VEHICLE // CONTACT ${bearingWord(this.player.feet, alert)} ${dist} M`, 'warn');
      }
    }

    for (const drop of this.vehicles.drainDeployments()) {
      const count = this.enemies.deployReinforcements(drop.position, drop.count, drop.contact);
      if (count > 0) {
        this.audio.radioBeep(true);
        this.hud.toast(`QRF // ${count} HOSTILE INFANTRY DISMOUNTED`, 'warn');
      }
    }

    for (const shot of this.vehicles.drainEnemyShots()) {
      this.audio.worldShot(shot.origin, 'rifle');
      this.ballistics.spawnTracer(shot.origin, shot.hitPoint, 0xff8a5c, 0.1);
      if (!shot.hit) continue;
      if (shot.targetId === 'player') {
        this.applyPlayerDamage(shot.damage);
      } else {
        this.squad.takeDamage(shot.targetId, shot.damage);
      }
      if (this.state !== 'playing') return;
    }
  }

  /** On-foot movement, weapons, grenades and camera. */
  private footFrame(dt: number, inputFrame: InputFrame, vehicleTargets: CombatTarget[]): void {
    this.vehicles.update(dt, null, 0, vehicleTargets);

    if (inputFrame.perspectivePressed) {
      this.thirdPerson = !this.thirdPerson;
      this.audio.uiClick();
      this.hud.toast(`CAMERA // ${this.thirdPerson ? 'THIRD PERSON' : 'FIRST PERSON'}`, 'info');
    }
    if (inputFrame.medicPressed) this.useMedkit();
    if (inputFrame.grenadePressed) this.throwGrenade();

    // --- movement + physics ---------------------------------------------------
    const adsZoom = Math.min(1, this.weapons.equipped.adsFov / Math.max(this.settings.fov, 1));
    this.player.lookScale = 1 - this.weapons.adsT * (1 - adsZoom);
    this.player.prepareMovement(dt, inputFrame);
    this.physics.step(dt);

    const firstPersonView = !this.thirdPerson || this.weapons.adsActive;
    this.player.finishMovement(dt, this.weapons.adsT, this.weapons.equipped.adsFov, firstPersonView);
    this.weapons.setViewModelVisible(firstPersonView);
    if (firstPersonView) {
      this.playerAvatar.group.visible = false;
    } else {
      this.applyThirdPersonCamera(dt);
    }

    // --- weapons --------------------------------------------------------------
    const weaponUpdate = this.weapons.update(dt, {
      origin: this.player.eyePosition,
      forward: this.player.forward,
      triggerHeld: inputFrame.fireHeld,
      triggerPressed: inputFrame.firePressed,
      aimHeld: inputFrame.aimHeld,
      reloadPressed: inputFrame.reloadPressed,
      fireModePressed: inputFrame.fireModePressed,
      switchTo: inputFrame.switchWeaponPressed,
      stance: this.player.stance,
      sprinting: this.player.sprinting,
      moving: this.player.horizontalSpeed > 0.6,
      grounded: this.player.grounded,
      lookX: inputFrame.lookX,
      lookY: inputFrame.lookY,
      speed: this.player.horizontalSpeed,
      // M2: wounds, suppression, load and stamina widen the cone and slow reloads.
      spreadMod: 1 / this.playerAimMod,
      reloadMod: this.playerReloadMod,
    });
    if (weaponUpdate.recoilPitch !== 0 || weaponUpdate.recoilYaw !== 0) {
      this.player.addRecoil(weaponUpdate.recoilPitch, weaponUpdate.recoilYaw);
    }
    if (weaponUpdate.reloadStarted) this.audio.reloadStart();
    if (weaponUpdate.reloadFinished) this.audio.reloadEnd();
    for (const cue of weaponUpdate.cues) this.audio.reloadCue(cue);
    if (weaponUpdate.dryFire) this.audio.dryFire();
    if (weaponUpdate.switched || weaponUpdate.fireModeChanged) this.audio.uiClick();
    for (const shot of weaponUpdate.shots) this.playerFire(shot);

    // --- movement noise ---------------------------------------------------------
    this.noiseTimer -= dt;
    if (this.player.grounded && this.player.horizontalSpeed > 0.7 && this.noiseTimer <= 0) {
      const radius = this.player.sprinting
        ? 15
        : this.player.stance === 'stand'
          ? 8
          : this.player.stance === 'crouch'
            ? 4.5
            : 2;
      const stimulus = { position: this.player.feet, radius, loudness: 1, kind: 'footstep' as const };
      this.enemies.hearSound(stimulus);
      this.noiseTimer = this.player.sprinting ? 0.26 : 0.36;
    }
  }

  /** Vehicle driving, chase camera, turret fire, engine audio and dust. */
  private vehicleFrame(dt: number, inputFrame: InputFrame, vehicleTargets: CombatTarget[]): void {
    this.player.lookScale = 1;
    this.player.applyLook(inputFrame);
    this.player.pitch = clamp(this.player.pitch, -0.85, 0.5);

    if (inputFrame.commandPressed) {
      const seat = this.vehicles.toggleSeat();
      if (seat) {
        this.audio.uiClick();
        this.hud.toast(`SEAT // ${seat}`, 'info');
      }
    }

    const vehInput: VehicleInput = {
      throttle: inputFrame.forward,
      steer: inputFrame.right,
      ascend: inputFrame.jumpHeld,
      descend: inputFrame.crouchHeld,
    };
    this.vehicles.update(dt, vehInput, this.player.yaw, vehicleTargets);
    this.physics.step(dt);

    const state = this.vehicles.getActiveState();
    if (state) {
      this.player.setVehicleAnchor(state.position);
      this.applyVehicleCamera(state);

      // Turret weapon fire (gunner seats only).
      const shot = this.vehicles.tryFire(inputFrame.fireHeld, this.player.forward);
      if (shot) this.vehicleFire(shot);

      // Dust trail from fast-moving vehicles near the ground.
      const dustSpeed = this.vehicles.getActiveDustSpeed();
      if (dustSpeed > 5) {
        this.vehicleDustTimer -= dt;
        if (this.vehicleDustTimer <= 0) {
          this.vehicleDustTimer = 0.085;
          const back = {
            x: state.position.x - Math.sin(state.yaw) * state.length * 0.42,
            y: state.position.y + 0.22,
            z: state.position.z - Math.cos(state.yaw) * state.length * 0.42,
          };
          this.ballistics.spawnDust(back, state.flying ? 0xb8a98c : 0xcbb994, state.flying ? 0.8 : 0.55);
        }
      }
    }

    // Keep weapon timers decaying and the view model hidden while seated.
    this.weapons.update(dt, {
      origin: this.player.eyePosition,
      forward: this.player.forward,
      triggerHeld: false,
      triggerPressed: false,
      aimHeld: false,
      reloadPressed: false,
      fireModePressed: false,
      switchTo: null,
      stance: 'stand',
      sprinting: false,
      moving: false,
      grounded: true,
    });
    this.weapons.setViewModelVisible(false);
    this.playerAvatar.group.visible = false;
  }
}

function showFatalError(error: unknown): void {
  console.error(error);
  const app = document.getElementById('app');
  if (!app) return;

  const box = document.createElement('pre');
  box.className = 'fatal-error';
  const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
  box.textContent = `IRONVEIL failed to start. WebGL 2 and access to the game files are required.\n\n${detail}`;
  app.appendChild(box);
}

async function boot(): Promise<void> {
  try {
    const game = await Game.create();
    game.run();
  } catch (error) {
    showFatalError(error);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => void boot(), { once: true });
} else {
  void boot();
}
