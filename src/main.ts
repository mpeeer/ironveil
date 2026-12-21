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
import { TacticalMap, MAP_BOUNDS, MAP_CANVAS, type MapPlace, type MapState } from './ui/TacticalMap';
import { loadAssetLibrary } from './assets/AssetLibrary';
import { Environment } from './world/Environment';
import { MissionManager } from './world/MissionManager';
import { BallisticsSystem, type ImpactEvent, type HitTarget } from './combat/Ballistics';
import { WeaponSystem, WEAPON_SLOT_LABELS, type ShotRequest } from './combat/Weapons';
import { HealthSystem } from './combat/HealthSystem';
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

const ORDER_TOASTS: Record<SquadOrder, string> = {
  follow: 'BRAVO // FOLLOW ME',
  hold: 'BRAVO // HOLD POSITION',
  move: 'BRAVO // MOVING TO MARKER',
  engage: 'BRAVO // ENGAGE LAST CONTACT',
};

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
    this.sprinting = wantsSprint && this.stamina > 0;

    if (this.sprinting) {
      this.stamina = Math.max(0, this.stamina - PLAYER.sprintDrain * dt);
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
    private readonly vehicles: VehicleSystem,
    private readonly airSupport: AirSupportSystem,
    private readonly inventory: InventoryPanel,
    private readonly playerAvatar: SoldierModel,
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
      vehicles,
      airSupport,
      inventory,
      playerAvatar,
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
    this.hud.onSettingsChange = (next) => this.handleSettingsChange(next);
    this.commandMenu.onOrder = (order) => this.handleSquadOrder(order);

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
    this.hud.showStart();
    this.lastTime = performance.now();
  }

  private closeOverlays(): void {
    this.mapOpen = false;
    this.tacticalMap.hide();
    this.commandMenu.hide();
    this.inventoryOpen = false;
    this.inventory.hide();
  }

  /** Restores the world, combat state, vehicles and AI to the start of the operation. */
  private resetWorld(): void {
    this.vehicles.reset();
    this.airSupport.reset();
    this.environment.reset();
    this.mission.load(buildMission(this.environment, this.currentOperation));
    this.ballistics.clear();
    this.weapons.reset();
    this.health.reset();

    const spawn = this.spawnPoint();
    this.player.reset(spawn, 0);
    this.enemies.reset();
    this.squad.reset(spawn, 0);
    this.squad.setKnownContact(null);

    this.kills = 0;
    this.noiseTimer = 0;
    this.radioToastCooldown = 0;
    this.woundedNotified = false;
    this.missionSnapshot = null;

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
    if (this.health.useMedkit()) {
      this.audio.medkit();
      this.hud.toast('MEDKIT APPLIED // +55 HEALTH', 'success');
    } else if (this.health.medkitCount <= 0) {
      this.hud.toast('NO MEDKITS LEFT', 'warn');
    } else if (this.health.current >= this.health.maxHealth) {
      this.hud.toast('HEALTH ALREADY FULL', 'info');
    }
  }

  private applyPlayerDamage(amount: number): void {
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
          break;
        }
        case 'damage': {
          if (event.team === Team.Player) {
            this.applyPlayerDamage(event.amount);
          } else {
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
          break;
        }
        case 'damage': {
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

  private handleSquadOrder(order: SquadOrder): void {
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

    this.squad.issueOrder(order, destination);
    this.audio.uiClick();
    this.commandMenu.hide();

    if (order === 'move' && destination) {
      const label = this.waypoint ? 'BRAVO // MOVING TO WAYPOINT' : ORDER_TOASTS.move;
      this.hud.toast(`${label} // GRID ${gridReference(destination)}`, 'info');
    } else {
      this.hud.toast(ORDER_TOASTS[order], 'info');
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
    });

    const interactable = this.currentInteractable;
    if (interactable && !driving) {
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

    this.renderer.render();

    this.perfFrames++;
    this.perfTime += dt;
    if (this.perfTime >= 0.5) {
      const info = this.renderer.renderer.info.render;
      this.hud.setPerf(this.perfFrames / this.perfTime, info.triangles, info.calls);
      this.perfFrames = 0;
      this.perfTime = 0;
    }
  };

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

    // --- world clock and weather --------------------------------------------
    this.timeOfDay = (this.timeOfDay + (dt * 24) / DAY_SECONDS) % 24;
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

    this.enemies.update(dt, this.visualTime, targets);
    this.squad.update(
      dt,
      this.visualTime,
      { feet: this.player.feet, yaw: this.player.yaw, forward: this.player.forward },
      hostileTargets,
    );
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
