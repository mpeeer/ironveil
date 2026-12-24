import * as THREE from 'three';
import type { Physics } from '../core/Physics';
import type { Environment } from '../world/Environment';
import type { WeaponSpec } from '../combat/Weapons';
import type { HitTarget } from '../combat/Ballistics';
import { Team, type HudVehicleSnapshot, type Vector3Like } from '../types';

export type VehicleKind = 'ltv' | 'truck' | 'apc' | 'tank' | 'heli';
export type VehicleAudioKind = 'ground' | 'heli';

export interface VehicleWeaponDef {
  name: string;
  shortName: string;
  fireMode: string;
  spec: WeaponSpec;
  cooldown: number;
  ammo: number;
  /** Muzzle position in turret-local space (turret forward is +Z). */
  muzzle: Vector3Like;
  explosion?: { radius: number; damage: number };
}

export interface VehicleSeatDef {
  label: string;
  weapon: VehicleWeaponDef | null;
}

export interface VehicleSpec {
  kind: VehicleKind;
  name: string;
  shortName: string;
  hp: number;
  maxSpeed: number;
  reverseSpeed: number;
  accel: number;
  brake: number;
  steerRate: number;
  length: number;
  width: number;
  height: number;
  audio: VehicleAudioKind;
  flying: boolean;
  wheelRadius: number;
  seats: VehicleSeatDef[];
}

export interface VehicleInput {
  throttle: number;
  steer: number;
  ascend: boolean;
  descend: boolean;
}

export interface VehicleShot {
  origin: Vector3Like;
  direction: Vector3Like;
  spec: WeaponSpec;
  explosion?: { radius: number; damage: number };
  weaponName: string;
}

export interface VehicleView {
  id: string;
  name: string;
  shortName: string;
  kind: VehicleKind;
  x: number;
  z: number;
  yaw: number;
  occupied: boolean;
  destroyed: boolean;
  enemy: boolean;
}

export interface VehicleDamageResult {
  applied: boolean;
  destroyed: boolean;
  position: Vector3Like;
  name: string;
}

export interface VehicleEjection {
  position: Vector3Like;
  yaw: number;
}

/** A character a hostile vehicle crew can see and shoot. */
export interface VehicleAITarget {
  id: string;
  team: Team;
  feet: Vector3Like;
  eye: Vector3Like;
}

/** One round fired by a hostile vehicle gunner. */
export interface VehicleEnemyShot {
  vehicleId: string;
  vehicleName: string;
  origin: Vector3Like;
  direction: Vector3Like;
  spec: WeaponSpec;
  targetId: string;
  hit: boolean;
  hitPoint: Vector3Like;
  damage: number;
  cannon: boolean;
}

/** Hostile infantry that leaves an alerted transport. */
export interface VehicleDeployment {
  vehicleId: string;
  vehicleName: string;
  position: Vector3Like;
  yaw: number;
  count: number;
  contact: Vector3Like;
}

export interface EnemyVehicleState {
  id: string;
  kind: VehicleKind;
  x: number;
  z: number;
  hp: number;
  destroyed: boolean;
  aiState: 'patrol' | 'alerted';
  targetId: string | null;
  deployed: boolean;
}

export interface VehicleActiveState {
  id: string;
  name: string;
  kind: VehicleKind;
  position: Vector3Like;
  yaw: number;
  speed: number;
  verticalSpeed: number;
  flying: boolean;
  landed: boolean;
  length: number;
  width: number;
  height: number;
  seatIndex: number;
  seatLabel: string;
}

export interface VehicleWeaponState {
  name: string;
  shortName: string;
  fireMode: string;
  ammo: number;
  maxAmmo: number;
  cooldown: number;
  cooldownTotal: number;
}

interface VehicleRuntime {
  id: string;
  spec: VehicleSpec;
  group: THREE.Group;
  wheels: THREE.Group[];
  turret: THREE.Group | null;
  rotor: THREE.Group | null;
  tailRotor: THREE.Group | null;
  materials: THREE.MeshStandardMaterial[];
  originalColors: number[];
  position: THREE.Vector3;
  yaw: number;
  speed: number;
  vx: number;
  vy: number;
  vz: number;
  hp: number;
  destroyed: boolean;
  occupied: boolean;
  seatIndex: number;
  weaponAmmo: number[];
  fireCooldown: number;
  spawn: { x: number; z: number; yaw: number };
  wheelAngle: number;
  landed: boolean;
  enemy: boolean;
  /** Spawned at runtime (convoy escort); removed on reset instead of respawned. */
  dynamic: boolean;
  startIndex: number;
  route: Array<{ x: number; z: number }>;
  routeIndex: number;
  cruise: number;
  troops: number;
  aiState: 'patrol' | 'alerted';
  alertTimer: number;
  targetId: string | null;
  targetEye: Vector3Like | null;
  targetFeet: Vector3Like | null;
  turretYaw: number;
  burstLeft: number;
  burstTimer: number;
  reloadTimer: number;
  enemyAmmo: number;
  deployed: boolean;
  stuckTimer: number;
}

function vehicleSpec(
  id: string,
  name: string,
  shortName: string,
  damage: number,
  muzzleVelocity: number,
  noiseRadius: number,
  spread: number,
): WeaponSpec {
  return {
    id,
    name,
    shortName,
    caliber: '',
    skin: 'rifle',
    magazineSize: 0,
    fireModes: ['auto'],
    damage,
    roundsPerMinute: 0,
    muzzleVelocity,
    noiseRadius,
    recoilPitch: 0,
    recoilYaw: 0,
    spreadHip: spread,
    spreadAds: spread,
    adsFov: 60,
    adsTime: 1,
    reloadTime: 0,
    reserveAmmo: 0,
  };
}

function mgWeapon(): VehicleWeaponDef {
  return {
    name: 'M2 .50 CAL',
    shortName: 'M2',
    fireMode: 'AUTO',
    spec: vehicleSpec('m2', 'M2 .50 CAL', 'M2', 62, 420, 165, 0.5),
    cooldown: 0.115,
    ammo: 250,
    muzzle: { x: 0, y: 0.28, z: 1.5 },
  };
}

function enemyMgSpec(): WeaponSpec {
  // Same gun as the player's M2, but weaker per round so a single gunner is fair.
  return vehicleSpec('enemy-m2', 'M2 .50 CAL', 'M2', 12, 380, 170, 1.25);
}

function cannonWeapon(): VehicleWeaponDef {
  return {
    name: '120 MM CANNON',
    shortName: '120MM',
    fireMode: 'HEAVY',
    spec: vehicleSpec('m256', '120 MM CANNON', '120MM', 130, 260, 210, 0.12),
    cooldown: 3.4,
    ammo: 14,
    muzzle: { x: 0, y: 0.5, z: 5.75 },
    explosion: { radius: 7.5, damage: 185 },
  };
}

export const VEHICLE_SPECS: Record<VehicleKind, VehicleSpec> = {
  ltv: {
    kind: 'ltv',
    name: 'M1151 LIGHT TACTICAL VEHICLE',
    shortName: 'M1151 LTV',
    hp: 260,
    maxSpeed: 19,
    reverseSpeed: 7,
    accel: 9.5,
    brake: 16,
    steerRate: 1.7,
    length: 4.4,
    width: 2.1,
    height: 2.1,
    audio: 'ground',
    flying: false,
    wheelRadius: 0.46,
    seats: [
      { label: 'DRIVER', weapon: null },
      { label: 'GUNNER', weapon: mgWeapon() },
    ],
  },
  truck: {
    kind: 'truck',
    name: 'M35 CARGO TRUCK',
    shortName: 'M35 TRUCK',
    hp: 380,
    maxSpeed: 15,
    reverseSpeed: 5.5,
    accel: 6.2,
    brake: 13,
    steerRate: 1.15,
    length: 7.0,
    width: 2.5,
    height: 3.0,
    audio: 'ground',
    flying: false,
    wheelRadius: 0.55,
    seats: [{ label: 'DRIVER', weapon: null }],
  },
  apc: {
    kind: 'apc',
    name: 'M1126 STRYKER APC',
    shortName: 'M1126 APC',
    hp: 520,
    maxSpeed: 16,
    reverseSpeed: 6.5,
    accel: 7.2,
    brake: 14,
    steerRate: 1.2,
    length: 6.0,
    width: 2.8,
    height: 2.6,
    audio: 'ground',
    flying: false,
    wheelRadius: 0.52,
    seats: [
      { label: 'DRIVER', weapon: null },
      { label: 'GUNNER', weapon: mgWeapon() },
    ],
  },
  tank: {
    kind: 'tank',
    name: 'M1 MAIN BATTLE TANK',
    shortName: 'M1 TANK',
    hp: 760,
    maxSpeed: 11,
    reverseSpeed: 4.5,
    accel: 4.6,
    brake: 11,
    steerRate: 1.05,
    length: 7.0,
    width: 3.3,
    height: 3.1,
    audio: 'ground',
    flying: false,
    wheelRadius: 0.5,
    seats: [
      { label: 'DRIVER', weapon: null },
      { label: 'GUNNER', weapon: cannonWeapon() },
    ],
  },
  heli: {
    kind: 'heli',
    name: 'UH-1V UTILITY HELICOPTER',
    shortName: 'UH-1V HELI',
    hp: 300,
    maxSpeed: 26,
    reverseSpeed: 8,
    accel: 7.5,
    brake: 12,
    steerRate: 1.35,
    length: 9.2,
    width: 2.2,
    height: 3.0,
    audio: 'heli',
    flying: true,
    wheelRadius: 0.3,
    seats: [{ label: 'PILOT', weapon: null }],
  },
};

