import * as THREE from 'three';
import type { Stance, Vector3Like } from '../types';

export type FireMode = 'semi' | 'auto';
export type WeaponSkin = 'rifle' | 'smg' | 'lmg' | 'sniper' | 'pistol';

export interface WeaponSpec {
  id: string;
  name: string;
  /** Short label shown in the HUD slot row and inventory. */
  shortName: string;
  caliber: string;
  skin: WeaponSkin;
  magazineSize: number;
  fireModes: FireMode[];
  /** Base damage for one body hit. */
  damage: number;
  roundsPerMinute: number;
  muzzleVelocity: number;
  /** Sound radius in metres for AI hearing. */
  noiseRadius: number;
  recoilPitch: number;
  recoilYaw: number;
  /** Cone half-angle in degrees when firing from the hip and from the sights. */
  spreadHip: number;
  spreadAds: number;
  adsFov: number;
  adsTime: number;
  reloadTime: number;
  reserveAmmo: number;
}

export const WEAPON_SPECS: readonly WeaponSpec[] = Object.freeze([
  {
    id: 'mk18',
    name: 'MK18 CARBINE',
    shortName: 'MK18',
    caliber: '5.56',
    skin: 'rifle',
    magazineSize: 30,
    fireModes: ['auto', 'semi'],
    damage: 34,
    roundsPerMinute: 720,
    muzzleVelocity: 330,
    noiseRadius: 95,
    recoilPitch: 0.0105,
    recoilYaw: 0.0048,
    spreadHip: 1.55,
    spreadAds: 0.22,
    adsFov: 54,
    adsTime: 0.2,
    reloadTime: 2.1,
    reserveAmmo: 150,
  },
  {
    id: 'mp5',
    name: 'MP5 SUBMACHINE GUN',
    shortName: 'MP5',
    caliber: '9 MM',
    skin: 'smg',
    magazineSize: 30,
    fireModes: ['auto', 'semi'],
    damage: 24,
    roundsPerMinute: 860,
    muzzleVelocity: 220,
    noiseRadius: 72,
    recoilPitch: 0.0072,
    recoilYaw: 0.004,
    spreadHip: 1.7,
    spreadAds: 0.3,
    adsFov: 60,
    adsTime: 0.16,
    reloadTime: 1.75,
    reserveAmmo: 150,
  },
  {
    id: 'm249',
    name: 'M249 LIGHT MACHINE GUN',
    shortName: 'M249',
    caliber: '5.56 BELT',
    skin: 'lmg',
    magazineSize: 100,
    fireModes: ['auto'],
    damage: 36,
    roundsPerMinute: 800,
    muzzleVelocity: 350,
    noiseRadius: 115,
    recoilPitch: 0.0135,
    recoilYaw: 0.0072,
    spreadHip: 2.7,
    spreadAds: 0.4,
    adsFov: 58,
    adsTime: 0.34,
    reloadTime: 3.8,
    reserveAmmo: 200,
  },
  {
    id: 'm40',
    name: 'M40 MARKSMAN RIFLE',
    shortName: 'M40',
    caliber: '7.62',
    skin: 'sniper',
    magazineSize: 5,
    fireModes: ['semi'],
    damage: 96,
    roundsPerMinute: 42,
    muzzleVelocity: 430,
    noiseRadius: 125,
    recoilPitch: 0.042,
    recoilYaw: 0.012,
    spreadHip: 3.4,
    spreadAds: 0.035,
    adsFov: 26,
    adsTime: 0.32,
    reloadTime: 2.9,
    reserveAmmo: 25,
  },
  {
    id: 'm9',
    name: 'M9 SIDEARM',
    shortName: 'M9',
    caliber: '9 MM',
    skin: 'pistol',
    magazineSize: 15,
    fireModes: ['semi'],
    damage: 24,
    roundsPerMinute: 420,
    muzzleVelocity: 190,
    noiseRadius: 70,
    recoilPitch: 0.017,
    recoilYaw: 0.006,
    spreadHip: 1.15,
    spreadAds: 0.32,
    adsFov: 68,
    adsTime: 0.15,
    reloadTime: 1.6,
    reserveAmmo: 45,
  },
]);

/** Short slot labels such as '1 MK18', derived from the weapon order. */
export const WEAPON_SLOT_LABELS: readonly string[] = Object.freeze(
  WEAPON_SPECS.map((spec, index) => `${index + 1} ${spec.shortName}`),
);

export interface ShotRequest {
  origin: Vector3Like;
  direction: Vector3Like;
  spec: WeaponSpec;
}

