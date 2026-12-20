import RAPIER from '@dimforge/rapier3d-compat';
import type {
  CharacterMoveResult,
  ColliderMetadata,
  RaycastHit,
  SurfaceKind,
  Vector3Like,
} from '../types';

export interface StaticBodyOptions {
  rotationY?: number;
  friction?: number;
  surface?: SurfaceKind;
  kind?: ColliderMetadata['kind'];
  propId?: string;
}

export interface CharacterOptions {
  radius?: number;
  height?: number;
}

interface CharacterConfig {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  controller: RAPIER.KinematicCharacterController;
  radius: number;
  height: number;
}

const UP = { x: 0, y: 1, z: 0 };

function yawQuaternion(rotationY: number): { x: number; y: number; z: number; w: number } {
  const half = rotationY * 0.5;
  return { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) };
}

/**
 * Thin wrapper around Rapier 3D.
 * - Static colliders represent terrain, structures and cover.
 * - A kinematic capsule + character controller handles deliberate on-foot movement.
 * - Spatial raycasts carry gameplay metadata (surface, prop id) for later ballistics.
 */
export class Physics {
  private world: RAPIER.World | null = null;
  private readonly colliders = new Map<number, RAPIER.Collider>();
  private readonly metadata = new Map<number, ColliderMetadata>();
  private character: CharacterController | null = null;

  async init(): Promise<void> {
    if (this.world) return;
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  }

  private requireWorld(): RAPIER.World {
    if (!this.world) throw new Error('Physics.init() must finish before using physics.');
    return this.world;
  }

  private register(collider: RAPIER.Collider, meta: ColliderMetadata): number {
    this.colliders.set(collider.handle, collider);
    this.metadata.set(collider.handle, meta);
    return collider.handle;
  }

  createStaticTrimesh(
    vertices: Float32Array,
    indices: Uint32Array,
    surface: SurfaceKind = 'terrain',
    friction = 1,
  ): number {
    const world = this.requireWorld();
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const desc = RAPIER.ColliderDesc.trimesh(vertices, indices).setFriction(friction);
    const collider = world.createCollider(desc, body);
    return this.register(collider, { kind: 'terrain', surface });
  }