interface SpawnDef {
  id: string;
  kind: VehicleKind;
  x: number;
  z: number;
  yaw: number;
  /** Hostile QRF vehicle driven and gunned by AI. */
  enemy?: boolean;
  /** Closed patrol loop on the ground plane; the first point is the goal from the spawn spot. */
  route?: ReadonlyArray<readonly [number, number]>;
  routeOffset?: number;
  /** Hostile infantry carried in the back that dismount on first contact. */
  troops?: number;
}

// Patrol loop on the valley road north of the staging area. The convoy turns
// around between z 1 and z 24, over 32 m from the insertion point, so a player
// who is still organising their kit at spawn is not dragged into a fight. The
// curved approach points keep both lanes inside the road edges.
const ENEMY_ROAD_ROUTE: ReadonlyArray<readonly [number, number]> = Object.freeze([
  [1.0, 20],
  [1.0, 16],
  [1.0, 12],
  [1.0, 8],
  [1.0, 5],
  [1.4, 3.9],
  [1.9, 2.8],
  [1.6, 1.7],
  [0.4, 1.1],
  [-1.1, 1.5],
  [-1.6, 2.6],
  [-1.4, 3.8],
  [-1.0, 5],
  [-1.0, 8],
  [-1.0, 12],
  [-1.0, 16],
  [-1.0, 20],
  [-1.4, 21.1],
  [-1.9, 22.2],
  [-1.6, 23.3],
  [-0.4, 23.9],
  [1.1, 23.5],
  [1.6, 22.4],
  [1.4, 21.2],
]);

const SPAWNS: readonly SpawnDef[] = Object.freeze([
  { id: 'ltv-1', kind: 'ltv', x: 4.4, z: 50.6, yaw: Math.PI },
  { id: 'truck-1', kind: 'truck', x: 14.0, z: -3.0, yaw: Math.PI },
  { id: 'apc-1', kind: 'apc', x: -13.0, z: -6.0, yaw: Math.PI },
  { id: 'tank-1', kind: 'tank', x: 4.6, z: 33.4, yaw: Math.PI },
  { id: 'heli-1', kind: 'heli', x: -26.0, z: -6.0, yaw: Math.PI / 2 },
  {
    id: 'e-ltv-1',
    kind: 'ltv',
    x: 1.0,
    z: 18,
    yaw: Math.PI,
    enemy: true,
    route: ENEMY_ROAD_ROUTE,
    routeOffset: 1,
  },
  {
    id: 'e-truck-1',
    kind: 'truck',
    x: 1.0,
    z: 10,
    yaw: Math.PI,
    enemy: true,
    route: ENEMY_ROAD_ROUTE,
    routeOffset: 3,
    troops: 3,
  },
]);

const RING_DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.707, 0.707],
  [-0.707, 0.707],
  [0.707, -0.707],
  [-0.707, -0.707],
];

const COLORS = {
  olive: 0x4f5745,
  oliveDark: 0x3b4235,
  oliveLight: 0x5a614a,
  tan: 0x8a7f63,
  dark: 0x22262a,
  glass: 0x17262b,
  tire: 0x1a1b1d,
  amber: 0xd99a3a,
  wreck: 0x2c2b29,
} as const;

// Hostile vehicles swap the olive/tan scheme for a desert-brown scheme with red accents.
const ENEMY_VEHICLE_COLORS: Record<number, number> = {
  [COLORS.olive]: 0x6a5a44,
  [COLORS.oliveDark]: 0x4b3f31,
  [COLORS.oliveLight]: 0x7b6a51,
  [COLORS.tan]: 0x5c4c3b,
  [COLORS.amber]: 0xd24a32,
};

interface BuiltModel {
  group: THREE.Group;
  wheels: THREE.Group[];
  turret: THREE.Group | null;
  rotor: THREE.Group | null;
  tailRotor: THREE.Group | null;
  materials: THREE.MeshStandardMaterial[];
  originalColors: number[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function turnYaw(current: number, target: number, dt: number, rate: number): number {
  let delta = target - current;
  delta = Math.atan2(Math.sin(delta), Math.cos(delta));
  return current + delta * (1 - Math.exp(-rate * dt));
}

class ModelBuilder {
  readonly group = new THREE.Group();
  readonly wheels: THREE.Group[] = [];
  readonly materials: THREE.MeshStandardMaterial[] = [];
  readonly originalColors: number[] = [];
  turret: THREE.Group | null = null;
  rotor: THREE.Group | null = null;
  tailRotor: THREE.Group | null = null;

  constructor() {
    this.group.rotation.order = 'YXZ';
  }

  private material(color: number): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0.18, flatShading: true });
    this.materials.push(mat);
    this.originalColors.push(color);
    return mat;
  }

  box(
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    color: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.material(color));
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  cyl(
    parent: THREE.Object3D,
    radius: number,
    length: number,
    x: number,
    y: number,
    z: number,
    color: number,
    rx = 0,
    ry = 0,
    rz = 0,
    radiusTop = radius,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop, radius, length, 10), this.material(color));
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }

  wheel(parent: THREE.Object3D, x: number, y: number, z: number, radius: number, width: number): void {
    const hub = new THREE.Group();
    hub.position.set(x, y, z);
    const mat = this.material(COLORS.tire);
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 10), mat);
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    hub.add(tire);
    const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.45, radius * 0.45, width + 0.03, 8), this.material(0x4a4d48));
    hubCap.rotation.z = Math.PI / 2;
    hub.add(hubCap);
    parent.add(hub);
    this.wheels.push(hub);
  }

  build(): BuiltModel {
    return {
      group: this.group,
      wheels: this.wheels,
      turret: this.turret,
      rotor: this.rotor,
      tailRotor: this.tailRotor,
      materials: this.materials,
      originalColors: this.originalColors,
    };
  }
}

// Local +Z is the front of every vehicle model.
function buildLtv(): BuiltModel {
  const b = new ModelBuilder();
  b.box(b.group, 2.0, 0.75, 4.3, 0, 0.95, 0, COLORS.olive);
  b.box(b.group, 1.85, 0.34, 1.35, 0, 1.45, 1.42, COLORS.olive);
  b.box(b.group, 1.9, 0.12, 1.5, 0, 1.66, 1.4, COLORS.oliveDark);
  b.box(b.group, 1.8, 0.72, 1.7, 0, 1.56, 0.1, COLORS.olive);
  b.box(b.group, 1.55, 0.42, 0.06, 0, 1.64, 0.98, COLORS.glass, -0.32);
  b.box(b.group, 0.06, 0.34, 0.72, 0.91, 1.62, 0.42, COLORS.glass);
  b.box(b.group, 0.06, 0.34, 0.72, -0.91, 1.62, 0.42, COLORS.glass);
  b.box(b.group, 2.05, 0.22, 0.28, 0, 0.72, 2.22, COLORS.dark);
  b.box(b.group, 2.05, 0.22, 0.28, 0, 0.72, -2.22, COLORS.dark);
  b.box(b.group, 1.5, 0.05, 0.4, 0, 1.34, 2.1, COLORS.tan);
  b.box(b.group, 0.28, 0.2, 0.6, 0.72, 1.98, -0.9, COLORS.oliveDark);
  // Roof ring mount and machine gun (gunner seat).
  const turret = new THREE.Group();
  turret.position.set(0, 1.92, 0.1);
  b.cyl(turret, 0.44, 0.12, 0, 0.05, 0, COLORS.dark);
  b.box(turret, 0.26, 0.22, 0.5, 0, 0.24, 0.12, COLORS.oliveDark);
  b.cyl(turret, 0.045, 1.45, 0, 0.28, 0.95, COLORS.dark, Math.PI / 2);
  b.box(turret, 0.2, 0.2, 0.28, 0.22, 0.24, 0.05, 0x3a4035);
  b.group.add(turret);
  b.turret = turret;

  const r = VEHICLE_SPECS.ltv.wheelRadius;
  b.wheel(b.group, 1.0, r, 1.42, r, 0.32);
  b.wheel(b.group, -1.0, r, 1.42, r, 0.32);
  b.wheel(b.group, 1.0, r, -1.42, r, 0.32);
  b.wheel(b.group, -1.0, r, -1.42, r, 0.32);
  return b.build();
}