export interface WeaponIntent {
  origin: Vector3Like;
  forward: Vector3Like;
  triggerHeld: boolean;
  triggerPressed: boolean;
  aimHeld: boolean;
  reloadPressed: boolean;
  fireModePressed: boolean;
  switchTo: number | null;
  stance: Stance;
  sprinting: boolean;
  moving: boolean;
  grounded: boolean;
}

export interface WeaponUpdate {
  shots: ShotRequest[];
  recoilPitch: number;
  recoilYaw: number;
  reloadStarted: boolean;
  reloadFinished: boolean;
  dryFire: boolean;
  switched: boolean;
  fireModeChanged: boolean;
}

export interface InventoryWeaponView {
  slot: number;
  name: string;
  shortName: string;
  caliber: string;
  ammoInMag: number;
  magazineSize: number;
  reserve: number;
  equipped: boolean;
}

interface WeaponRuntime {
  spec: WeaponSpec;
  ammoInMag: number;
  reserve: number;
  fireModeIndex: number;
}

interface ViewModelPose {
  hip: [number, number, number];
  ads: [number, number, number];
  adsYaw: number;
}

const VIEW_POSES: Record<WeaponSkin, ViewModelPose> = {
  rifle: { hip: [0.205, -0.19, -0.52], ads: [0, -0.079, -0.37], adsYaw: 0 },
  smg: { hip: [0.19, -0.18, -0.44], ads: [0, -0.064, -0.31], adsYaw: 0 },
  lmg: { hip: [0.21, -0.22, -0.54], ads: [0, -0.108, -0.4], adsYaw: 0 },
  sniper: { hip: [0.2, -0.205, -0.52], ads: [0, -0.086, -0.36], adsYaw: 0 },
  pistol: { hip: [0.19, -0.185, -0.42], ads: [0, -0.066, -0.31], adsYaw: 0 },
};

// Shared olive, steel and glove colours for the first-person kit. Slightly
// desaturated values read well under both noon sun and dusk light.
const PALETTE = {
  body: 0x667066,
  bodyDark: 0x4b534d,
  handguard: 0x7b8768,
  tan: 0xb59a6b,
  steel: 0x9ba29c,
  barrel: 0x757d78,
  rubber: 0x343a3b,
  mag: 0x6a736e,
  glass: 0x68d8ca,
  lens: 0x7db7d9,
  wood: 0x8a7354,
  woodDark: 0x6b5840,
  glove: 0x4a5248,
  sleeve: 0x6d7d5c,
  sleeveDark: 0x57664c,
} as const;

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const partMaterials = new Map<number, THREE.MeshStandardMaterial>();

/** One shared material per palette colour across all five view models. */
function partMaterial(color: number): THREE.MeshStandardMaterial {
  let material = partMaterials.get(color);
  if (!material) {
    material = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.74,
      metalness: 0.16,
      flatShading: true,
      emissive: color,
      emissiveIntensity: 0.22,
      fog: false,
    });
    partMaterials.set(color, material);
  }
  return material;
}

interface BoxPart {
  w: number;
  h: number;
  d: number;
  x: number;
  y: number;
  z: number;
  color: number;
  rx?: number;
  ry?: number;
  rz?: number;
}

/** Builds a low-poly first-person weapon from boxes. The barrel points down -Z. */
function buildWeaponModel(parts: BoxPart[], flash: [number, number, number]): { group: THREE.Group; flash: THREE.Mesh } {
  const group = new THREE.Group();
  for (const part of parts) {
    const mesh = new THREE.Mesh(unitBox, partMaterial(part.color));
    mesh.scale.set(part.w, part.h, part.d);
    mesh.position.set(part.x, part.y, part.z);
    mesh.rotation.set(part.rx ?? 0, part.ry ?? 0, part.rz ?? 0);
    group.add(mesh);
  }

  const flashMesh = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.075, 0),
    new THREE.MeshBasicMaterial({
      color: 0xffcf7a,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    }),
  );
  flashMesh.position.set(flash[0], flash[1], flash[2]);
  flashMesh.scale.set(0.8, 0.8, 1.9);
  flashMesh.visible = false;
  group.add(flashMesh);
  return { group, flash: flashMesh };
}

