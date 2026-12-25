import * as THREE from 'three';
import type { Physics } from '../core/Physics';
import type { Environment } from '../world/Environment';
import { Team, type RaycastHit, type SurfaceKind, type Vector3Like } from '../types';
import type { WeaponSpec } from './Weapons';

export interface PenetrationInput {
  surface: SurfaceKind;
  thicknessMeters: number;
  impactSpeed: number;
}

export interface PenetrationOutcome {
  penetrated: boolean;
  retainedSpeed: number;
}

export type RaycastFn = (
  origin: Vector3Like,
  direction: Vector3Like,
  maxDistance: number,
) => RaycastHit | null;

/** A character the projectile system can hit. Feet is the ground contact point. */
export interface HitTarget {
  id: string;
  team: Team;
  feet: Vector3Like;
  radius: number;
  height: number;
  /** Hit-sphere layout: a soldier (three zones) or a vehicle hull. Default 'soldier'. */
  body?: 'soldier' | 'vehicle';
}

/** Hit zone for a character hit. Head hits are lethal; leg hits limit mobility. */
export type HitZone = 'head' | 'torso' | 'legs';

export type ImpactKind = 'world' | 'character' | 'prop' | 'explosion' | 'near_miss';

export interface ImpactEvent {
  kind: ImpactKind;
  position: Vector3Like;
  direction: Vector3Like;
  /** Surface normal at the strike point, when the round hit world geometry. */
  normal?: Vector3Like;
  surface: SurfaceKind | null;
  damage: number;
  targetId?: string;
  team?: Team;
  headshot?: boolean;
  zone?: HitZone;
  propId?: string;
  propDestroyed?: boolean;
  exploded?: boolean;
  /** Area damage radius for 'explosion' events (and barrel hits that explode). */
  explosionRadius?: number;
  explosionDamage?: number;
  /** M2: caliber of the round that passed near a target ('near_miss' events). */
  caliber?: string;
}

export interface ShotSpec {
  origin: Vector3Like;
  direction: Vector3Like;
  visualOrigin?: Vector3Like;
  spec: WeaponSpec;
  ownerTeam: Team;
  ownerId: string;
  targets: HitTarget[];
  /** When set, the projectile detonates on its first hit instead of penetrating. */
  explosion?: { radius: number; damage: number };
}

const DEFAULT_BARREL_RADIUS = 4.6;
const DEFAULT_BARREL_DAMAGE = 95;

interface Grenade {
  mesh: THREE.Mesh;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  fuse: number;
  spin: number;
}

const GRENADE_GRAVITY = 9.81;

interface SurfaceRule {
  /** Maximum thickness that a round at full power can pass through. */
  maxThickness: number;
  /** Fraction of speed kept after passing through a thin sheet. */
  speedFactor: number;
  puff: number;
  spark: boolean;
  solid: boolean;
}

const SURFACES: Record<SurfaceKind, SurfaceRule> = {
  terrain: { maxThickness: 0, speedFactor: 0, puff: 0xcbb994, spark: false, solid: true },
  concrete: { maxThickness: 0.3, speedFactor: 0.45, puff: 0xbdb29a, spark: false, solid: false },
  metal: { maxThickness: 0.22, speedFactor: 0.5, puff: 0xffc070, spark: true, solid: false },
  wood: { maxThickness: 0.6, speedFactor: 0.62, puff: 0x9a7a52, spark: false, solid: false },
  sandbag: { maxThickness: 0.5, speedFactor: 0.45, puff: 0xb3a486, spark: false, solid: false },
  hesco: { maxThickness: 1.0, speedFactor: 0.38, puff: 0xb3a486, spark: false, solid: false },
  rock: { maxThickness: 0, speedFactor: 0, puff: 0xb0a999, spark: false, solid: true },
  foliage: { maxThickness: 1.6, speedFactor: 0.8, puff: 0x8fae6a, spark: false, solid: false },
  drum: { maxThickness: 0.7, speedFactor: 0.45, puff: 0xffb060, spark: true, solid: false },
  // Thin breakaway objects: rounds punch through with little speed loss.
  glass: { maxThickness: 0.1, speedFactor: 0.92, puff: 0xdff2f8, spark: false, solid: false },
  fabric: { maxThickness: 0.15, speedFactor: 0.97, puff: 0xc7b58e, spark: false, solid: false },
};

