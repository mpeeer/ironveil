import type {
  FoliageKind,
  FoliageZone,
  LightZone,
  Stance,
  StealthLevel,
  Vector3Like,
} from '../types';

/** Sight multiplier for a standing target on a clear night. */
const DARK_SIGHT_FACTOR = 0.34;
/** Sight multiplier in full overcast fog (before darkness). */
const WEATHER_MIN_FACTOR = 0.62;
/** Seconds a muzzle flash keeps the shooter lit for enemy sight. */
const FLASH_SECONDS = 0.32;
/** Sight multiplier while a muzzle flash is burning (brighter than clear daylight). */
const FLASH_SIGHT_MULTIPLIER = 1.25;
/** How strongly a lamp pool overrides ambient darkness. */
const LAMP_LIGHT_STRENGTH = 0.96;

const FOLIAGE_LABELS: Record<FoliageKind, string> = {
  bush: 'BUSH',
  wheat: 'WHEAT',
  grass: 'TALL GRASS',
  canopy: 'CANOPY',
  net: 'CAMO NET',
};

/** Stance factor per foliage type. Tall grass only hides a low silhouette. */
const FOLIAGE_FACTORS: Record<FoliageKind, Record<Stance, number>> = {
  bush: { stand: 0.56, crouch: 0.4, prone: 0.32 },
  wheat: { stand: 0.54, crouch: 0.36, prone: 0.3 },
  grass: { stand: 1, crouch: 0.58, prone: 0.44 },
  canopy: { stand: 0.8, crouch: 0.68, prone: 0.6 },
  net: { stand: 0.55, crouch: 0.44, prone: 0.38 },
};

type SightTarget = {
  id: string;
  feet: Vector3Like;
  stance: Stance;
  sprinting: boolean;
};

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** How easy a target silhouette is to see. Crouching and going prone break up the outline. */
export function stanceSightFactor(stance: Stance): number {
  return stance === 'prone' ? 0.5 : stance === 'crouch' ? 0.72 : 1;
}

/** Sun height in radians (-1..1 sine form) for an hour of the 24-hour day. */
export function sunElevation(hours: number): number {
  return Math.sin(((hours - 6) / 12) * Math.PI);
}

/**
 * 0..1 clear-sky daylight: 0 at night, about 0.5 at the horizon and 1 by mid-morning.
 * Cloud cover dims this further, matching the renderer's overcast lighting.
 */
export function ambientLightAt(hours: number, weatherCloud: number): number {
  const clearLight = clamp01((sunElevation(hours) + 0.22) / 0.64);
  return clearLight * (1 - 0.32 * clamp01(weatherCloud));
}

/** Fog and heavy cloud shrink how far an observer can resolve a silhouette. */
export function weatherSightFactor(weatherCloud: number): number {
  return lerp(1, WEATHER_MIN_FACTOR, clamp01(weatherCloud));
}

/** Local lamp exposure 0..1 from powered station lights. */
export function lampExposureAt(lights: readonly LightZone[], x: number, z: number): number {
  let best = 0;
  for (const light of lights) {
    const dist = Math.hypot(x - light.x, z - light.z);
    if (dist >= light.r) continue;
    const t = 1 - dist / light.r;
    best = Math.max(best, clamp01(t * 1.75));
  }
  return best;
}

/**
 * Foliage cover at a ground point. The effect fades in over the outer edge of
 * each zone so range changes stay smooth when a player steps behind a bush.
 */
export function foliageCoverAt(
  zones: readonly FoliageZone[],
  x: number,
  z: number,
  stance: Stance,
): { factor: number; kind: FoliageKind | null } {
  let factor = 1;
  let kind: FoliageKind | null = null;
  for (const zone of zones) {
    const dist = Math.hypot(x - zone.x, z - zone.z);
    if (dist >= zone.r) continue;
    const edge = zone.r * 0.28;
    const blend = clamp01((zone.r - dist) / Math.max(edge, 0.01));
    const base = FOLIAGE_FACTORS[zone.kind][stance];
    const applied = lerp(1, base, blend);
    if (applied < factor) {
      factor = applied;
      kind = zone.kind;
    }
  }
  return { factor, kind };
}

export interface StealthProfile {
  /** 0..1 HUD visibility (1 = standing in clear daylight; clamped during flash). */
  visibility: number;
  /** Enemy sight-range multiplier including flash. */
  sightFactor: number;
  /** Sight-range multiplier from darkness, weather, lamp pools (no stance or foliage). */
  environmentFactor: number;
  /** 0..1 effective light at the target: ambient daylight or local lamp pool. */
  lightLevel: number;
  /** 0..1 ambient daylight after cloud cover, before local lamps. */
  ambientLight: number;
  /** Local powered-lamp exposure 0..1. */
  lamp: number;
  weatherFactor: number;
  lightFactor: number;
  stanceFactor: number;
  foliageFactor: number;
  foliage: FoliageKind | null;
  flash: boolean;
  level: StealthLevel;
  label: string;
  tags: string[];
  detail: string;
}

/**
 * Owns the player's visibility model and feeds the same numbers to the HUD and
 * hostile perception, so the readout always matches what enemies can see.
 */