const RIFLE_PARTS: BoxPart[] = [
  { w: 0.064, h: 0.086, d: 0.34, x: 0, y: 0, z: -0.14, color: PALETTE.body },
  { w: 0.058, h: 0.07, d: 0.23, x: 0, y: 0.004, z: -0.41, color: PALETTE.handguard },
  { w: 0.032, h: 0.022, d: 0.16, x: 0, y: 0.046, z: -0.42, color: PALETTE.tan },
  { w: 0.028, h: 0.028, d: 0.2, x: 0, y: 0.012, z: -0.62, color: PALETTE.barrel },
  { w: 0.048, h: 0.048, d: 0.08, x: 0, y: 0.012, z: -0.735, color: PALETTE.steel },
  { w: 0.056, h: 0.098, d: 0.21, x: 0, y: -0.012, z: 0.12, color: PALETTE.bodyDark },
  { w: 0.062, h: 0.112, d: 0.04, x: 0, y: -0.006, z: 0.24, color: PALETTE.rubber },
  { w: 0.048, h: 0.11, d: 0.066, x: 0, y: -0.086, z: -0.005, color: PALETTE.rubber, rx: 0.28 },
  { w: 0.04, h: 0.17, d: 0.08, x: 0, y: -0.11, z: -0.165, color: PALETTE.mag, rx: -0.16 },
  { w: 0.042, h: 0.085, d: 0.052, x: 0, y: -0.078, z: -0.39, color: PALETTE.rubber, rx: 0.18 },
  { w: 0.05, h: 0.04, d: 0.21, x: 0, y: 0.076, z: -0.1, color: PALETTE.rubber },
  { w: 0.046, h: 0.05, d: 0.06, x: 0, y: 0.098, z: -0.02, color: PALETTE.rubber },
  { w: 0.014, h: 0.034, d: 0.018, x: -0.013, y: 0.122, z: -0.02, color: PALETTE.steel },
  { w: 0.014, h: 0.034, d: 0.018, x: 0.013, y: 0.122, z: -0.02, color: PALETTE.steel },
  { w: 0.038, h: 0.046, d: 0.06, x: 0, y: 0.094, z: -0.21, color: PALETTE.rubber },
  { w: 0.028, h: 0.02, d: 0.012, x: 0, y: 0.108, z: -0.244, color: PALETTE.glass },
  { w: 0.01, h: 0.032, d: 0.014, x: 0, y: 0.098, z: -0.56, color: PALETTE.rubber },
  { w: 0.008, h: 0.03, d: 0.075, x: 0.035, y: 0.024, z: -0.16, color: PALETTE.rubber },
  // Gloved hands and sleeves anchor the weapon in the frame.
  { w: 0.088, h: 0.1, d: 0.105, x: 0.006, y: -0.12, z: 0.0, color: PALETTE.glove },
  { w: 0.112, h: 0.128, d: 0.34, x: 0.075, y: -0.225, z: 0.17, color: PALETTE.sleeve, rx: 0.42, ry: -0.22 },
  { w: 0.09, h: 0.084, d: 0.13, x: -0.012, y: -0.078, z: -0.39, color: PALETTE.glove },
  { w: 0.108, h: 0.122, d: 0.4, x: -0.09, y: -0.205, z: -0.24, color: PALETTE.sleeveDark, rx: 0.46, ry: 0.48 },
];

const SMG_PARTS: BoxPart[] = [
  { w: 0.062, h: 0.078, d: 0.3, x: 0, y: 0, z: -0.1, color: PALETTE.body },
  { w: 0.056, h: 0.062, d: 0.14, x: 0, y: 0.002, z: -0.31, color: PALETTE.bodyDark },
  { w: 0.026, h: 0.026, d: 0.08, x: 0, y: 0.006, z: -0.415, color: PALETTE.barrel },
  { w: 0.04, h: 0.05, d: 0.03, x: 0, y: 0.006, z: -0.458, color: PALETTE.steel },
  { w: 0.042, h: 0.052, d: 0.18, x: 0, y: -0.004, z: 0.11, color: PALETTE.bodyDark },
  { w: 0.046, h: 0.1, d: 0.035, x: 0, y: -0.008, z: 0.2, color: PALETTE.rubber },
  { w: 0.038, h: 0.16, d: 0.058, x: 0, y: -0.1, z: -0.06, color: PALETTE.mag, rx: 0.12 },
  { w: 0.042, h: 0.1, d: 0.062, x: 0, y: -0.08, z: 0.045, color: PALETTE.rubber, rx: 0.28 },
  { w: 0.042, h: 0.072, d: 0.05, x: 0, y: -0.048, z: -0.32, color: PALETTE.rubber, rx: 0.2 },
  { w: 0.03, h: 0.02, d: 0.15, x: 0, y: 0.05, z: -0.12, color: PALETTE.rubber },
  { w: 0.036, h: 0.034, d: 0.04, x: 0, y: 0.07, z: -0.3, color: PALETTE.rubber },
  { w: 0.026, h: 0.02, d: 0.012, x: 0, y: 0.078, z: -0.323, color: PALETTE.glass },
  { w: 0.032, h: 0.03, d: 0.03, x: 0, y: 0.068, z: 0.02, color: PALETTE.rubber },
  { w: 0.086, h: 0.1, d: 0.105, x: 0.006, y: -0.11, z: 0.03, color: PALETTE.glove },
  { w: 0.11, h: 0.128, d: 0.34, x: 0.075, y: -0.215, z: 0.19, color: PALETTE.sleeve, rx: 0.42, ry: -0.22 },
  { w: 0.09, h: 0.08, d: 0.13, x: -0.01, y: -0.062, z: -0.3, color: PALETTE.glove },
  { w: 0.106, h: 0.12, d: 0.37, x: -0.085, y: -0.19, z: -0.16, color: PALETTE.sleeveDark, rx: 0.46, ry: 0.48 },
];

