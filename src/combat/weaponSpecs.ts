import type { Stance, Vector3Like } from '../types';

export type FireMode = 'auto' | 'burst' | 'semi';
export type WeaponSkin = 'rifle' | 'smg' | 'lmg' | 'sniper' | 'pistol';
export type ReloadCue = 'mag-out' | 'mag-in' | 'bolt';
export type WeaponSoundKind = WeaponSkin;

export interface WeaponSpec {
  id: string;
  name: string;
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
  /** Optional handling profile. Player weapons set these; vehicle guns use defaults. */
  role?: string;
  /** Rounds fired by one trigger press in burst mode. */
  burstCount?: number;
  /** Full damage inside falloffStart, then a linear drop to falloffMin at falloffEnd. */
  falloffStart?: number;
  falloffEnd?: number;
  falloffMin?: number;
  /** Extra pitch multiplier added for each following round in a burst. */
  recoilClimb?: number;
  /** Hip-fire spread multiplier while moving. */
  moveSpread?: number;
  /** Extra spread added per shot and the cap it reaches. */
  bloomPerShot?: number;
  bloomMax?: number;
  /** Time in seconds to bring the weapon up after a switch. */
  equipTime?: number;
}

/**
 * Weapon roster. Each weapon owns a clear job:
 * MK18 all-round carbine, MP5 fast close-quarter SMG with 3-round burst,
 * M249 support gun that settles when prone, M40 scoped marksman rifle,
 * M9 quick-draw sidearm.
 */
export const WEAPON_SPECS: readonly WeaponSpec[] = Object.freeze([
  {
    id: 'mk18',
    name: 'MK18 CARBINE',
    shortName: 'MK18',
    caliber: '5.56',
    skin: 'rifle',
    role: 'ASSAULT CARBINE',
    magazineSize: 30,
    // SEMI stays at index 1 so saves made before the selector rework keep their mode.
    fireModes: ['auto', 'semi', 'burst'],
    burstCount: 3,
    damage: 32,
    falloffStart: 34,
    falloffEnd: 72,
    falloffMin: 0.7,
    roundsPerMinute: 700,
    muzzleVelocity: 340,
    noiseRadius: 95,
    recoilPitch: 0.0105,
    recoilYaw: 0.0042,
    recoilClimb: 0.16,
    spreadHip: 1.45,
    spreadAds: 0.14,
    moveSpread: 1.3,
    bloomPerShot: 0.15,
    bloomMax: 1.5,
    adsFov: 50,
    adsTime: 0.19,
    equipTime: 0.32,
    reloadTime: 2.1,
    reserveAmmo: 150,
  },
  {
    id: 'mp5',
    name: 'MP5 SUBMACHINE GUN',
    shortName: 'MP5',
    caliber: '9 MM',
    skin: 'smg',
    role: 'CLOSE-QUARTER SMG',
    magazineSize: 30,
    fireModes: ['auto', 'burst', 'semi'],
    burstCount: 3,
    damage: 23,
    falloffStart: 18,
    falloffEnd: 46,
    falloffMin: 0.55,
    roundsPerMinute: 840,
    muzzleVelocity: 240,
    noiseRadius: 72,
    recoilPitch: 0.006,
    recoilYaw: 0.003,
    recoilClimb: 0.09,
    spreadHip: 1.2,
    spreadAds: 0.24,
    moveSpread: 1.08,
    bloomPerShot: 0.11,
    bloomMax: 1.2,
    adsFov: 58,
    adsTime: 0.14,
    equipTime: 0.27,
    reloadTime: 1.7,
    reserveAmmo: 150,
  },
  {
    id: 'm249',
    name: 'M249 LIGHT MACHINE GUN',
    shortName: 'M249',
    caliber: '5.56 BELT',
    skin: 'lmg',
    role: 'SUPPORT MACHINE GUN',
    magazineSize: 100,
    fireModes: ['auto', 'semi'],
    damage: 35,
    falloffStart: 40,
    falloffEnd: 88,
    falloffMin: 0.75,
    roundsPerMinute: 760,
    muzzleVelocity: 360,
    noiseRadius: 120,
    recoilPitch: 0.0135,
    recoilYaw: 0.0062,
    recoilClimb: 0.13,
    spreadHip: 2.5,
    spreadAds: 0.32,
    moveSpread: 1.55,
    bloomPerShot: 0.14,
    bloomMax: 1.8,
    adsFov: 56,
    adsTime: 0.36,
    equipTime: 0.46,
    reloadTime: 4.1,
    reserveAmmo: 200,
  },
  {
    id: 'm40',
    name: 'M40 MARKSMAN RIFLE',
    shortName: 'M40',
    caliber: '7.62',
    skin: 'sniper',
    role: 'SCOPED MARKSMAN RIFLE',
    magazineSize: 5,
    fireModes: ['semi'],
    damage: 98,
    falloffStart: 140,
    falloffEnd: 260,
    falloffMin: 0.9,
    roundsPerMinute: 42,
    muzzleVelocity: 470,
    noiseRadius: 130,
    recoilPitch: 0.044,
    recoilYaw: 0.011,
    recoilClimb: 0,
    spreadHip: 3.1,
    spreadAds: 0.02,
    moveSpread: 1.9,
    bloomPerShot: 0.5,
    bloomMax: 2,
    adsFov: 24,
    adsTime: 0.3,
    equipTime: 0.42,
    reloadTime: 3.0,
    reserveAmmo: 30,
  },
  {
    id: 'm9',
    name: 'M9 SIDEARM',
    shortName: 'M9',
    caliber: '9 MM',
    skin: 'pistol',
    role: 'SIDEARM',
    magazineSize: 15,
    fireModes: ['semi'],
    damage: 26,
    falloffStart: 16,
    falloffEnd: 42,
    falloffMin: 0.5,
    roundsPerMinute: 400,
    muzzleVelocity: 200,
    noiseRadius: 70,
    recoilPitch: 0.0155,
    recoilYaw: 0.0055,
    recoilClimb: 0.12,
    spreadHip: 1.0,
    spreadAds: 0.26,
    moveSpread: 1.1,
    bloomPerShot: 0.3,
    bloomMax: 1.5,
    adsFov: 66,
    adsTime: 0.11,
    equipTime: 0.2,
    reloadTime: 1.55,
    reserveAmmo: 45,
  },
]);