function buildTruck(): BuiltModel {
  const b = new ModelBuilder();
  b.box(b.group, 2.2, 0.4, 6.7, 0, 0.92, 0, COLORS.oliveDark);
  b.box(b.group, 2.3, 1.7, 2.0, 0, 1.95, 2.35, COLORS.olive);
  b.box(b.group, 2.0, 0.5, 0.06, 0, 2.2, 3.36, COLORS.glass, -0.1);
  b.box(b.group, 2.1, 0.55, 0.08, 0, 1.42, 3.37, COLORS.dark);
  b.box(b.group, 2.45, 0.26, 0.22, 0, 0.74, 3.46, COLORS.dark);
  b.box(b.group, 0.06, 0.42, 0.8, 1.17, 2.08, 2.6, COLORS.glass);
  b.box(b.group, 0.06, 0.42, 0.8, -1.17, 2.08, 2.6, COLORS.glass);
  b.box(b.group, 2.5, 0.36, 4.15, 0, 1.36, -1.25, COLORS.oliveDark);
  b.box(b.group, 2.35, 1.0, 3.95, 0, 2.04, -1.3, COLORS.oliveLight);
  b.box(b.group, 2.3, 0.75, 3.9, 0, 2.86, -1.3, COLORS.oliveLight);
  for (const z of [-3.0, -2.0, -1.0, 0.0]) {
    b.box(b.group, 2.4, 1.78, 0.1, 0, 2.3, z, COLORS.oliveDark);
  }
  b.box(b.group, 1.2, 0.5, 0.06, 0, 1.2, -3.35, COLORS.amber);

  const r = VEHICLE_SPECS.truck.wheelRadius;
  for (const side of [-1, 1]) {
    b.wheel(b.group, side * 1.06, r, 2.3, r, 0.36);
    b.wheel(b.group, side * 1.06, r, -1.55, r, 0.36);
    b.wheel(b.group, side * 1.06, r, -2.65, r, 0.36);
  }
  return b.build();
}

function buildApc(): BuiltModel {
  const b = new ModelBuilder();
  b.box(b.group, 2.7, 1.3, 5.7, 0, 1.35, 0, COLORS.oliveDark);
  b.box(b.group, 2.5, 0.75, 1.1, 0, 1.86, 2.35, COLORS.olive, 0.42);
  b.box(b.group, 2.2, 0.32, 4.2, 0, 2.14, -0.35, COLORS.olive);
  b.box(b.group, 0.08, 0.24, 1.0, 1.35, 1.78, 1.3, COLORS.glass);
  b.box(b.group, 0.08, 0.24, 1.0, -1.35, 1.78, 1.3, COLORS.glass);
  b.box(b.group, 0.08, 0.22, 0.8, 1.35, 1.8, -0.6, COLORS.glass);
  b.box(b.group, 0.08, 0.22, 0.8, -1.35, 1.8, -0.6, COLORS.glass);
  b.box(b.group, 2.75, 0.26, 0.2, 0, 0.96, 2.95, COLORS.dark);
  b.box(b.group, 2.6, 0.28, 0.2, 0, 0.96, -2.95, COLORS.dark);
  b.box(b.group, 0.8, 0.06, 0.9, -0.6, 2.34, -2.0, COLORS.oliveDark);

  const turret = new THREE.Group();
  turret.position.set(0, 2.3, 0.35);
  b.cyl(turret, 0.52, 0.22, 0, 0.08, 0, COLORS.oliveDark);
  b.box(turret, 0.52, 0.36, 0.62, 0, 0.36, 0.05, COLORS.olive);
  b.cyl(turret, 0.05, 1.5, 0, 0.4, 1.05, COLORS.dark, Math.PI / 2);
  b.box(turret, 0.24, 0.22, 0.3, 0.34, 0.36, 0.05, COLORS.oliveDark);
  b.group.add(turret);
  b.turret = turret;

  const r = VEHICLE_SPECS.apc.wheelRadius;
  for (const side of [-1, 1]) {
    for (const z of [2.0, 0.72, -0.72, -2.0]) {
      b.wheel(b.group, side * 1.24, r, z, r, 0.36);
    }
  }
  return b.build();
}

function buildTank(): BuiltModel {
  const b = new ModelBuilder();
  for (const side of [-1, 1]) {
    b.box(b.group, 0.7, 0.95, 6.5, side * 1.3, 0.6, 0, COLORS.tire);
    b.box(b.group, 0.74, 0.3, 6.55, side * 1.3, 1.16, 0, COLORS.oliveDark);
    b.box(b.group, 0.76, 0.12, 6.6, side * 1.3, 0.2, 0, COLORS.dark);
  }
  b.box(b.group, 2.5, 1.0, 6.1, 0, 1.35, 0, COLORS.olive);
  b.box(b.group, 2.5, 0.34, 1.5, 0, 1.9, 2.45, COLORS.olive, 0.38);
  b.box(b.group, 2.35, 0.26, 1.9, 0, 1.9, -2.0, COLORS.oliveDark);
  for (const z of [-1.4, -2.0, -2.6]) {
    b.box(b.group, 1.9, 0.06, 0.12, 0, 2.05, z, COLORS.dark);
  }

  const turret = new THREE.Group();
  turret.position.set(0, 1.9, -0.25);
  b.box(turret, 2.2, 0.72, 2.9, 0, 0.4, 0, COLORS.olive);
  b.box(turret, 1.6, 0.46, 0.8, 0, 0.38, -1.75, COLORS.oliveDark);
  b.box(turret, 0.72, 0.5, 0.45, 0, 0.44, 1.45, COLORS.oliveDark);
  b.cyl(turret, 0.1, 4.3, 0, 0.5, 3.55, COLORS.dark, Math.PI / 2);
  b.cyl(turret, 0.15, 0.6, 0, 0.5, 5.25, COLORS.dark, Math.PI / 2);
  b.box(turret, 0.62, 0.26, 0.62, 0, 0.9, -0.5, COLORS.oliveDark);
  b.box(turret, 0.3, 0.2, 0.34, 0.5, 0.86, 0.6, COLORS.dark);
  b.cyl(turret, 0.035, 2.4, -0.75, 1.12, -0.2, COLORS.dark, Math.PI / 2);
  b.group.add(turret);
  b.turret = turret;
  return b.build();
}

function buildHeli(): BuiltModel {
  const b = new ModelBuilder();
  for (const side of [-1, 1]) {
    b.box(b.group, 0.14, 0.1, 3.5, side * 0.98, 0.12, 0.35, COLORS.dark);
    b.box(b.group, 0.08, 0.62, 0.08, side * 0.9, 0.45, 1.05, COLORS.dark);
    b.box(b.group, 0.08, 0.62, 0.08, side * 0.9, 0.45, -0.45, COLORS.dark);
  }
  b.box(b.group, 1.9, 1.5, 2.9, 0, 1.62, 0.55, COLORS.olive);
  b.box(b.group, 1.55, 1.05, 0.95, 0, 1.48, 2.25, COLORS.olive);
  b.box(b.group, 1.6, 0.8, 0.08, 0, 1.95, 2.63, COLORS.glass, -0.36);
  b.box(b.group, 0.07, 0.58, 0.95, 0.96, 1.9, 1.25, COLORS.glass);
  b.box(b.group, 0.07, 0.58, 0.95, -0.96, 1.9, 1.25, COLORS.glass);
  b.box(b.group, 1.4, 0.32, 1.5, 0, 2.48, 0.45, COLORS.oliveDark);
  b.box(b.group, 0.95, 0.5, 1.25, 0, 2.42, -0.45, COLORS.oliveDark);
  b.cyl(b.group, 0.1, 0.5, 0, 2.82, 0.5, COLORS.dark);
  b.box(b.group, 0.44, 0.44, 3.7, 0, 2.02, -2.55, COLORS.olive);
  b.box(b.group, 0.15, 1.2, 0.72, 0, 2.5, -4.45, COLORS.olive);
  b.box(b.group, 1.35, 0.08, 0.42, 0, 2.05, -3.95, COLORS.oliveDark);
  b.box(b.group, 0.46, 0.08, 0.7, 0, 2.26, -2.4, COLORS.amber);

  const rotor = new THREE.Group();
  rotor.position.set(0, 3.08, 0.5);
  b.box(rotor, 0.3, 0.14, 0.3, 0, 0, 0, COLORS.dark);
  b.box(rotor, 0.3, 0.05, 10.6, 0, 0.05, 0, COLORS.dark);
  b.box(rotor, 10.6, 0.05, 0.3, 0, 0.05, 0, COLORS.dark);
  b.group.add(rotor);
  b.rotor = rotor;

  const tailRotor = new THREE.Group();
  tailRotor.position.set(0.2, 2.55, -4.55);
  b.box(tailRotor, 0.05, 0.08, 1.1, 0, 0, 0, COLORS.dark);
  b.box(tailRotor, 0.05, 1.1, 0.08, 0, 0, 0, COLORS.dark);
  b.group.add(tailRotor);
  b.tailRotor = tailRotor;

  return b.build();
}