const LMG_PARTS: BoxPart[] = [
  { w: 0.08, h: 0.106, d: 0.38, x: 0, y: 0, z: -0.1, color: PALETTE.body },
  { w: 0.062, h: 0.076, d: 0.25, x: 0, y: 0.002, z: -0.4, color: PALETTE.handguard },
  { w: 0.032, h: 0.03, d: 0.42, x: 0, y: 0.006, z: -0.68, color: PALETTE.barrel },
  { w: 0.052, h: 0.052, d: 0.09, x: 0, y: 0.006, z: -0.91, color: PALETTE.steel },
  { w: 0.06, h: 0.102, d: 0.26, x: 0, y: -0.016, z: 0.2, color: PALETTE.bodyDark },
  { w: 0.066, h: 0.09, d: 0.035, x: 0, y: -0.01, z: 0.34, color: PALETTE.rubber },
  { w: 0.086, h: 0.145, d: 0.15, x: 0, y: -0.118, z: -0.1, color: PALETTE.handguard },
  { w: 0.046, h: 0.11, d: 0.064, x: 0, y: -0.1, z: 0.05, color: PALETTE.rubber, rx: 0.26 },
  { w: 0.024, h: 0.034, d: 0.2, x: 0, y: 0.088, z: -0.22, color: PALETTE.rubber },
  { w: 0.05, h: 0.05, d: 0.14, x: 0, y: 0.09, z: -0.06, color: PALETTE.rubber },
  { w: 0.038, h: 0.038, d: 0.012, x: 0, y: 0.096, z: -0.134, color: PALETTE.glass },
  { w: 0.018, h: 0.18, d: 0.018, x: 0.07, y: -0.105, z: -0.68, color: PALETTE.rubber, rz: 0.35 },
  { w: 0.018, h: 0.18, d: 0.018, x: -0.07, y: -0.105, z: -0.68, color: PALETTE.rubber, rz: -0.35 },
  { w: 0.03, h: 0.024, d: 0.26, x: 0, y: -0.212, z: -0.44, color: PALETTE.tan },
  { w: 0.05, h: 0.04, d: 0.09, x: 0.044, y: 0.03, z: -0.16, color: PALETTE.steel },
  { w: 0.09, h: 0.105, d: 0.11, x: 0.006, y: -0.115, z: 0.065, color: PALETTE.glove },
  { w: 0.116, h: 0.13, d: 0.35, x: 0.078, y: -0.23, z: 0.22, color: PALETTE.sleeve, rx: 0.4, ry: -0.2 },
  { w: 0.094, h: 0.086, d: 0.14, x: -0.014, y: -0.088, z: -0.4, color: PALETTE.glove },
  { w: 0.112, h: 0.126, d: 0.42, x: -0.095, y: -0.22, z: -0.25, color: PALETTE.sleeveDark, rx: 0.44, ry: 0.46 },
];