export class StealthSystem {
  private timeOfDay = 12;
  private weatherCloud = 0;
  private flashTimer = 0;
  private lights: readonly LightZone[] = [];

  constructor(private readonly foliageZones: readonly FoliageZone[]) {}

  /** Called once per playing frame before AI perception. */
  update(dt: number, timeOfDay: number, weatherCloud: number, lights: readonly LightZone[]): void {
    this.timeOfDay = timeOfDay;
    this.weatherCloud = clamp01(weatherCloud);
    this.lights = lights;
    this.flashTimer = Math.max(0, this.flashTimer - dt);
  }

  /** A shot lights the shooter for a brief window so muzzle flashes break concealment. */
  triggerMuzzleFlash(): void {
    this.flashTimer = FLASH_SECONDS;
  }

  reset(): void {
    this.flashTimer = 0;
  }

  get ambientLight(): number {
    return ambientLightAt(this.timeOfDay, this.weatherCloud);
  }

  get isFlashing(): boolean {
    return this.flashTimer > 0;
  }

  /**
   * Sight-range multiplier an enemy applies to a target at its current position.
   * The player also gets stance, foliage and muzzle-flash effects; squadmates only
   * get the shared darkness, weather and lamp lighting.
   */
  sightMultiplier(target: SightTarget): number {
    if (target.id !== 'player') {
      return this.environmentFactorAt(target.feet.x, target.feet.z);
    }
    return this.profileAt(target.feet.x, target.feet.z, target.stance, target.sprinting).sightFactor;
  }

  environmentFactorAt(x: number, z: number): number {
    const ambient = this.ambientLight;
    const lamp = lampExposureAt(this.lights, x, z);
    const lightLevel = Math.max(ambient, lamp * LAMP_LIGHT_STRENGTH);
    const lightFactor = lerp(DARK_SIGHT_FACTOR, 1, lightLevel);
    return lightFactor * weatherSightFactor(this.weatherCloud);
  }

  profileAt(x: number, z: number, stance: Stance, sprinting = false, inVehicle = false): StealthProfile {
    const ambient = this.ambientLight;
    const lamp = lampExposureAt(this.lights, x, z);
    const lightLevel = Math.max(ambient, lamp * LAMP_LIGHT_STRENGTH);
    const weatherFactor = weatherSightFactor(this.weatherCloud);
    const lightFactor = lerp(DARK_SIGHT_FACTOR, 1, lightLevel);
    const stanceFactor = stanceSightFactor(stance) * (sprinting ? 1.08 : 1);
    const cover = inVehicle ? { factor: 1, kind: null } : foliageCoverAt(this.foliageZones, x, z, stance);
    const environmentFactor = lightFactor * weatherFactor;
    const baseFactor = environmentFactor * stanceFactor * cover.factor;
    const flash = this.flashTimer > 0;
    const sightFactor = flash ? Math.max(baseFactor, FLASH_SIGHT_MULTIPLIER) : baseFactor;
    const visibility = clamp01(sightFactor);

    let level: StealthLevel;
    let label: string;
    if (flash) {
      level = 'flash';
      label = 'MUZZLE FLASH';
    } else if (sightFactor <= 0.4) {
      level = 'hidden';
      label = 'HIDDEN';
    } else if (sightFactor <= 0.7) {
      level = 'concealed';
      label = 'CONCEALED';
    } else {
      level = 'exposed';
      label = 'EXPOSED';
    }

    const tags: string[] = [];
    if (flash) tags.push('MUZZLE FLASH');
    if (lamp >= 0.18) tags.push('LIT');
    else if (ambient < 0.26) tags.push('NIGHT');
    else if (ambient < 0.58) tags.push('DUSK');
    else tags.push('DAYLIGHT');
    if (this.weatherCloud >= 0.25) tags.push(this.weatherCloud >= 0.6 ? 'OVERCAST' : 'HAZY');
    if (cover.kind && cover.factor < 0.94) tags.push(FOLIAGE_LABELS[cover.kind]);

    const detailParts = [
      `ENEMY SIGHT ×${sightFactor.toFixed(2)}`,
      `LIGHT ${Math.round(lightLevel * 100)}%${lamp >= 0.18 ? ` (LAMP ${Math.round(lamp * 100)}%)` : ''}`,
      `WEATHER ×${weatherFactor.toFixed(2)}`,
      `STANCE ×${stanceFactor.toFixed(2)}`,
    ];
    if (cover.kind && cover.factor < 0.99) {
      detailParts.push(`FOLIAGE ×${cover.factor.toFixed(2)} (${FOLIAGE_LABELS[cover.kind]})`);
    }
    if (flash) detailParts.push('MUZZLE FLASH');

    return {
      visibility,
      sightFactor,
      environmentFactor,
      lightLevel,
      ambientLight: ambient,
      lamp,
      weatherFactor,
      lightFactor,
      stanceFactor,
      foliageFactor: cover.factor,
      foliage: cover.kind,
      flash,
      level,
      label,
      tags,
      detail: detailParts.join(' · '),
    };
  }
}