const BUILDERS: Record<VehicleKind, () => BuiltModel> = {
  ltv: buildLtv,
  truck: buildTruck,
  apc: buildApc,
  tank: buildTank,
  heli: buildHeli,
};

/**
 * Drivable military vehicles: light tactical vehicle, cargo truck, APC, main
 * battle tank and utility helicopter. Ground vehicles use simple kinematic
 * driving with raycast collision; the helicopter uses arcade flight with
 * altitude control and landing. Each has health, seats, optional turret
 * weapons, engine/rotor audio hooks, and map markers.
 */
export interface VehicleSaveState {
  id: string;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  destroyed: boolean;
}

export class VehicleSystem {
  private readonly vehicles: VehicleRuntime[] = [];
  private activeId: string | null = null;
  private activeSeat = 0;
  private lastEjection: VehicleEjection | null = null;
  private readonly heightAt: (x: number, z: number) => number;
  private readonly enemyShots: VehicleEnemyShot[] = [];
  private readonly deployments: VehicleDeployment[] = [];
  private readonly alerts: Vector3Like[] = [];

  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly physics: Physics,
    environment: Environment,
  ) {
    this.heightAt = (x, z) => environment.heightAt(x, z);

    for (const def of SPAWNS) {
      const spec = VEHICLE_SPECS[def.kind];
      const spot = this.findClearSpot(def.x, def.z, Math.max(spec.length, spec.width) * 0.5 + 0.6);
      const built = BUILDERS[def.kind]();
      built.group.name = `vehicle-${def.id}`;
      const y = this.heightAt(spot.x, spot.z);
      built.group.position.set(spot.x, y, spot.z);
      built.group.rotation.y = def.yaw;
      scene.add(built.group);

      const enemy = Boolean(def.enemy);
      if (enemy) {
        for (let i = 0; i < built.materials.length; i++) {
          const mapped = ENEMY_VEHICLE_COLORS[built.originalColors[i]];
          if (mapped !== undefined) {
            built.originalColors[i] = mapped;
            built.materials[i].color.setHex(mapped);
          }
        }
      }
      const route = def.route ? def.route.map(([x, z]) => ({ x, z })) : [];
      const cruise = def.kind === 'truck' ? 6.4 : def.kind === 'apc' ? 6.8 : 7.6;

      this.vehicles.push({
        id: def.id,
        spec,
        group: built.group,
        wheels: built.wheels,
        turret: built.turret,
        rotor: built.rotor,
        tailRotor: built.tailRotor,
        materials: built.materials,
        originalColors: built.originalColors,
        position: new THREE.Vector3(spot.x, y, spot.z),
        yaw: def.yaw,
        speed: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        hp: spec.hp,
        destroyed: false,
        occupied: false,
        seatIndex: 0,
        weaponAmmo: spec.seats.map((seat) => seat.weapon?.ammo ?? 0),
        fireCooldown: 0,
        spawn: { x: spot.x, z: spot.z, yaw: def.yaw },
        wheelAngle: 0,
        landed: true,
        enemy,
        dynamic: false,
        startIndex: route.length > 0 ? (def.routeOffset ?? 0) % route.length : 0,
        route,
        routeIndex: route.length > 0 ? (def.routeOffset ?? 0) % route.length : 0,
        cruise: enemy ? cruise : spec.maxSpeed,
        troops: def.troops ?? 0,
        aiState: 'patrol',
        alertTimer: 0,
        targetId: null,
        targetEye: null,
        targetFeet: null,
        turretYaw: def.yaw,
        burstLeft: 0,
        burstTimer: 0,
        reloadTimer: 0,
        enemyAmmo: 120,
        deployed: false,
        stuckTimer: 0,
      });
    }
  }

  // -------------------------------------------------------------------------
  // Spawn placement
  // -------------------------------------------------------------------------

  private findClearSpot(x: number, z: number, clearance: number): { x: number; z: number } {
    const tryAt = (cx: number, cz: number): boolean => {
      for (const other of this.vehicles) {
        if (Math.hypot(other.position.x - cx, other.position.z - cz) < clearance + 4.6) return false;
      }
      const y = this.heightAt(cx, cz);
      for (const [ox, oz] of RING_DIRS) {
        for (const h of [0.55, 1.3]) {
          const hit = this.physics.castRay({ x: cx, y: y + h, z: cz }, { x: ox, y: 0, z: oz }, clearance + 0.5);
          if (hit && hit.metadata?.kind !== 'terrain') return false;
        }
      }
      return true;
    };

    if (tryAt(x, z)) return { x, z };
    for (let r = 3; r <= 18; r += 3) {
      for (const [dx, dz] of RING_DIRS) {
        const cx = x + dx * r;
        const cz = z + dz * r;
        if (Math.hypot(cx, cz) > 88) continue;
        if (tryAt(cx, cz)) return { x: cx, z: cz };
      }
    }
    return { x, z };
  }

  // -------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------

  get isDriving(): boolean {
    return this.activeId !== null;
  }

  private get active(): VehicleRuntime | null {
    if (!this.activeId) return null;
    return this.vehicles.find((v) => v.id === this.activeId) ?? null;
  }

  getViews(): VehicleView[] {
    return this.vehicles.map((v) => ({
      id: v.id,
      name: v.spec.name,
      shortName: v.spec.shortName,
      kind: v.spec.kind,
      x: v.position.x,
      z: v.position.z,
      yaw: v.yaw,
      occupied: v.occupied,
      destroyed: v.destroyed,
      enemy: v.enemy,
    }));
  }

  /** Hostile vehicle AI state for the debug snapshot. */
  getEnemyStates(): EnemyVehicleState[] {
    return this.vehicles
      .filter((v) => v.enemy)
      .map((v) => ({
        id: v.id,
        kind: v.spec.kind,
        x: v.position.x,
        z: v.position.z,
        hp: v.hp,
        destroyed: v.destroyed,
        aiState: v.aiState,
        targetId: v.targetId,
        deployed: v.deployed,
      }));
  }

  /** True when the named vehicle has been destroyed (or does not exist). */
  isDestroyed(id: string): boolean {
    const v = this.vehicles.find((item) => item.id === id);
    return !v || v.destroyed;
  }

  getActiveState(): VehicleActiveState | null {
    const v = this.active;
    if (!v) return null;
    const seat = v.spec.seats[this.activeSeat] ?? v.spec.seats[0];
    const ground = this.heightAt(v.position.x, v.position.z);
    return {
      id: v.id,
      name: v.spec.name,
      kind: v.spec.kind,
      position: { x: v.position.x, y: v.position.y, z: v.position.z },
      yaw: v.yaw,
      speed: v.speed,
      verticalSpeed: v.vy,
      flying: v.spec.flying,
      landed: !v.spec.flying || v.position.y <= ground + 0.12,
      length: v.spec.length,
      width: v.spec.width,
      height: v.spec.height,
      seatIndex: this.activeSeat,
      seatLabel: seat.label,
    };
  }

  getActiveHud(): HudVehicleSnapshot | null {
    const v = this.active;
    if (!v) return null;
    const seat = v.spec.seats[this.activeSeat] ?? v.spec.seats[0];
    const ground = this.heightAt(v.position.x, v.position.z);
    const speed = v.spec.flying ? Math.hypot(v.vx, v.vz) * 3.6 : Math.abs(v.speed) * 3.6;
    return {
      name: v.spec.shortName,
      kind: v.spec.kind,
      speedKmh: speed,
      healthPct: clamp(v.hp / v.spec.hp, 0, 1),
      seatLabel: seat.label,
      seatIndex: this.activeSeat,
      seatCount: v.spec.seats.length,
      weaponName: seat.weapon ? seat.weapon.name : null,
      canExit: !v.spec.flying || v.position.y <= ground + 1.2,
    };
  }

  getActiveWeaponState(): VehicleWeaponState | null {
    const v = this.active;
    if (!v) return null;
    const seat = v.spec.seats[this.activeSeat];
    if (!seat?.weapon) return null;
    return {
      name: seat.weapon.name,
      shortName: seat.weapon.shortName,
      fireMode: seat.weapon.fireMode,
      ammo: v.weaponAmmo[this.activeSeat] ?? 0,
      maxAmmo: seat.weapon.ammo,
      cooldown: Math.max(0, v.fireCooldown),
      cooldownTotal: seat.weapon.cooldown,
    };
  }

  /** Nearest usable vehicle to a world position, for the HUD prompt and the F key. */
  findNearest(position: Vector3Like, maxDist = 4.2): { id: string; name: string } | null {
    let best: VehicleRuntime | null = null;
    let bestDist = maxDist;
    for (const v of this.vehicles) {
      if (v.destroyed || v.occupied || v.enemy) continue;
      const reach = Math.max(v.spec.length * 0.5, v.spec.width * 0.5) + 1.4;
      const dist = Math.hypot(v.position.x - position.x, v.position.z - position.z) - reach;
      const dy = Math.abs(v.position.y - position.y);
      if (dist < bestDist && dy < 2.6) {
        bestDist = dist;
        best = v;
      }
    }
    return best ? { id: best.id, name: best.spec.name } : null;
  }

  getHitTargets(): HitTarget[] {
    const targets: HitTarget[] = [];
    for (const v of this.vehicles) {
      if (v.destroyed) continue;
      targets.push({
        id: `veh:${v.id}`,
        team: Team.Hostile,
        feet: { x: v.position.x, y: v.position.y, z: v.position.z },
        radius: v.spec.width * 0.52 + 0.15,
        height: v.spec.height,
        body: 'vehicle',
      });
    }
    return targets;
  }

  // -------------------------------------------------------------------------
  // Enter, exit, seats
  // -------------------------------------------------------------------------

  enter(id: string): boolean {
    if (this.activeId) return false;
    const v = this.vehicles.find((item) => item.id === id);
    if (!v || v.destroyed || v.occupied || v.enemy) return false;
    v.occupied = true;
    v.seatIndex = 0;
    v.fireCooldown = 0;
    this.activeId = v.id;
    this.activeSeat = 0;
    return true;
  }

  toggleSeat(): string | null {
    const v = this.active;
    if (!v) return null;
    if (v.spec.seats.length > 1) {
      this.activeSeat = (this.activeSeat + 1) % v.spec.seats.length;
      v.seatIndex = this.activeSeat;
    }
    return v.spec.seats[this.activeSeat]?.label ?? null;
  }

  /** Exit point beside the vehicle, or null when flying high in the helicopter. */
  exit(): VehicleEjection | null {
    const v = this.active;
    if (!v) return null;
    if (v.spec.flying) {
      const ground = this.heightAt(v.position.x, v.position.z);
      if (v.position.y > ground + 1.2) return null;
    }
    const point = this.computeExitPoint(v);
    v.occupied = false;
    v.speed = 0;
    v.vx = 0;
    v.vz = 0;
    this.activeId = null;
    this.activeSeat = 0;
    return point;
  }

  private computeExitPoint(v: VehicleRuntime): VehicleEjection {
    const sin = Math.sin(v.yaw);
    const cos = Math.cos(v.yaw);
    const side = v.spec.width * 0.5 + 1.0;
    const front = v.spec.length * 0.5 + 0.9;
    const candidates: Array<[number, number]> = [
      [cos * side, -sin * side],
      [-cos * side, sin * side],
      [-sin * front, -cos * front],
      [sin * front, cos * front],
    ];

    const origin = { x: v.position.x, y: v.position.y + Math.min(1.1, v.spec.height * 0.6), z: v.position.z };
    for (const [ox, oz] of candidates) {
      const len = Math.hypot(ox, oz);
      const dir = { x: ox / len, y: 0, z: oz / len };
      const hit = this.physics.castRay(origin, dir, len + 0.1);
      if (!hit || hit.metadata?.kind === 'terrain') {
        const x = v.position.x + ox;
        const z = v.position.z + oz;
        return { position: { x, y: this.heightAt(x, z) + 0.08, z }, yaw: v.yaw };
      }
    }
    const x = v.position.x + candidates[0][0];
    const z = v.position.z + candidates[0][1];
    return { position: { x, y: this.heightAt(x, z) + 0.08, z }, yaw: v.yaw };
  }

  takeEjection(): VehicleEjection | null {
    const e = this.lastEjection;
    this.lastEjection = null;
    return e;
  }

  // -------------------------------------------------------------------------
  // Damage
  // -------------------------------------------------------------------------

  applyDamage(id: string, amount: number): VehicleDamageResult {
    const v = this.vehicles.find((item) => item.id === id);
    if (!v) return { applied: false, destroyed: false, position: { x: 0, y: 0, z: 0 }, name: '' };
    return this.damageInternal(v, amount);
  }

  private damageInternal(v: VehicleRuntime, amount: number): VehicleDamageResult {
    const position = { x: v.position.x, y: v.position.y, z: v.position.z };
    if (v.destroyed || amount <= 0) {
      return { applied: false, destroyed: false, position, name: v.spec.shortName };
    }
    v.hp = Math.max(0, v.hp - amount);
    if (v.hp > 0) {
      // Taking fire wakes a hostile crew even when it has not spotted a target yet.
      if (v.enemy && v.aiState === 'patrol') {
        v.aiState = 'alerted';
        v.alertTimer = 0;
        v.burstTimer = 0.7;
        this.alerts.push({ x: v.position.x, y: v.position.y, z: v.position.z });
      }
      return { applied: true, destroyed: false, position, name: v.spec.shortName };
    }

    v.destroyed = true;
    v.speed = 0;
    v.vx = 0;
    v.vy = 0;
    v.vz = 0;
    v.occupied = false;
    if (this.activeId === v.id) {
      this.lastEjection = this.computeExitPoint(v);
      this.activeId = null;
      this.activeSeat = 0;
    }
    for (let i = 0; i < v.materials.length; i++) {
      v.materials[i].color.setHex(COLORS.wreck);
    }
    v.group.rotation.z += 0.06;
    return { applied: true, destroyed: true, position, name: v.spec.shortName };
  }

  /** Damage routed to the vehicle the player is riding in. */
  damageActive(amount: number): VehicleDamageResult | null {
    const v = this.active;
    if (!v) return null;
    return this.damageInternal(v, amount);
  }

  /** Area damage from explosions. Returns the vehicles destroyed by this blast. */
  applyAreaDamage(center: Vector3Like, radius: number, damage: number, enemyOnly = false): VehicleDamageResult[] {
    const destroyed: VehicleDamageResult[] = [];
    for (const v of this.vehicles) {
      if (v.destroyed) continue;
      if (enemyOnly && !v.enemy) continue;
      const dist = Math.hypot(v.position.x - center.x, v.position.y + v.spec.height * 0.5 - center.y, v.position.z - center.z);
      if (dist > radius + Math.max(v.spec.length, v.spec.width) * 0.4) continue;
      const falloff = clamp(1 - dist / (radius + 2), 0.25, 1);
      const result = this.damageInternal(v, damage * falloff * 1.4);
      if (result.destroyed) destroyed.push(result);
    }
    return destroyed;
  }

  // -------------------------------------------------------------------------
  // Per-frame update
  // -------------------------------------------------------------------------

  update(dt: number, input: VehicleInput | null, aimYaw: number, aiTargets: VehicleAITarget[] = []): void {
    const active = this.active;

    for (const v of this.vehicles) {
      v.fireCooldown = Math.max(0, v.fireCooldown - dt);
      if (v.destroyed) continue;

      if (v.enemy) {
        this.updateEnemyVehicle(v, dt, aiTargets);
      } else if (v === active && input) {
        if (v.spec.flying) this.updateHeli(v, dt, input);
        else this.updateGround(v, dt, input);
      } else if (v.spec.flying && v !== active) {
        // Parked helicopters settle gently onto the pad.
        const ground = this.heightAt(v.position.x, v.position.z);
        if (v.position.y > ground) v.position.y = Math.max(ground, v.position.y - 3 * dt);
      }

      this.syncVisual(v, dt, v === active ? aimYaw : null);
    }
  }

  /**
   * Hostile crew AI: patrol the road loop, halt on contact, swing the turret
   * onto the target, fire bursts, and dismount infantry from transports.
   */
  private updateEnemyVehicle(v: VehicleRuntime, dt: number, targets: VehicleAITarget[]): void {
    const spec = v.spec;
    const eye = { x: v.position.x, y: v.position.y + spec.height * 0.92, z: v.position.z };

    // --- look for a target --------------------------------------------------
    let visible: VehicleAITarget | null = null;
    let visibleDist = Infinity;
    for (const t of targets) {
      if (t.team !== Team.Player && t.team !== Team.Friendly) continue;
      const dx = t.feet.x - v.position.x;
      const dz = t.feet.z - v.position.z;
      const dist = Math.hypot(dx, dz);
      // A patrolling crew has a shorter watch arc than a crew that is already
      // fighting. This keeps the staging area safe until the player moves up.
      const maxRange = v.aiState === 'patrol' ? 27 : 46;
      if (dist > maxRange || dist >= visibleDist) continue;
      if (v.aiState === 'patrol') {
        const facing = (dx * Math.sin(v.yaw) + dz * Math.cos(v.yaw)) / Math.max(dist, 0.001);
        if (facing < -0.45) continue;
      }
      if (!this.physics.hasLineOfSight(eye, t.eye)) continue;
      visible = t;
      visibleDist = dist;
    }

    if (visible) {
      if (v.aiState === 'patrol') {
        v.aiState = 'alerted';
        v.burstTimer = 0.55 + Math.random() * 0.5;
        this.alerts.push({ x: v.position.x, y: v.position.y, z: v.position.z });
        if (!v.deployed && v.troops > 0) {
          const drop = this.computeExitPoint(v);
          v.deployed = true;
          this.deployments.push({
            vehicleId: v.id,
            vehicleName: spec.shortName,
            position: drop.position,
            yaw: drop.yaw,
            count: v.troops,
            contact: { ...visible.feet },
          });
        }
      }
      v.alertTimer = 0;
      v.targetId = visible.id;
      v.targetEye = { ...visible.eye };
      v.targetFeet = { ...visible.feet };
    } else if (v.aiState === 'alerted') {
      v.alertTimer += dt;
      if (v.alertTimer > 9) {
        v.aiState = 'patrol';
        v.targetId = null;
        v.targetEye = null;
        v.targetFeet = null;
        v.burstLeft = 0;
      }
    }

    // --- driving: halt to fight, otherwise follow the route -----------------
    if (v.aiState === 'alerted' || v.route.length === 0) {
      this.updateGround(v, dt, { throttle: 0, steer: 0, ascend: false, descend: false });
    } else {
      const wp = v.route[v.routeIndex % v.route.length];
      const dx = wp.x - v.position.x;
      const dz = wp.z - v.position.z;
      if (Math.hypot(dx, dz) < 2.0) {
        v.routeIndex = (v.routeIndex + 1) % v.route.length;
      }
      const desiredYaw = Math.atan2(dx, dz);
      let delta = desiredYaw - v.yaw;
      delta = Math.atan2(Math.sin(delta), Math.cos(delta));
      const steer = clamp(-delta * 2.1, -1, 1);
      // Brake for the hairpin at each end of the loop and take corners slowly so
      // both vehicles stay on the tarmac instead of coasting wide onto the grass.
      const absDelta = Math.abs(delta);
      const sharp = absDelta > 0.85;
      const targetSpeed = sharp ? 1.25 : absDelta > 0.45 ? 2.6 : v.cruise;
      let throttle = 0;
      if (v.speed < targetSpeed - 0.25) throttle = sharp ? 0.55 : 1;
      else if (v.speed > targetSpeed + 0.35) throttle = -1;
      this.updateGround(v, dt, { throttle, steer, ascend: false, descend: false });
      if (v.speed > v.cruise) v.speed = v.cruise;
      if (throttle > 0.2 && Math.abs(v.speed) < 0.35) {
        v.stuckTimer += dt;
        if (v.stuckTimer > 2.4) {
          v.stuckTimer = 0;
          v.routeIndex = (v.routeIndex + 1) % v.route.length;
        }
      } else {
        v.stuckTimer = 0;
      }
    }

    // --- gunner: track the target and fire bursts ---------------------------
    const gunSeat = spec.seats.findIndex((seat) => seat.weapon !== null);
    if (v.aiState !== 'alerted' || !v.targetFeet || !v.targetEye || !v.targetId || gunSeat < 0) {
      if (v.turret) v.turretYaw = turnYaw(v.turretYaw, v.yaw, dt, 1.4);
      return;
    }

    const targetFeet = v.targetFeet;
    const targetEye = v.targetEye;
    const targetId = v.targetId;
    const aimYaw = Math.atan2(targetFeet.x - v.position.x, targetFeet.z - v.position.z);
    v.turretYaw = turnYaw(v.turretYaw, aimYaw, dt, 1.9);
    let alignDelta = aimYaw - v.turretYaw;
    alignDelta = Math.atan2(Math.sin(alignDelta), Math.cos(alignDelta));
    const aligned = Math.abs(alignDelta) < 0.14;
    const chest = { x: targetFeet.x, y: targetFeet.y + 1.05, z: targetFeet.z };
    const origin = this.muzzlePosition(v, gunSeat);
    const dist = Math.hypot(chest.x - origin.x, chest.z - origin.z);
    const clear = aligned && dist < 130 && this.physics.hasLineOfSight(origin, chest);

    if (v.reloadTimer > 0) {
      v.reloadTimer -= dt;
    } else if (!clear) {
      v.burstLeft = 0;
    } else if (v.burstLeft > 0) {
      if (v.fireCooldown <= 0) {
        this.fireEnemyRound(v, gunSeat, origin, chest, targetFeet, targetId);
        v.burstLeft--;
        v.fireCooldown = 0.14 + Math.random() * 0.04;
        if (v.enemyAmmo <= 0) {
          v.enemyAmmo = 120;
          v.reloadTimer = 3.2;
          v.burstLeft = 0;
        }
      }
    } else {
      v.burstTimer -= dt;
      if (v.burstTimer <= 0 && this.physics.hasLineOfSight(origin, targetEye)) {
        v.burstLeft = 3 + Math.floor(Math.random() * 3);
        v.burstTimer = 1.7 + Math.random() * 1.3;
      }
    }
  }

  private muzzlePosition(v: VehicleRuntime, seatIndex: number): Vector3Like {
    const weapon = v.spec.seats[seatIndex]?.weapon;
    if (v.turret && weapon) {
      v.group.updateWorldMatrix(true, false);
      v.turret.updateWorldMatrix(true, false);
      this.tmpVec.set(weapon.muzzle.x, weapon.muzzle.y, weapon.muzzle.z);
      v.turret.localToWorld(this.tmpVec);
      return { x: this.tmpVec.x, y: this.tmpVec.y, z: this.tmpVec.z };
    }
    return { x: v.position.x, y: v.position.y + v.spec.height * 0.85, z: v.position.z };
  }

  private fireEnemyRound(
    v: VehicleRuntime,
    seatIndex: number,
    origin: Vector3Like,
    chest: Vector3Like,
    targetFeet: Vector3Like,
    targetId: string,
  ): void {
    const weapon = v.spec.seats[seatIndex]?.weapon;
    if (!weapon) return;
    v.enemyAmmo--;

    const dx = chest.x - origin.x;
    const dy = chest.y - origin.y;
    const dz = chest.z - origin.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    const dir = { x: dx / len, y: dy / len, z: dz / len };
    const spread = 0.02;
    dir.x += (Math.random() * 2 - 1) * spread;
    dir.y += (Math.random() * 2 - 1) * spread * 0.7;
    dir.z += (Math.random() * 2 - 1) * spread;
    const dl = Math.hypot(dir.x, dir.y, dir.z) || 1;
    dir.x /= dl;
    dir.y /= dl;
    dir.z /= dl;

    // Closest approach of the round to the target's centre of mass decides the hit.
    const cx = targetFeet.x - origin.x;
    const cy = targetFeet.y + 1.05 - origin.y;
    const cz = targetFeet.z - origin.z;
    const t = Math.max(0, cx * dir.x + cy * dir.y + cz * dir.z);
    const miss = Math.hypot(cx - dir.x * t, cy - dir.y * t, cz - dir.z * t);
    const hit = miss <= 0.5;
    const hitPoint = hit
      ? { x: targetFeet.x, y: targetFeet.y + 1.05, z: targetFeet.z }
      : { x: origin.x + dir.x * t, y: origin.y + dir.y * t, z: origin.z + dir.z * t };

    this.enemyShots.push({
      vehicleId: v.id,
      vehicleName: v.spec.shortName,
      origin,
      direction: dir,
      spec: enemyMgSpec(),
      targetId,
      hit,
      hitPoint,
      damage: 11 + Math.random() * 5,
      cannon: false,
    });
  }

  /** Hostile vehicle rounds fired since the last call. */
  drainEnemyShots(): VehicleEnemyShot[] {
    if (this.enemyShots.length === 0) return [];
    return this.enemyShots.splice(0, this.enemyShots.length);
  }

  /** Infantry dismounts that happened since the last call. */
  drainDeployments(): VehicleDeployment[] {
    if (this.deployments.length === 0) return [];
    return this.deployments.splice(0, this.deployments.length);
  }

  /** New hostile vehicle contacts since the last call. */
  drainAlerts(): Vector3Like[] {
    if (this.alerts.length === 0) return [];
    return this.alerts.splice(0, this.alerts.length);
  }

  private updateGround(v: VehicleRuntime, dt: number, input: VehicleInput): void {
    const spec = v.spec;
    const throttle = clamp(input.throttle, -1, 1);
    const steer = clamp(input.steer, -1, 1);

    if (throttle > 0.05) {
      v.speed += spec.accel * throttle * dt;
    } else if (throttle < -0.05) {
      if (v.speed > 0.4) v.speed -= spec.brake * dt;
      else v.speed += spec.accel * 0.55 * throttle * dt;
    } else {
      const drag = spec.brake * 0.5 * dt;
      v.speed = v.speed > 0 ? Math.max(0, v.speed - drag) : Math.min(0, v.speed + drag);
    }
    v.speed = clamp(v.speed, -spec.reverseSpeed, spec.maxSpeed);

    if (Math.abs(v.speed) > 0.12) {
      const speedK = clamp((Math.abs(v.speed) / spec.maxSpeed) * 1.8, 0.32, 1);
      v.yaw -= steer * spec.steerRate * speedK * dt * Math.sign(v.speed);
    }

    const fx = Math.sin(v.yaw);
    const fz = Math.cos(v.yaw);
    const dx = fx * v.speed * dt;
    const dz = fz * v.speed * dt;
    const moveLen = Math.hypot(dx, dz);
    if (moveLen < 1e-5) return;

    const dir = { x: dx / moveLen, y: 0, z: dz / moveLen };
    const probeY = v.position.y + spec.height * 0.55;
    const halfW = spec.width * 0.42;
    const sideX = -fz;
    const sideZ = fx;
    const blocked = (px: number, pz: number, extra: number): boolean => {
      const hit = this.physics.castRay(
        { x: v.position.x + px, y: probeY, z: v.position.z + pz },
        dir,
        moveLen + extra,
      );
      return hit !== null && hit.metadata?.kind !== 'terrain';
    };

    const centerBlocked = blocked(0, 0, spec.width * 0.5 + 0.2);
    const leftBlocked = blocked(sideX * halfW, sideZ * halfW, 0.3);
    const rightBlocked = blocked(-sideX * halfW, -sideZ * halfW, 0.3);

    if (centerBlocked || (leftBlocked && rightBlocked)) {
      v.speed = Math.abs(v.speed) > 6 ? -v.speed * 0.12 : 0;
      return;
    }

    let nx = v.position.x + dx;
    let nz = v.position.z + dz;
    if (leftBlocked) {
      nx -= sideX * 0.6;
      nz -= sideZ * 0.6;
      v.speed *= 0.88;
    }
    if (rightBlocked) {
      nx += sideX * 0.6;
      nz += sideZ * 0.6;
      v.speed *= 0.88;
    }

    if (Math.hypot(nx, nz) > 92) {
      v.speed = 0;
      return;
    }

    const ny = this.heightAt(nx, nz);
    if (ny - v.position.y > Math.max(0.45, moveLen * 0.85)) {
      v.speed = 0;
      return;
    }

    v.position.x = nx;
    v.position.z = nz;
    v.position.y += (ny - v.position.y) * Math.min(1, 16 * dt);
    v.wheelAngle += (v.speed * dt) / Math.max(spec.wheelRadius, 0.2);
  }

  private updateHeli(v: VehicleRuntime, dt: number, input: VehicleInput): void {
    const throttle = clamp(input.throttle, -1, 1);
    const steer = clamp(input.steer, -1, 1);
    const fx = Math.sin(v.yaw);
    const fz = Math.cos(v.yaw);

    v.vx += fx * throttle * 7.5 * dt;
    v.vz += fz * throttle * 7.5 * dt;

    const drag = Math.exp(-1.15 * dt);
    v.vx *= drag;
    v.vz *= drag;

    const hSpeed = Math.hypot(v.vx, v.vz);
    if (hSpeed > 26) {
      v.vx *= 26 / hSpeed;
      v.vz *= 26 / hSpeed;
    }

    v.yaw -= steer * 1.35 * dt;

    const targetVy = input.ascend ? 4.8 : input.descend ? -5 : 0;
    v.vy += (targetVy - v.vy) * Math.min(1, 3.2 * dt);

    const step = Math.hypot(v.vx * dt, v.vz * dt);
    if (step > 1e-4 && hSpeed > 0.05) {
      const hit = this.physics.castRay(
        { x: v.position.x, y: v.position.y + 1.3, z: v.position.z },
        { x: v.vx / hSpeed, y: 0, z: v.vz / hSpeed },
        step + 1.8,
      );
      if (hit && hit.metadata?.kind !== 'terrain') {
        v.vx *= -0.2;
        v.vz *= -0.2;
      } else {
        v.position.x += v.vx * dt;
        v.position.z += v.vz * dt;
      }
    }

    const radial = Math.hypot(v.position.x, v.position.z);
    if (radial > 90) {
      const k = 90 / radial;
      v.position.x *= k;
      v.position.z *= k;
      v.vx *= 0.2;
      v.vz *= 0.2;
    }

    const ground = this.heightAt(v.position.x, v.position.z);
    v.position.y += v.vy * dt;

    if (v.position.y <= ground) {
      if (v.vy < -7) this.damageInternal(v, (-v.vy - 7) * 9);
      if (v.destroyed) return;
      v.position.y = ground;
      v.vy = 0;
      const settle = Math.exp(-6 * dt);
      v.vx *= settle;
      v.vz *= settle;
      v.landed = true;
    } else {
      v.landed = false;
    }

    const ceiling = ground + 80;
    if (v.position.y > ceiling) {
      v.position.y = ceiling;
      if (v.vy > 0) v.vy = 0;
    }
  }

  private syncVisual(v: VehicleRuntime, dt: number, aimYaw: number | null): void {
    const spec = v.spec;

    if (spec.flying) {
      v.group.position.copy(v.position);
      v.group.rotation.y = v.yaw;
      if (!v.destroyed) {
        const fx = Math.sin(v.yaw);
        const fz = Math.cos(v.yaw);
        const fwd = v.vx * fx + v.vz * fz;
        const side = v.vx * Math.cos(v.yaw) - v.vz * Math.sin(v.yaw);
        const targetPitch = clamp(fwd * 0.014, -0.2, 0.22);
        const targetRoll = clamp(-side * 0.02, -0.16, 0.16);
        v.group.rotation.x += (targetPitch - v.group.rotation.x) * Math.min(1, 5 * dt);
        v.group.rotation.z += (targetRoll - v.group.rotation.z) * Math.min(1, 5 * dt);
        const spin = this.activeId === v.id ? 34 : 0;
        if (v.rotor) v.rotor.rotation.y += dt * spin;
        if (v.tailRotor) v.tailRotor.rotation.x += dt * spin * 1.6;
      }
      return;
    }

    // Ground vehicles follow the terrain and tilt with the slope.
    const fx = Math.sin(v.yaw);
    const fz = Math.cos(v.yaw);
    const halfL = spec.length * 0.42;
    const halfW = spec.width * 0.42;
    const hFront = this.heightAt(v.position.x + fx * halfL, v.position.z + fz * halfL);
    const hBack = this.heightAt(v.position.x - fx * halfL, v.position.z - fz * halfL);
    // Local +X points to the vehicle's left when it faces +Z.
    const hLeft = this.heightAt(v.position.x + fz * halfW, v.position.z - fx * halfW);
    const hRight = this.heightAt(v.position.x - fz * halfW, v.position.z + fx * halfW);
    const pitch = Math.atan2(hBack - hFront, halfL * 2);
    const roll = Math.atan2(hLeft - hRight, halfW * 2);

    v.group.position.copy(v.position);
    v.group.rotation.y = v.yaw;
    if (!v.destroyed) {
      v.group.rotation.x = pitch;
      v.group.rotation.z = roll;
    }
    for (const hub of v.wheels) hub.rotation.x = v.wheelAngle;

    if (v.turret) {
      let target = v.turret.rotation.y;
      if (v.enemy) {
        if (!v.destroyed) target = v.turretYaw - v.yaw;
      } else if (aimYaw !== null && this.activeSeat === 1 && this.activeId === v.id) {
        target = aimYaw - v.yaw;
      }
      let delta = target - v.turret.rotation.y;
      delta = Math.atan2(Math.sin(delta), Math.cos(delta));
      v.turret.rotation.y += delta * Math.min(1, 8 * dt);
    }
  }

  // -------------------------------------------------------------------------
  // Weapon fire
  // -------------------------------------------------------------------------

  tryFire(triggerHeld: boolean, aimDir: Vector3Like): VehicleShot | null {
    const v = this.active;
    if (!v || v.destroyed) return null;
    const seat = v.spec.seats[this.activeSeat];
    const weapon = seat?.weapon;
    if (!weapon || !triggerHeld) return null;
    if (v.fireCooldown > 0) return null;
    if ((v.weaponAmmo[this.activeSeat] ?? 0) <= 0) return null;

    v.weaponAmmo[this.activeSeat]--;
    v.fireCooldown = weapon.cooldown;

    let origin: Vector3Like;
    if (v.turret) {
      v.turret.updateWorldMatrix(true, false);
      this.tmpVec.set(weapon.muzzle.x, weapon.muzzle.y, weapon.muzzle.z);
      v.turret.localToWorld(this.tmpVec);
      origin = { x: this.tmpVec.x, y: this.tmpVec.y, z: this.tmpVec.z };
    } else {
      origin = { x: v.position.x, y: v.position.y + v.spec.height * 0.85, z: v.position.z };
    }

    // Scatter the shot inside the weapon cone.
    this.tmpDir.set(aimDir.x, aimDir.y, aimDir.z).normalize();
    const spreadRad = (weapon.spec.spreadHip * Math.PI) / 180;
    if (spreadRad > 0) {
      this.tmpDir.x += (Math.random() * 2 - 1) * spreadRad;
      this.tmpDir.y += (Math.random() * 2 - 1) * spreadRad;
      this.tmpDir.z += (Math.random() * 2 - 1) * spreadRad;
      this.tmpDir.normalize();
    }

    return {
      origin,
      direction: { x: this.tmpDir.x, y: this.tmpDir.y, z: this.tmpDir.z },
      spec: weapon.spec,
      explosion: weapon.explosion,
      weaponName: weapon.name,
    };
  }

  /** Engine or rotor loop parameters for the audio system. */
  getAudioState(): { kind: VehicleAudioKind | null; intensity: number } {
    const v = this.active;
    if (!v) return { kind: null, intensity: 0 };
    if (v.spec.audio === 'heli') {
      const speed = Math.hypot(v.vx, v.vz) / 26;
      return { kind: 'heli', intensity: clamp(0.2 + speed * 0.8, 0, 1) };
    }
    return { kind: 'ground', intensity: clamp(0.16 + Math.abs(v.speed) / v.spec.maxSpeed, 0, 1) };
  }

  /** Distance travelled into the dust effect cadence: caller uses speed for dust puffs. */
  getActiveDustSpeed(): number {
    const v = this.active;
    if (!v || v.destroyed) return 0;
    if (v.spec.flying) return v.position.y <= this.heightAt(v.position.x, v.position.z) + 0.2 ? Math.hypot(v.vx, v.vz) : 0;
    return Math.abs(v.speed);
  }

  /** Spawns a hostile convoy vehicle at runtime on a ground route. */
  spawnEnemyVehicle(
    id: string,
    kind: VehicleKind,
    x: number,
    z: number,
    yaw: number,
    route: Array<{ x: number; z: number }>,
    cruiseSpeed: number,
    troops = 0,
  ): boolean {
    if (this.vehicles.some((v) => v.id === id)) return false;
    const spec = VEHICLE_SPECS[kind];
    const built = BUILDERS[kind]();
    built.group.name = `vehicle-${id}`;
    const y = this.heightAt(x, z);
    built.group.position.set(x, y, z);
    built.group.rotation.y = yaw;
    this.scene.add(built.group);

    for (let i = 0; i < built.materials.length; i++) {
      const mapped = ENEMY_VEHICLE_COLORS[built.originalColors[i]];
      if (mapped !== undefined) {
        built.originalColors[i] = mapped;
        built.materials[i].color.setHex(mapped);
      }
    }

    const path = route.map((p) => ({ x: p.x, z: p.z }));
    this.vehicles.push({
      id,
      spec,
      group: built.group,
      wheels: built.wheels,
      turret: built.turret,
      rotor: built.rotor,
      tailRotor: built.tailRotor,
      materials: built.materials,
      originalColors: built.originalColors,
      position: new THREE.Vector3(x, y, z),
      yaw,
      speed: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      hp: spec.hp,
      destroyed: false,
      occupied: false,
      seatIndex: 0,
      weaponAmmo: spec.seats.map((seat) => seat.weapon?.ammo ?? 0),
      fireCooldown: 0,
      spawn: { x, z, yaw },
      wheelAngle: 0,
      landed: true,
      enemy: true,
      dynamic: true,
      startIndex: 0,
      route: path,
      routeIndex: 0,
      cruise: cruiseSpeed,
      troops,
      aiState: 'patrol',
      alertTimer: 0,
      targetId: null,
      targetEye: null,
      targetFeet: null,
      turretYaw: yaw,
      burstLeft: 0,
      burstTimer: 0,
      reloadTimer: 0,
      enemyAmmo: 120,
      deployed: false,
      stuckTimer: 0,
    });
    return true;
  }

  /** Removes a runtime-spawned vehicle (or any vehicle by id) from the world. */
  removeVehicle(id: string): void {
    const index = this.vehicles.findIndex((v) => v.id === id);
    if (index < 0) return;
    const v = this.vehicles[index];
    if (this.activeId === v.id) {
      this.activeId = null;
      this.activeSeat = 0;
    }
    this.scene.remove(v.group);
    v.group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
    for (const material of v.materials) material.dispose();
    this.vehicles.splice(index, 1);
  }

  private removeDynamicVehicles(): void {
    for (const v of this.vehicles.filter((item) => item.dynamic)) this.removeVehicle(v.id);
  }

  /** Save hook: hull state and world pose for every non-convoy vehicle. */
  getSaveState(): VehicleSaveState[] {
    return this.vehicles.filter((v) => !v.dynamic).map((v) => ({
      id: v.id,
      x: v.position.x,
      z: v.position.z,
      yaw: v.yaw,
      hp: v.hp,
      destroyed: v.destroyed,
    }));
  }

  /** Save hook: restores hull state and pose after a reset. */
  applySaveState(states: VehicleSaveState[]): void {
    for (const saved of states) {
      const v = this.vehicles.find((item) => item.id === saved.id);
      if (!v) continue;
      if (!Number.isFinite(saved.x) || !Number.isFinite(saved.z)) continue;
      const x = clamp(saved.x, -92, 92);
      const z = clamp(saved.z, -92, 92);
      const ground = this.heightAt(x, z);
      v.position.set(x, ground, z);
      v.yaw = Number.isFinite(saved.yaw) ? saved.yaw : v.spawn.yaw;
      v.turretYaw = v.yaw;
      v.hp = Math.min(v.spec.hp, Math.max(0, saved.hp));
      if (saved.destroyed) {
        v.destroyed = true;
        v.hp = 0;
        v.speed = 0;
        for (let i = 0; i < v.materials.length; i++) v.materials[i].color.setHex(COLORS.wreck);
        v.group.rotation.z += 0.06;
      } else {
        v.destroyed = false;
      }
      v.group.position.copy(v.position);
      v.group.rotation.set(0, v.yaw, v.destroyed ? 0.06 : 0);
    }
  }

  reset(): void {
    this.removeDynamicVehicles();
    this.activeId = null;
    this.activeSeat = 0;
    this.lastEjection = null;
    this.enemyShots.length = 0;
    this.deployments.length = 0;
    this.alerts.length = 0;
    for (const v of this.vehicles) {
      const ground = this.heightAt(v.spawn.x, v.spawn.z);
      v.position.set(v.spawn.x, ground, v.spawn.z);
      v.yaw = v.spawn.yaw;
      v.speed = 0;
      v.vx = 0;
      v.vy = 0;
      v.vz = 0;
      v.hp = v.spec.hp;
      v.destroyed = false;
      v.occupied = false;
      v.seatIndex = 0;
      v.weaponAmmo = v.spec.seats.map((seat) => seat.weapon?.ammo ?? 0);
      v.fireCooldown = 0;
      v.wheelAngle = 0;
      v.landed = true;
      v.routeIndex = v.startIndex;
      v.aiState = 'patrol';
      v.alertTimer = 0;
      v.targetId = null;
      v.targetEye = null;
      v.targetFeet = null;
      v.turretYaw = v.spawn.yaw;
      v.burstLeft = 0;
      v.burstTimer = 0;
      v.reloadTimer = 0;
      v.enemyAmmo = 120;
      v.deployed = false;
      v.stuckTimer = 0;
      v.group.position.copy(v.position);
      v.group.rotation.set(0, v.yaw, 0);
      for (let i = 0; i < v.materials.length; i++) {
        v.materials[i].color.setHex(v.originalColors[i]);
      }
      if (v.turret) v.turret.rotation.y = 0;
    }
  }
}