const SNIPER_PARTS: BoxPart[] = [
  { w: 0.062, h: 0.078, d: 0.46, x: 0, y: 0, z: -0.12, color: PALETTE.body },
  { w: 0.028, h: 0.028, d: 0.54, x: 0, y: 0.008, z: -0.63, color: PALETTE.barrel },
  { w: 0.036, h: 0.036, d: 0.08, x: 0, y: 0.008, z: -0.915, color: PALETTE.steel },
  { w: 0.06, h: 0.116, d: 0.36, x: 0, y: -0.028, z: 0.2, color: PALETTE.wood },
  { w: 0.054, h: 0.044, d: 0.16, x: 0, y: 0.046, z: 0.16, color: PALETTE.wood },
  { w: 0.064, h: 0.12, d: 0.04, x: 0, y: -0.03, z: 0.39, color: PALETTE.woodDark },
  { w: 0.042, h: 0.1, d: 0.065, x: 0, y: -0.085, z: 0.02, color: PALETTE.rubber, rx: 0.3 },
  { w: 0.038, h: 0.074, d: 0.08, x: 0, y: -0.07, z: -0.06, color: PALETTE.mag },
  { w: 0.06, h: 0.07, d: 0.1, x: 0, y: -0.058, z: -0.42, color: PALETTE.wood },
  { w: 0.048, h: 0.048, d: 0.3, x: 0, y: 0.086, z: -0.13, color: PALETTE.rubber },
  { w: 0.068, h: 0.068, d: 0.065, x: 0, y: 0.086, z: -0.305, color: PALETTE.rubber },
  { w: 0.062, h: 0.062, d: 0.05, x: 0, y: 0.086, z: 0.04, color: PALETTE.rubber },
  { w: 0.046, h: 0.046, d: 0.012, x: 0, y: 0.088, z: -0.34, color: PALETTE.lens },
  { w: 0.024, h: 0.024, d: 0.06, x: 0.052, y: 0.012, z: 0.03, color: PALETTE.steel },
  { w: 0.02, h: 0.05, d: 0.03, x: 0, y: 0.135, z: -0.14, color: PALETTE.rubber },
  { w: 0.088, h: 0.102, d: 0.105, x: 0.006, y: -0.12, z: 0.02, color: PALETTE.glove },
  { w: 0.112, h: 0.128, d: 0.35, x: 0.078, y: -0.225, z: 0.19, color: PALETTE.sleeve, rx: 0.42, ry: -0.22 },
  { w: 0.092, h: 0.086, d: 0.14, x: -0.012, y: -0.082, z: -0.4, color: PALETTE.glove },
  { w: 0.108, h: 0.122, d: 0.4, x: -0.092, y: -0.21, z: -0.24, color: PALETTE.sleeveDark, rx: 0.46, ry: 0.48 },
];

const PISTOL_PARTS: BoxPart[] = [
  { w: 0.044, h: 0.056, d: 0.21, x: 0, y: 0, z: -0.1, color: PALETTE.steel },
  { w: 0.026, h: 0.026, d: 0.045, x: 0, y: 0.004, z: -0.226, color: PALETTE.barrel },
  { w: 0.04, h: 0.04, d: 0.16, x: 0, y: -0.046, z: -0.06, color: PALETTE.body },
  { w: 0.04, h: 0.05, d: 0.065, x: 0, y: -0.035, z: -0.01, color: PALETTE.rubber, rx: 0.25 },
  { w: 0.013, h: 0.016, d: 0.022, x: 0, y: 0.036, z: -0.19, color: PALETTE.rubber },
  { w: 0.032, h: 0.018, d: 0.024, x: 0, y: 0.036, z: 0.008, color: PALETTE.rubber },
  { w: 0.014, h: 0.012, d: 0.06, x: 0, y: 0.032, z: -0.1, color: PALETTE.rubber },
  { w: 0.084, h: 0.11, d: 0.1, x: 0.004, y: -0.105, z: 0.018, color: PALETTE.glove },
  { w: 0.11, h: 0.124, d: 0.32, x: 0.07, y: -0.205, z: 0.18, color: PALETTE.sleeve, rx: 0.45, ry: -0.22 },
  { w: 0.08, h: 0.1, d: 0.095, x: -0.036, y: -0.112, z: 0.0, color: PALETTE.sleeveDark },
];

const MODEL_DEFS: Record<WeaponSkin, { parts: BoxPart[]; flash: [number, number, number] }> = {
  rifle: { parts: RIFLE_PARTS, flash: [0.0, 0.012, -0.79] },
  smg: { parts: SMG_PARTS, flash: [0.0, 0.006, -0.49] },
  lmg: { parts: LMG_PARTS, flash: [0.0, 0.006, -0.97] },
  sniper: { parts: SNIPER_PARTS, flash: [0.0, 0.008, -0.97] },
  pistol: { parts: PISTOL_PARTS, flash: [0.0, 0.004, -0.26] },
};

const SKINS: WeaponSkin[] = ['rifle', 'smg', 'lmg', 'sniper', 'pistol'];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

/**
 * Weapon handling: magazines, reserve ammo, reload, fire modes, recoil, spread,
 * aim-down-sights, and the procedural first-person view model for each weapon class.
 * It does not know about Physics or enemies; it emits ShotRequest objects that
 * main.ts hands to the ballistics system.
 */
export class WeaponSystem {
  readonly viewModel = new THREE.Group();

  private readonly runtimes: WeaponRuntime[];
  private readonly models: Record<WeaponSkin, { group: THREE.Group; flash: THREE.Mesh }>;
  private equippedIndex = 0;