  createStaticBox(center: Vector3Like, halfExtents: Vector3Like, options: StaticBodyOptions = {}): number {
    const world = this.requireWorld();
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(center.x, center.y, center.z));
    const desc = RAPIER.ColliderDesc.cuboid(halfExtents.x, halfExtents.y, halfExtents.z)
      .setFriction(options.friction ?? 0.85);
    if (options.rotationY) desc.setRotation(yawQuaternion(options.rotationY));
    const collider = world.createCollider(desc, body);
    return this.register(collider, {
      kind: options.kind ?? 'structure',
      surface: options.surface ?? 'concrete',
      propId: options.propId,
    });
  }

  createStaticCylinder(
    center: Vector3Like,
    radius: number,
    halfHeight: number,
    options: StaticBodyOptions = {},
  ): number {
    const world = this.requireWorld();
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(center.x, center.y, center.z));
    const desc = RAPIER.ColliderDesc.cylinder(halfHeight, radius).setFriction(options.friction ?? 0.9);
    const collider = world.createCollider(desc, body);
    return this.register(collider, {
      kind: options.kind ?? 'structure',
      surface: options.surface ?? 'wood',
      propId: options.propId,
    });
  }

  createStaticBall(center: Vector3Like, radius: number, options: StaticBodyOptions = {}): number {
    const world = this.requireWorld();
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(center.x, center.y, center.z));
    const desc = RAPIER.ColliderDesc.ball(radius).setFriction(options.friction ?? 0.95);
    const collider = world.createCollider(desc, body);
    return this.register(collider, {
      kind: options.kind ?? 'structure',
      surface: options.surface ?? 'rock',
      propId: options.propId,
    });
  }

  /** Removes a static collider, for example when a destructible prop is destroyed. */
  removeCollider(handle: number): void {
    const world = this.requireWorld();
    const collider = this.colliders.get(handle);
    if (!collider) return;
    world.removeCollider(collider, true);
    this.colliders.delete(handle);
    this.metadata.delete(handle);
  }

  /**
   * Creates the player's kinematic capsule. The body origin sits at the feet;
   * the capsule collider is shifted upward by radius + half-height.
   */
  createCharacter(feet: Vector3Like, options: CharacterOptions = {}): CharacterController {
    if (this.character) throw new Error('Only one player character is supported in the foundation build.');
    const world = this.requireWorld();
    const radius = options.radius ?? 0.36;
    const height = options.height ?? 1.8;
    const halfHeight = Math.max(0.05, height * 0.5 - radius);

    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(feet.x, feet.y, feet.z),
    );
    const collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(halfHeight, radius)
        .setTranslation(0, radius + halfHeight, 0)
        .setFriction(0),
      body,
    );

    const controller = world.createCharacterController(0.02);
    controller.setUp(UP);
    controller.enableAutostep(0.35, 0.2, false);
    controller.enableSnapToGround(0.35);
    controller.setMaxSlopeClimbAngle((48 * Math.PI) / 180);
    controller.setMinSlopeSlideAngle((32 * Math.PI) / 180);
    controller.setSlideEnabled(true);
    controller.setApplyImpulsesToDynamicBodies(true);
    controller.setCharacterMass(82);

    this.register(collider, { kind: 'character', surface: 'terrain' });
    this.character = new CharacterController(
      { body, collider, controller, radius, height },
      feet,
    );
    return this.character;
  }

  getCharacter(): CharacterController | null {
    return this.character;
  }

  /** Advances the simulation. Call exactly once per frame after character movement is committed. */
  step(dt: number): void {
    const world = this.requireWorld();
    world.timestep = Math.min(Math.max(dt, 1 / 240), 0.05);
    world.step();
  }

  /**
   * Steps the world once so the query pipeline sees colliders added since the last step.
   * Call after building static geometry and before one-off raycast work (nav grid build).
   */
  refreshQueries(): void {
    const world = this.requireWorld();
    world.step();
  }

  /**
   * Casts a ray from origin along direction (normalized internally) up to maxDistance metres.
   * The player capsule is excluded by default so interaction and future weapon rays never hit self.
   */
  castRay(
    origin: Vector3Like,
    direction: Vector3Like,
    maxDistance: number,
    excludeCharacter = true,
  ): RaycastHit | null {
    const world = this.requireWorld();
    const length = Math.hypot(direction.x, direction.y, direction.z);
    if (length < 1e-6 || maxDistance <= 0) return null;

    const dir = { x: direction.x / length, y: direction.y / length, z: direction.z / length };
    const ray = new RAPIER.Ray(origin, dir);
    const hit = world.castRayAndGetNormal(
      ray,
      maxDistance,
      true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined,
      excludeCharacter ? this.character?.collider : undefined,
    );
    if (!hit) return null;

    const distance = hit.timeOfImpact;
    return {
      distance,
      point: {
        x: origin.x + dir.x * distance,
        y: origin.y + dir.y * distance,
        z: origin.z + dir.z * distance,
      },
      normal: { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z },
      colliderHandle: hit.collider.handle,
      metadata: this.metadata.get(hit.collider.handle) ?? null,
    };
  }

  /** True when nothing solid blocks the segment between two world points. */
  hasLineOfSight(from: Vector3Like, to: Vector3Like): boolean {
    const delta = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
    const distance = Math.hypot(delta.x, delta.y, delta.z);
    if (distance < 1e-4) return true;
    const hit = this.castRay(from, delta, distance);
    return hit === null || hit.distance >= distance - 0.05;
  }
}

/**
 * Kinematic character body. The owner computes a desired translation, commits the
 * controller's corrected movement, then steps the physics world.
 */
export class CharacterController {
  /** Rapier collider handle wrapper; Physics excludes it from player raycasts. */
  readonly collider: RAPIER.Collider;

  private readonly config: CharacterConfig;
  private feet: Vector3Like;
  private snapEnabled = true;

  constructor(config: CharacterConfig, feet: Vector3Like) {
    this.config = config;
    this.collider = config.collider;
    this.feet = { ...feet };
  }

  get position(): Vector3Like {
    return { ...this.feet };
  }

  /** Updates cached feet from the actual kinematic body after Physics.step(). */
  syncFromBody(): Vector3Like {
    const t = this.config.body.translation();
    this.feet = { x: t.x, y: t.y, z: t.z };
    return this.position;
  }

  teleport(feet: Vector3Like): void {
    this.feet = { ...feet };
    this.config.body.setTranslation(feet, true);
    this.config.body.setNextKinematicTranslation(feet);
  }

  setSnapToGround(enabled: boolean): void {
    if (enabled === this.snapEnabled) return;
    this.snapEnabled = enabled;
    if (enabled) this.config.controller.enableSnapToGround(0.35);
    else this.config.controller.disableSnapToGround();
  }

  /** Computes collision-corrected movement for this step. Does not move the body yet. */
  computeMovement(desired: Vector3Like): CharacterMoveResult {
    const { controller, collider } = this.config;
    controller.computeColliderMovement(collider, desired);
    const movement = controller.computedMovement();
    return {
      movement: { x: movement.x, y: movement.y, z: movement.z },
      grounded: controller.computedGrounded(),
    };
  }

  /** Queues the corrected movement as the next kinematic translation. */
  commit(movement: Vector3Like): void {
    this.config.body.setNextKinematicTranslation({
      x: this.feet.x + movement.x,
      y: this.feet.y + movement.y,
      z: this.feet.z + movement.z,
    });
  }
}