const GRAVITY = 9.81;
const PROBE_LENGTH = 2.4;
const MIN_PENETRATION_SPEED = 140;
/** Rounds closer than this to a soldier count as a suppressing near miss. */
const NEAR_MISS_RADIUS = 3.0;

/** Shortest distance from point P to segment A-B. */
export function pointSegmentDistance(px: number, py: number, pz: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const len2 = abx * abx + aby * aby + abz * abz;
  let t = len2 > 1e-9 ? ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + abx * t), py - (ay + aby * t), pz - (az + abz * t));
}

interface Projectile {
  id: number;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  damage: number;
  ownerTeam: Team;
  ownerId: string;
  targets: HitTarget[];
  penLeft: number;
  life: number;
  offset: THREE.Vector3;
  trail: THREE.Line;
  trailPositions: Float32Array;
  color: number;
  explosion: { radius: number; damage: number } | null;
  start: THREE.Vector3;
  falloff: { start: number; end: number; min: number } | null;
  /** M2: caliber label for suppression and the list of targets already near-missed. */
  caliber: string;
  nearMissed: Set<string>;
}

interface TracerFx {
  line: THREE.Line;
  positions: Float32Array;
  material: THREE.LineBasicMaterial;
  life: number;
  maxLife: number;
}

interface PuffFx {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  life: number;
  maxLife: number;
  grow: number;
}

interface SphereSpec {
  offsetY: number;
  radius: number;
  zone: HitZone;
}

/** Leg hits deal reduced damage; head hits keep the long-standing multiplier. */
const LEG_DAMAGE_MULT = 0.8;
const HEAD_DAMAGE_MULT = 2.1;

function sphereHitT(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
): number {
  const mx = ox - cx;
  const my = oy - cy;
  const mz = oz - cz;
  const b = mx * dx + my * dy + mz * dz;
  const c = mx * mx + my * my + mz * mz - radius * radius;
  if (c > 0 && b > 0) return -1;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc);
  if (t < 0) return c <= 0 ? 0 : -1;
  return t;
}

/**
 * Projectile ballistics.
 *
 * Each round is a small ballistic body stepped every frame: gravity pulls it down
 * while a swept physics ray finds the nearest world hit and analytic spheres test
 * characters. Collider metadata drives surface effects and penetration, and
 * destructible props take damage. Visuals (tracers, impact puffs) live in one
 * scene group owned by this system.
 */
export class BallisticsSystem {
  private readonly group = new THREE.Group();
  private readonly projectiles: Projectile[] = [];
  private readonly tracers: TracerFx[] = [];
  private readonly puffs: PuffFx[] = [];
  private readonly grenades: Grenade[] = [];
  private readonly grenadeGeometry = new THREE.IcosahedronGeometry(0.075, 0);
  private readonly grenadeMaterial = new THREE.MeshStandardMaterial({ color: 0x3f4636, roughness: 0.7, metalness: 0.25, flatShading: true });

  private nextId = 1;
  private puffCursor = 0;
  private readonly tmpColor = new THREE.Color();