  private fireTimer = 0;
  private raiseTimer = 0;
  private reloadTimer = -1;
  private reloadTotal = 0;
  private adsBlend = 0;
  private sprintT = 0;
  private bloom = 0;
  private recoilVis = 0;
  private flashTimer = 0;
  private loadT = 0;
  private bobTime = 0;
  private spreadDeg = 1;

  constructor(specs: WeaponSpec[] = [...WEAPON_SPECS]) {
    this.viewModel.name = 'view-model';
    this.runtimes = specs.map((spec) => ({
      spec,
      ammoInMag: spec.magazineSize,
      reserve: spec.reserveAmmo,
      fireModeIndex: 0,
    }));

    this.models = {} as Record<WeaponSkin, { group: THREE.Group; flash: THREE.Mesh }>;
    for (const skin of SKINS) {
      const def = MODEL_DEFS[skin];
      const built = buildWeaponModel(def.parts, def.flash);
      built.group.name = `view-${skin}`;
      this.models[skin] = built;
      this.viewModel.add(built.group);
    }
    this.applyModelVisibility();
    this.reset();
  }

  get equipped(): WeaponSpec {
    return this.runtimes[this.equippedIndex].spec;
  }

  get equippedSlot(): number {
    return this.equippedIndex;
  }

  get slotCount(): number {
    return this.runtimes.length;
  }

  get ammoInMag(): number {
    return this.runtimes[this.equippedIndex].ammoInMag;
  }

  get reserve(): number {
    return this.runtimes[this.equippedIndex].reserve;
  }

  get fireMode(): FireMode {
    const runtime = this.runtimes[this.equippedIndex];
    return runtime.spec.fireModes[runtime.fireModeIndex] ?? 'semi';
  }

  get isReloading(): boolean {
    return this.reloadTimer >= 0;
  }

  get reloadProgress(): number {
    if (this.reloadTimer < 0 || this.reloadTotal <= 0) return 0;
    return 1 - this.reloadTimer / this.reloadTotal;
  }

  get adsT(): number {
    return this.adsBlend;
  }

  get spread(): number {
    return this.spreadDeg;
  }

  /** True while the sights are up, used by the HUD reticle and third-person aiming. */
  get adsActive(): boolean {
    return this.adsBlend > 0.55;
  }

  getSlotInfo(slot: number): { name: string; ammoInMag: number; reserve: number } | null {
    const runtime = this.runtimes[slot];
    if (!runtime) return null;
    return { name: runtime.spec.name, ammoInMag: runtime.ammoInMag, reserve: runtime.reserve };
  }

  /** Full loadout list for the inventory screen. */
  getInventory(): InventoryWeaponView[] {
    return this.runtimes.map((runtime, slot) => ({
      slot,
      name: runtime.spec.name,
      shortName: runtime.spec.shortName,
      caliber: runtime.spec.caliber,
      ammoInMag: runtime.ammoInMag,
      magazineSize: runtime.spec.magazineSize,
      reserve: runtime.reserve,
      equipped: slot === this.equippedIndex,
    }));
  }

  /** Equips a slot immediately (inventory screen). */
  equipSlot(slot: number): boolean {
    if (slot < 0 || slot >= this.runtimes.length || slot === this.equippedIndex) return false;
    this.equippedIndex = slot;
    this.reloadTimer = -1;
    this.raiseTimer = 0.28;
    this.fireTimer = 0.06;
    this.adsBlend = 0;
    this.bloom = 0;
    this.spreadDeg = this.equipped.spreadHip;
    this.applyModelVisibility();
    return true;
  }

  /** Shows or hides the first-person view model (hidden behind menus and overlays). */
  setViewModelVisible(visible: boolean): void {
    this.viewModel.visible = visible;
  }

  /** World position of the muzzle flash, for tracer starts. */
  muzzlePosition(): Vector3Like {
    const flash = this.models[this.equipped.skin].flash;
    flash.updateWorldMatrix(true, false);
    const e = flash.matrixWorld.elements;
    return { x: e[12], y: e[13], z: e[14] };
  }

  reset(): void {
    for (const runtime of this.runtimes) {
      runtime.ammoInMag = runtime.spec.magazineSize;
      runtime.reserve = runtime.spec.reserveAmmo;
      runtime.fireModeIndex = 0;
    }
    this.equippedIndex = 0;
    this.fireTimer = 0;
    this.raiseTimer = 0;
    this.reloadTimer = -1;
    this.reloadTotal = 0;
    this.adsBlend = 0;
    this.sprintT = 0;
    this.bloom = 0;
    this.recoilVis = 0;
    this.flashTimer = 0;
    this.loadT = 0;
    this.bobTime = 0;
    this.spreadDeg = this.equipped.spreadHip;
    this.applyModelVisibility();
    this.updateViewModel(0, 0, 0, 0);
  }