/** Share of each recoil kick that settles back toward the point of aim, and its decay rate (1/s). */
export const RECOIL_RECOVERY = 0.65;
export const RECOIL_RECOVERY_RATE = 9;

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
  /** M3: hold with aim to steady sway, bloom recovery and the cone of fire. */
  steadyHeld?: boolean;
  reloadPressed: boolean;
  /** M2: cone-of-fire multiplier from wounds, suppression, stamina and load (1 = default). */
  spreadMod?: number;
  /** M2: reload time multiplier from wounds, suppression and stamina (1 = default). */
  reloadMod?: number;
  fireModePressed: boolean;
  switchTo: number | null;
  stance: Stance;
  sprinting: boolean;
  moving: boolean;
  grounded: boolean;
  /** Extra inputs used for view-model sway and bob. Optional for old callers. */
  lookX?: number;
  lookY?: number;
  speed?: number;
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
  /** Sounds to play at reload stages. */
  cues: ReloadCue[];
  /** Pitch kick for the view model each frame (radians), true for camera kick. */
}

export interface InventoryWeaponView {
  slot: number;
  id: string;
  name: string;
  shortName: string;
  caliber: string;
  role: string;
  fireMode: string;
  magazineSize: number;
  ammoInMag: number;
  reserve: number;
  equipped: boolean;
}

export interface WeaponRuntime {
  spec: WeaponSpec;
  ammoInMag: number;
  reserve: number;
  fireModeIndex: number;
}

/** M2 save hook: per-slot magazine, reserve, fire mode and equipped slot. */
export interface WeaponSaveState {
  equippedSlot: number;
  slots: Array<{
    id: string;
    ammoInMag: number;
    reserve: number;
    fireModeIndex: number;
  }>;
}

/** View-model placement: hip position/rotation and the ADS distance from the eye. */
export interface ViewProfile {
  hip: [number, number, number];
  hipRot: [number, number, number];
  /** Camera-space z of the gun origin when aiming; puts the eye just behind the sight, not the stock. */
  adsZ: number;
  reloadAmp: number;
}

export const VIEW_PROFILES: Record<WeaponSkin, ViewProfile> = {
  rifle: { hip: [0.135, -0.145, -0.36], hipRot: [0.015, 0.09, -0.03], adsZ: -0.1, reloadAmp: 1 },
  smg: { hip: [0.125, -0.135, -0.32], hipRot: [0.015, 0.09, -0.03], adsZ: -0.12, reloadAmp: 1 },
  lmg: { hip: [0.16, -0.175, -0.4], hipRot: [0.02, 0.085, -0.04], adsZ: -0.14, reloadAmp: 0.7 },
  sniper: { hip: [0.14, -0.155, -0.36], hipRot: [0.015, 0.075, -0.03], adsZ: -0.24, reloadAmp: 0.6 },
  pistol: { hip: [0.115, -0.11, -0.3], hipRot: [0.02, 0.06, -0.02], adsZ: -0.36, reloadAmp: 0.9 },
};

export const SKINS: readonly WeaponSkin[] = ['rifle', 'smg', 'lmg', 'sniper', 'pistol'];

export function weaponFireModeLabel(mode: FireMode, spec: WeaponSpec): string {
  if (mode === 'burst') return `${spec.burstCount ?? 3}-RD BURST`;
  return mode === 'auto' ? 'AUTO' : 'SEMI';
}