  constructor(
    scene: THREE.Scene,
    private readonly physics: Physics,
    private readonly environment: Environment,
  ) {
    this.group.name = 'ballistics-fx';
    scene.add(this.group);

    // Pre-create a small pool of soft impact sprites so combat allocates nothing mid-fight.
    const texture = makePuffTexture();
    for (let i = 0; i < 28; i++) {
      const material = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        opacity: 0,
        fog: false,
      });
      const sprite = new THREE.Sprite(material);
      sprite.visible = false;
      sprite.renderOrder = 5;
      this.group.add(sprite);
      this.puffs.push({ sprite, material, life: 0, maxLife: 0.2, grow: 1 });
    }
  }

  get activeProjectiles(): number {
    return this.projectiles.length;
  }

  get activeTracers(): number {
    return this.tracers.length;
  }

  get activeGrenades(): number {
    return this.grenades.length;
  }

  /** Throws a hand grenade. It bounces on terrain and explodes when the fuse ends. */
  throwGrenade(origin: Vector3Like, velocity: Vector3Like, fuse = 2.6): void {
    const mesh = new THREE.Mesh(this.grenadeGeometry, this.grenadeMaterial);
    mesh.position.set(origin.x, origin.y, origin.z);
    this.group.add(mesh);
    this.grenades.push({
      mesh,
      position: new THREE.Vector3(origin.x, origin.y, origin.z),
      velocity: new THREE.Vector3(velocity.x, velocity.y, velocity.z),
      fuse,
      spin: 4 + Math.random() * 4,
    });
  }

  static penetrationFactor(input: PenetrationInput): PenetrationOutcome {
    const rule = SURFACES[input.surface];
    if (!rule || rule.solid || rule.maxThickness <= 0 || input.impactSpeed < MIN_PENETRATION_SPEED) {
      return { penetrated: false, retainedSpeed: 0 };
    }
    if (input.thicknessMeters > rule.maxThickness) return { penetrated: false, retainedSpeed: 0 };
    const thicknessLoss = 1 - 0.5 * (input.thicknessMeters / rule.maxThickness);
    const retainedSpeed = input.impactSpeed * rule.speedFactor * thicknessLoss;
    return retainedSpeed > 60
      ? { penetrated: true, retainedSpeed }
      : { penetrated: false, retainedSpeed: 0 };
  }

  /** Launches a player round. The projectile is simulated in step(). */
  fire(shot: ShotSpec): void {
    const len = Math.hypot(shot.direction.x, shot.direction.y, shot.direction.z);
    if (len < 1e-5) return;
    const dx = shot.direction.x / len;
    const dy = shot.direction.y / len;
    const dz = shot.direction.z / len;

    const color = shot.ownerTeam === Team.Player ? 0xffdf9e : 0xff9c68;
    const trailPositions = new Float32Array(6);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
    const material = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const trail = new THREE.Line(geometry, material);
    trail.frustumCulled = false;
    this.group.add(trail);

    const visual = shot.visualOrigin ?? shot.origin;
    const offset = new THREE.Vector3(visual.x - shot.origin.x, visual.y - shot.origin.y, visual.z - shot.origin.z);

    const projectile: Projectile = {
      id: this.nextId++,
      position: new THREE.Vector3(shot.origin.x, shot.origin.y, shot.origin.z),
      velocity: new THREE.Vector3(dx * shot.spec.muzzleVelocity, dy * shot.spec.muzzleVelocity, dz * shot.spec.muzzleVelocity),
      damage: shot.spec.damage,
      ownerTeam: shot.ownerTeam,
      ownerId: shot.ownerId,
      targets: shot.targets,
      penLeft: shot.explosion ? 0 : 1,
      life: 2.6,
      offset,
      trail,
      trailPositions,
      color: shot.explosion ? 0xffb066 : color,
      caliber: shot.spec.caliber,
      nearMissed: new Set<string>(),
      explosion: shot.explosion ?? null,
      start: new THREE.Vector3(shot.origin.x, shot.origin.y, shot.origin.z),
      falloff:
        shot.spec.falloffStart !== undefined && shot.spec.falloffEnd !== undefined
          ? { start: shot.spec.falloffStart, end: shot.spec.falloffEnd, min: shot.spec.falloffMin ?? 1 }
          : null,
    };
    this.writeTrail(projectile, projectile.position.x, projectile.position.y, projectile.position.z);
    this.projectiles.push(projectile);
  }

  /** Adds a short-lived straight tracer, for example for AI gunfire. */
  spawnTracer(from: Vector3Like, to: Vector3Like, color = 0xff9c68, life = 0.09): void {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.05) return;

    let ex = to.x;
    let ey = to.y;
    let ez = to.z;
    const hit = this.physics.castRay(from, { x: dx, y: dy, z: dz }, dist);
    if (hit && hit.distance < dist) {
      const t = hit.distance / dist;
      ex = from.x + dx * t;
      ey = from.y + dy * t;
      ez = from.z + dz * t;
    }

    const positions = new Float32Array([from.x, from.y, from.z, ex, ey, ez]);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const line = new THREE.Line(geometry, material);
    line.frustumCulled = false;
    this.group.add(line);
    this.tracers.push({ line, positions, material, life, maxLife: life });
  }

  /** Small ground dust puff behind moving vehicles. */
  spawnDust(position: Vector3Like, color = 0xc2b294, size = 0.55): void {
    this.spawnPuff(position, color, size, 0.5, 2.3);
  }

  /** Draws a larger effect for barrel explosions. */
  spawnExplosion(position: Vector3Like): void {
    for (let i = 0; i < 5; i++) {
      const jitter = i === 0 ? 0 : 0.7;
      this.spawnPuff(
        {
          x: position.x + (Math.random() - 0.5) * jitter * 2,
          y: position.y + 0.3 + Math.random() * 0.7,
          z: position.z + (Math.random() - 0.5) * jitter * 2,
        },
        i % 2 === 0 ? 0xffb055 : 0x8a8073,
        1.9,
        0.55,
        2.6,
      );
    }
  }

  /**
   * Advances all projectiles, tracers and puffs, and reports impacts through the callback.
   * Projectile impacts are also reported as events when they hit props/characters.
   */
  step(dt: number, onImpact: (event: ImpactEvent) => void): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.removeProjectile(i);
        continue;
      }

      p.velocity.y -= GRAVITY * dt;
      const sx = p.position.x;
      const sy = p.position.y;
      const sz = p.position.z;
      const nx = sx + p.velocity.x * dt;
      const ny = sy + p.velocity.y * dt;
      const nz = sz + p.velocity.z * dt;
      const segX = nx - sx;
      const segY = ny - sy;
      const segZ = nz - sz;
      const segLen = Math.hypot(segX, segY, segZ);
      if (segLen < 1e-5) continue;

      // --- world hit -------------------------------------------------------
      const worldHit = this.physics.castRay({ x: sx, y: sy, z: sz }, { x: segX, y: segY, z: segZ }, segLen);
      let worldT = 2;
      let worldPoint: Vector3Like | null = null;
      if (worldHit && segLen > 1e-5) {
        worldT = worldHit.distance / segLen;
        if (worldT <= 1.001) {
          const tc = Math.min(1, worldT);
          worldPoint = { x: sx + segX * tc, y: sy + segY * tc, z: sz + segZ * tc };
        }
      }

      // --- character hits --------------------------------------------------
      let charT = 2;
      let charTarget: HitTarget | null = null;
      let charZone: HitZone = 'torso';
      let charPoint: Vector3Like | null = null;
      for (const target of p.targets) {
        if (target.team === p.ownerTeam) continue;
        const spheres = targetSpheres(target);
        for (const sphere of spheres) {
          const t = sphereHitT(sx, sy, sz, segX, segY, segZ, target.feet.x, target.feet.y + sphere.offsetY, target.feet.z, sphere.radius);
          if (t < 0 || t > 1 || t >= charT) continue;
          charT = t;
          charTarget = target;
          charZone = sphere.zone;
          charPoint = { x: sx + segX * t, y: sy + segY * t, z: sz + segZ * t };
        }
      }

      // --- near misses (M2 suppression): opposing targets close to the bullet path ---
      for (const target of p.targets) {
        if (target.team === p.ownerTeam) continue;
        if (charTarget && charTarget.id === target.id) continue;
        if (p.nearMissed.has(target.id)) continue;
        const cx = target.feet.x;
        const cy = target.feet.y + 1.0;
        const cz = target.feet.z;
        const dist = pointSegmentDistance(cx, cy, cz, sx, sy, sz, nx, ny, nz);
        if (dist <= NEAR_MISS_RADIUS) {
          p.nearMissed.add(target.id);
          onImpact({
            kind: 'near_miss',
            position: { x: cx, y: cy, z: cz },
            direction: { x: p.velocity.x, y: p.velocity.y, z: p.velocity.z },
            surface: null,
            damage: 0,
            targetId: target.id,
            team: target.team,
            caliber: p.caliber,
          });
        }
      }

      // --- explosive projectiles (tank shells): detonate on the first hit ------
      if (p.explosion) {
        const charFirst = charTarget !== null && charPoint !== null && charT <= worldT;
        const point = charFirst ? charPoint : worldPoint;
        if (point) {
          this.spawnExplosion(point);
          onImpact({
            kind: 'explosion',
            position: { x: point.x, y: point.y, z: point.z },
            direction: { x: p.velocity.x, y: p.velocity.y, z: p.velocity.z },
            surface: charFirst ? null : (worldHit?.metadata?.surface ?? 'terrain'),
            damage: p.damage,
            explosionRadius: p.explosion.radius,
            explosionDamage: p.explosion.damage,
          });
          this.removeProjectile(i);
          continue;
        }
      }

      if (charTarget && charPoint && charT <= worldT) {
        const charDist = Math.hypot(charPoint.x - p.start.x, charPoint.y - p.start.y, charPoint.z - p.start.z);
        const baseDamage = p.damage * this.falloffFactor(p, charDist);
        const damage = charZone === 'head' ? baseDamage * HEAD_DAMAGE_MULT : charZone === 'legs' ? baseDamage * LEG_DAMAGE_MULT : baseDamage;
        onImpact({
          kind: 'character',
          position: charPoint,
          direction: { x: p.velocity.x, y: p.velocity.y, z: p.velocity.z },
          surface: null,
          damage,
          targetId: charTarget.id,
          team: charTarget.team,
          headshot: charZone === 'head',
          zone: charZone,
        });
        const headHit = charZone === 'head';
        this.spawnPuff(charPoint, 0xb44a3a, headHit ? 0.58 : 0.45, headHit ? 0.28 : 0.22, headHit ? 1.9 : 1.7);
        this.removeProjectile(i);
        continue;
      }

      if (worldPoint && worldHit) {
        const meta = worldHit.metadata;
        const surface: SurfaceKind = meta?.surface ?? 'terrain';
        const rule = SURFACES[surface];
        const dir = { x: p.velocity.x / (p.velocity.length() || 1), y: p.velocity.y / (p.velocity.length() || 1), z: p.velocity.z / (p.velocity.length() || 1) };
        const speed = p.velocity.length();
        const propId = meta?.propId ?? null;
        const prop = propId ? this.environment.getProp(propId) : null;
        const isProp = meta?.kind === 'prop' && prop !== null && !prop.destroyed;

        let exploded = false;
        let propDestroyed = false;
        if (isProp && prop && propId) {
          const propDist = Math.hypot(worldPoint.x - p.start.x, worldPoint.y - p.start.y, worldPoint.z - p.start.z);
          const propDamage = p.damage * this.falloffFactor(p, propDist) * 0.9;
          propDestroyed = this.environment.damageProp(propId, propDamage);
          exploded = propDestroyed && prop.kind === 'barrel';
          onImpact({
            kind: 'prop',
            position: worldPoint,
            direction: dir,
            normal: { x: worldHit.normal.x, y: worldHit.normal.y, z: worldHit.normal.z },
            surface,
            damage: propDamage,
            propId,
            propDestroyed,
            exploded,
            explosionRadius: exploded ? DEFAULT_BARREL_RADIUS : undefined,
            explosionDamage: exploded ? DEFAULT_BARREL_DAMAGE : undefined,
          });
          if (exploded) {
            this.spawnExplosion(prop.position);
            this.removeProjectile(i);
            continue;
          }
        }

        // --- penetration attempt ------------------------------------------
        if (!exploded && p.penLeft > 0 && !rule.solid) {
          const thickness = this.measureThickness(worldPoint, dir, worldHit.colliderHandle);
          const outcome = BallisticsSystem.penetrationFactor({
            surface,
            thicknessMeters: thickness,
            impactSpeed: speed,
          });
          if (outcome.penetrated) {
            p.penLeft--;
            const scale = outcome.retainedSpeed / (speed || 1);
            p.velocity.multiplyScalar(scale);
            p.damage *= 0.68;
            const advance = Math.max(0.05, thickness + 0.08);
            p.position.set(worldPoint.x + dir.x * advance, worldPoint.y + dir.y * advance, worldPoint.z + dir.z * advance);
            this.spawnPuff(worldPoint, rule.puff, 0.35, 0.18, 1.6);
            this.writeTrail(p, p.position.x, p.position.y, p.position.z);
            continue;
          }
        }

        if (!isProp) {
          onImpact({
            kind: 'world',
            position: worldPoint,
            direction: dir,
            surface,
            damage: 0,
          });
        }
        this.spawnPuff(worldPoint, rule.puff, rule.spark ? 0.34 : 0.46, rule.spark ? 0.14 : 0.24, rule.spark ? 2.1 : 1.7);
        this.removeProjectile(i);
        continue;
      }

      // No hit: advance freely.
      p.position.set(nx, ny, nz);
      this.writeTrail(p, nx, ny, nz);
    }

    // --- grenades -----------------------------------------------------------
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.fuse -= dt;
      if (g.fuse <= 0) {
        const pos = { x: g.position.x, y: g.position.y + 0.12, z: g.position.z };
        this.spawnExplosion(pos);
        onImpact({
          kind: 'explosion',
          position: pos,
          direction: { x: 0, y: 1, z: 0 },
          surface: null,
          damage: 0,
          explosionRadius: 6,
          explosionDamage: 115,
        });
        this.group.remove(g.mesh);
        this.grenades.splice(i, 1);
        continue;
      }

      g.velocity.y -= GRENADE_GRAVITY * dt;
      const nx = g.position.x + g.velocity.x * dt;
      const ny = g.position.y + g.velocity.y * dt;
      const nz = g.position.z + g.velocity.z * dt;

      // Walls: stop and drop when the grenade runs into solid geometry.
      const moveX = nx - g.position.x;
      const moveY = ny - g.position.y;
      const moveZ = nz - g.position.z;
      const moveLen = Math.hypot(moveX, moveY, moveZ);
      let hitWall = false;
      if (moveLen > 1e-5) {
        const wall = this.physics.castRay({ x: g.position.x, y: ny + 0.06, z: g.position.z }, { x: moveX, y: 0, z: moveZ }, Math.hypot(moveX, moveZ) + 0.3);
        if (wall) {
          g.velocity.x *= -0.25;
          g.velocity.z *= -0.25;
          hitWall = true;
        }
      }

      const ground = this.environment.heightAt(nx, nz) + 0.075;
      if (hitWall) {
        g.position.y = ny;
      } else {
        g.position.set(nx, ny, nz);
      }

      if (g.position.y <= ground) {
        g.position.y = ground;
        if (g.velocity.y < 0) g.velocity.y = -g.velocity.y * 0.3;
        if (Math.abs(g.velocity.y) < 1.1) g.velocity.y = 0;
        g.velocity.x *= 0.62;
        g.velocity.z *= 0.62;
        if (Math.hypot(g.velocity.x, g.velocity.z) < 0.25) {
          g.velocity.x = 0;
          g.velocity.z = 0;
        }
      }

      g.mesh.position.copy(g.position);
      g.mesh.rotation.x += g.spin * dt;
      g.mesh.rotation.z += g.spin * 0.6 * dt;
    }

    // --- tracers ------------------------------------------------------------
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const fx = this.tracers[i];
      fx.life -= dt;
      if (fx.life <= 0) {
        this.group.remove(fx.line);
        fx.line.geometry.dispose();
        fx.material.dispose();
        this.tracers.splice(i, 1);
        continue;
      }
      fx.material.opacity = (fx.life / fx.maxLife) * 0.85;
    }

    // --- puffs --------------------------------------------------------------
    for (const puff of this.puffs) {
      if (puff.life <= 0) continue;
      puff.life -= dt;
      if (puff.life <= 0) {
        puff.sprite.visible = false;
        puff.material.opacity = 0;
        continue;
      }
      const k = 1 - puff.life / puff.maxLife;
      const scale = puff.grow * (0.45 + k * 1.15);
      puff.sprite.scale.setScalar(scale);
      puff.material.opacity = (1 - k) * 0.8;
    }
  }

  private measureThickness(point: Vector3Like, dir: Vector3Like, hitHandle: number): number {
    const probeOrigin = {
      x: point.x + dir.x * PROBE_LENGTH,
      y: point.y + dir.y * PROBE_LENGTH,
      z: point.z + dir.z * PROBE_LENGTH,
    };
    const back = this.physics.castRay(probeOrigin, { x: -dir.x, y: -dir.y, z: -dir.z }, PROBE_LENGTH);
    if (!back || back.colliderHandle !== hitHandle) return 0.04;
    return Math.max(0.02, PROBE_LENGTH - back.distance);
  }

  /** Damage multiplier for the distance a round has travelled: full power, then linear drop. */
  private falloffFactor(p: Projectile, distance: number): number {
    const f = p.falloff;
    if (!f || f.end <= f.start) return 1;
    if (distance <= f.start) return 1;
    if (distance >= f.end) return f.min;
    return 1 + (f.min - 1) * ((distance - f.start) / (f.end - f.start));
  }

  private writeTrail(p: Projectile, headX: number, headY: number, headZ: number): void {
    // A short additive streak behind the round, shifted by the muzzle-to-camera offset.
    const speed = p.velocity.length() || 1;
    const trailLength = 3.4;
    const ux = p.velocity.x / speed;
    const uy = p.velocity.y / speed;
    const uz = p.velocity.z / speed;
    const arr = p.trailPositions;
    arr[0] = headX + p.offset.x - ux * trailLength;
    arr[1] = headY + p.offset.y - uy * trailLength;
    arr[2] = headZ + p.offset.z - uz * trailLength;
    arr[3] = headX + p.offset.x;
    arr[4] = headY + p.offset.y;
    arr[5] = headZ + p.offset.z;
    const attr = p.trail.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;
  }

  private spawnPuff(position: Vector3Like, color: number, size: number, life: number, grow: number): void {
    if (this.puffs.length === 0) return;
    const puff = this.puffs[this.puffCursor % this.puffs.length];
    this.puffCursor++;
    puff.sprite.position.set(position.x, position.y, position.z);
    puff.material.color.copy(this.tmpColor.setHex(color));
    puff.material.opacity = 0.8;
    puff.sprite.scale.setScalar(size);
    puff.sprite.visible = true;
    puff.life = life;
    puff.maxLife = life;
    puff.grow = grow;
  }

  private removeProjectile(index: number): void {
    const p = this.projectiles[index];
    if (!p) return;
    this.group.remove(p.trail);
    p.trail.geometry.dispose();
    (p.trail.material as THREE.Material).dispose();
    this.projectiles.splice(index, 1);
  }

  clear(): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) this.removeProjectile(i);
    for (const g of this.grenades) this.group.remove(g.mesh);
    this.grenades.length = 0;
    for (const fx of this.tracers) {
      this.group.remove(fx.line);
      fx.line.geometry.dispose();
      fx.material.dispose();
    }
    this.tracers.length = 0;
    for (const puff of this.puffs) {
      puff.life = 0;
      puff.maxLife = 0;
      puff.sprite.visible = false;
      puff.material.opacity = 0;
    }
  }
}

/**
 * Three stacked hit spheres: legs (lower), torso (middle) and head (top).
 * Soldiers use zones that meet near the hip line and the shoulder line of the model;
 * vehicles keep the wider hull layout.
 */
function targetSpheres(target: HitTarget): SphereSpec[] {
  const r = target.radius;
  const h = target.height;
  if (target.body === 'vehicle') {
    return [
      { offsetY: Math.min(0.5, h * 0.3), radius: r * 0.9, zone: 'legs' },
      { offsetY: h * 0.56, radius: r, zone: 'torso' },
      { offsetY: h - r * 0.55 - 0.02, radius: r * 0.55, zone: 'head' },
    ];
  }
  return [
    { offsetY: Math.min(0.5, h * 0.24), radius: r * 0.82, zone: 'legs' },
    { offsetY: h * 0.62, radius: r * 0.95, zone: 'torso' },
    { offsetY: h - 0.18, radius: r * 0.46, zone: 'head' },
  ];
}

function makePuffTexture(): THREE.Texture {
  const size = 48;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.72)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