  /** Supply cache effect: top up every magazine and the reserve. */
  refill(): void {
    for (const runtime of this.runtimes) {
      runtime.ammoInMag = runtime.spec.magazineSize;
      runtime.reserve = runtime.spec.reserveAmmo;
    }
    this.reloadTimer = -1;
  }

  private applyModelVisibility(): void {
    for (const skin of SKINS) {
      const entry = this.models[skin];
      const active = skin === this.equipped.skin;
      entry.group.visible = active;
      if (!active) entry.flash.visible = false;
    }
  }

  update(dt: number, intent: WeaponIntent): WeaponUpdate {
    const result: WeaponUpdate = {
      shots: [],
      recoilPitch: 0,
      recoilYaw: 0,
      reloadStarted: false,
      reloadFinished: false,
      dryFire: false,
      switched: false,
      fireModeChanged: false,
    };

    this.fireTimer -= dt;
    this.raiseTimer = Math.max(0, this.raiseTimer - dt);
    this.bloom = Math.max(0, this.bloom - dt * 3.2);
    this.recoilVis *= Math.exp(-13 * dt);
    this.flashTimer -= dt;

    // --- weapon switch -----------------------------------------------------
    if (intent.switchTo !== null && intent.switchTo >= 0 && intent.switchTo < this.runtimes.length && intent.switchTo !== this.equippedIndex) {
      this.equippedIndex = intent.switchTo;
      this.reloadTimer = -1;
      this.raiseTimer = 0.28;
      this.fireTimer = 0.06;
      this.adsBlend = 0;
      this.bloom = 0;
      result.switched = true;
      this.applyModelVisibility();
    }

    const runtime = this.runtimes[this.equippedIndex];
    const spec = runtime.spec;

    // --- reload ------------------------------------------------------------
    if (this.reloadTimer >= 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        const missing = spec.magazineSize - runtime.ammoInMag;
        const moved = Math.min(missing, runtime.reserve);
        runtime.ammoInMag += moved;
        runtime.reserve -= moved;
        this.reloadTimer = -1;
        result.reloadFinished = true;
      }
    } else if (intent.reloadPressed && runtime.ammoInMag < spec.magazineSize && runtime.reserve > 0) {
      this.startReload(runtime);
      result.reloadStarted = true;
    }

    // --- fire mode ---------------------------------------------------------
    if (intent.fireModePressed && spec.fireModes.length > 1 && this.raiseTimer <= 0) {
      runtime.fireModeIndex = (runtime.fireModeIndex + 1) % spec.fireModes.length;
      result.fireModeChanged = true;
    }
    const mode = spec.fireModes[runtime.fireModeIndex] ?? 'semi';

    // --- aim down sights ---------------------------------------------------
    const adsTarget = intent.aimHeld && !intent.sprinting && this.reloadTimer < 0 && this.raiseTimer <= 0 ? 1 : 0;
    const adsRate = dt / Math.max(spec.adsTime, 0.05);
    this.adsBlend = adsTarget > this.adsBlend ? Math.min(adsTarget, this.adsBlend + adsRate) : Math.max(adsTarget, this.adsBlend - adsRate);
    this.sprintT = lerp(this.sprintT, intent.sprinting ? 1 : 0, 1 - Math.exp(-10 * dt));

    // --- trigger -----------------------------------------------------------
    const wantsFire = mode === 'auto' ? intent.triggerHeld : intent.triggerPressed;
    const ready = this.fireTimer <= 0 && this.raiseTimer <= 0 && this.reloadTimer < 0 && !intent.sprinting;
    if (wantsFire && ready) {
      if (runtime.ammoInMag > 0) {
        runtime.ammoInMag--;
        this.fireTimer = 60 / spec.roundsPerMinute;
        result.shots.push(this.makeShot(intent, spec));
        this.bloom = Math.min(1.9, this.bloom + 0.34);
        this.recoilVis = Math.min(1.6, this.recoilVis + 0.95);
        this.flashTimer = 0.05;
        this.showMuzzleFlash();

        const stanceMult = intent.stance === 'prone' ? 0.62 : intent.stance === 'crouch' ? 0.84 : 1;
        const adsMult = 1 - 0.3 * this.adsBlend;
        const moveMult = intent.grounded ? (intent.moving ? 1.16 : 1) : 1.6;
        const kick = stanceMult * adsMult * moveMult;
        result.recoilPitch = spec.recoilPitch * kick * (0.85 + Math.random() * 0.3);
        result.recoilYaw = spec.recoilYaw * kick * (Math.random() * 2 - 1);
      } else {
        result.dryFire = true;
        this.fireTimer = 0.24;
        if (runtime.reserve > 0 && this.reloadTimer < 0) {
          this.startReload(runtime);
          result.reloadStarted = true;
        }
      }
    }

    // --- cone of fire ------------------------------------------------------
    const baseSpread = lerp(spec.spreadHip, spec.spreadAds, this.adsBlend);
    const stanceSpread = intent.stance === 'prone' ? 0.55 : intent.stance === 'crouch' ? 0.82 : 1;
    const moveSpread = intent.moving ? (intent.sprinting ? 2.3 : 1.35) : 1;
    const airSpread = intent.grounded ? 1 : 1.9;
    this.spreadDeg = baseSpread * stanceSpread * moveSpread * airSpread + this.bloom * (1 - 0.45 * this.adsBlend);

    this.updateViewModel(dt, intent.moving ? 1 : 0, intent.sprinting ? 1 : 0, this.reloadProgress);
    return result;
  }

  private startReload(runtime: WeaponRuntime): void {
    this.reloadTimer = runtime.spec.reloadTime;
    this.reloadTotal = runtime.spec.reloadTime;
  }

  private makeShot(intent: WeaponIntent, spec: WeaponSpec): ShotRequest {
    const f = intent.forward;
    // Right-handed basis around the aim direction.
    let rx = -f.z;
    let rz = f.x;
    const rl = Math.hypot(rx, rz);
    if (rl < 1e-5) {
      rx = 1;
      rz = 0;
    } else {
      rx /= rl;
      rz /= rl;
    }
    const ry = 0;
    // up = right x forward
    const ux = ry * f.z - rz * f.y;
    const uy = rz * f.x - rx * f.z;
    const uz = rx * f.y - ry * f.x;

    const angle = (this.spreadDeg * Math.PI) / 180;
    const radius = Math.sqrt(Math.random()) * angle;
    const theta = Math.random() * Math.PI * 2;
    const tanR = Math.tan(radius);
    const ox = Math.cos(theta) * tanR;
    const oy = Math.sin(theta) * tanR;

    let dx = f.x + rx * ox + ux * oy;
    let dy = f.y + ry * ox + uy * oy;
    let dz = f.z + rz * ox + uz * oy;
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len;
    dy /= len;
    dz /= len;

    return {
      origin: { ...intent.origin },
      direction: { x: dx, y: dy, z: dz },
      spec,
    };
  }

  private showMuzzleFlash(): void {
    for (const skin of SKINS) {
      const entry = this.models[skin];
      const active = skin === this.equipped.skin;
      entry.flash.visible = active;
      if (active) entry.flash.rotation.z = Math.random() * Math.PI;
    }
  }

  private updateViewModel(dt: number, moving: number, sprinting: number, reloadProgress: number): void {
    const skin = this.equipped.skin;
    for (const key of SKINS) {
      const entry = this.models[key];
      if (key !== skin) entry.flash.visible = false;
      else if (this.flashTimer <= 0) entry.flash.visible = false;
    }

    const pose = VIEW_POSES[skin];
    const ads = smoothstep(this.adsBlend);
    this.loadT += (sprinting - this.loadT) * (1 - Math.exp(-10 * dt));
    this.bobTime += dt * (moving > 0 ? (sprinting > 0 ? 11.5 : 7.4) : 1.5);
    const bobAmp = (moving > 0 ? (sprinting > 0 ? 0.013 : 0.007) : 0.0016) * (1 - 0.85 * ads);
    const bobX = Math.sin(this.bobTime) * bobAmp;
    const bobY = Math.abs(Math.cos(this.bobTime)) * bobAmp * 0.85;

    const dip = this.isReloading ? Math.sin(Math.min(1, reloadProgress) * Math.PI) : 0;
    const lower = this.loadT;

    const px = lerp(pose.hip[0], pose.ads[0], ads) + bobX * (1 - ads);
    const py = lerp(pose.hip[1], pose.ads[1], ads) + bobY - dip * 0.17 - lower * 0.06;
    const pz = lerp(pose.hip[2], pose.ads[2], ads) + this.recoilVis * 0.05;

    this.viewModel.position.set(px, py, pz);
    this.viewModel.rotation.set(
      this.recoilVis * 0.085 - dip * 0.55 - lower * 0.22,
      lerp(0.035, pose.adsYaw, ads),
      dip * 0.38 + lower * 0.28 + bobX * 0.7,
    );
  }
}
