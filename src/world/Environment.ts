import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Physics } from '../core/Physics';
import type {
  InteractableDefinition,
  InteractableKind,
  PropKind,
  SurfaceKind,
  Vector3Like,
  WorldConfig,
  WorldLocations,
} from '../types';

const STATION = { x: 0, z: -14 } as const;
const SPAWN = { x: 0, z: 56 } as const;
const EXTRACTION = { x: -28, z: 44 } as const;
const HELIPAD = { x: -26, z: -6 } as const;
const PAD = { centerX: 0, centerZ: -14.5, halfWidth: 21, halfDepth: 16.5 } as const;

// ---------------------------------------------------------------------------
// Deterministic value noise helpers (no external asset or noise dependency).
// ---------------------------------------------------------------------------

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function hash2(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function valueNoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}

function fbm(x: number, z: number, seed: number, octaves: number): number {
  let amplitude = 0.5;
  let frequency = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x * frequency, z * frequency, seed + i * 101) * amplitude;
    norm += amplitude;
    amplitude *= 0.5;
    frequency *= 2.03;
  }
  return sum / norm;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Environment data
// ---------------------------------------------------------------------------

interface Palette {
  concrete: THREE.MeshStandardMaterial;
  concreteDark: THREE.MeshStandardMaterial;
  hesco: THREE.MeshStandardMaterial;
  sandbag: THREE.MeshStandardMaterial;
  sandbagDark: THREE.MeshStandardMaterial;
  crate: THREE.MeshStandardMaterial;
  crateDark: THREE.MeshStandardMaterial;
  containerRust: THREE.MeshStandardMaterial;
  containerBlue: THREE.MeshStandardMaterial;
  containerOlive: THREE.MeshStandardMaterial;
  metalDark: THREE.MeshStandardMaterial;
  metalOlive: THREE.MeshStandardMaterial;
  roof: THREE.MeshStandardMaterial;
  pad: THREE.MeshStandardMaterial;
  road: THREE.MeshStandardMaterial;
  rock: THREE.MeshStandardMaterial;
  trunk: THREE.MeshStandardMaterial;
  foliage: THREE.MeshStandardMaterial;
  tent: THREE.MeshStandardMaterial;
  tentDark: THREE.MeshStandardMaterial;
  dish: THREE.MeshStandardMaterial;
  flag: THREE.MeshStandardMaterial;
  pole: THREE.MeshStandardMaterial;
  console: THREE.MeshStandardMaterial;
  lamp: THREE.MeshStandardMaterial;
  terminal: THREE.MeshStandardMaterial;
  beacon: THREE.MeshStandardMaterial;
  generatorLamp: THREE.MeshStandardMaterial;
  supplyMark: THREE.MeshStandardMaterial;
}

export type PropColliderSpec =
  | { type: 'box'; halfExtents: Vector3Like; rotationY: number }
  | { type: 'cylinder'; radius: number; halfHeight: number };

export interface WorldProp {
  id: string;
  kind: PropKind;
  mesh: THREE.Mesh;
  colliderHandle: number | null;
  colliderSpec: PropColliderSpec;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  position: Vector3Like;
  surface: SurfaceKind;
}

interface BoxSpec {
  id?: string;
  propKind?: PropKind;
  x: number;
  z: number;
  /** Offset above the base elevation. */
  y?: number;
  baseY?: number;
  w: number;
  h: number;
  d: number;
  rotY?: number;
  material: THREE.Material;
  surface: SurfaceKind;
  collider?: boolean;
  destructible?: boolean;
  hp?: number;
  castShadow?: boolean;
}

const MARKER_AMBER = 0xffb454;
const TERMINAL_GREEN = 0x58e39a;
const TERMINAL_AMBER = 0xffb04a;
const TERMINAL_RED = 0xff5a47;

/**
 * Procedural low-poly valley, the relay station, cover, destructible props and
 * interactive station hardware. It contributes all static colliders to Physics
 * and exposes simple interaction hooks to MissionManager and main.ts.
 */
export class Environment {
  readonly group = new THREE.Group();
  readonly interactables: InteractableDefinition[] = [];
  readonly locations: WorldLocations;
  readonly stationY: number;
  readonly previewTarget: Vector3Like;

  private readonly physics: Physics;
  private readonly config: WorldConfig;
  private readonly mats: Palette;
  private readonly unitBox = new THREE.BoxGeometry(1, 1, 1);
  private readonly unitCylinder = new THREE.CylinderGeometry(1, 1, 1, 10);

  private readonly spawnY: number;
  private readonly extractionY: number;
  private readonly helipadY: number;
  private readonly reserved: Array<{ x: number; z: number; r: number }> = [];
  private readonly props = new Map<string, WorldProp>();
  private readonly stationLights: THREE.PointLight[] = [];

  private supplyLid!: THREE.Group;
  private radarDish: THREE.Group | null = null;
  private generatorOn = false;
  private relayOnline = false;

  private readonly marker = new THREE.Group();
  private markerRing!: THREE.Mesh;
  private markerDiamond!: THREE.Mesh;
  private markerBeam!: THREE.Mesh;
  private readonly markerMat = new THREE.MeshBasicMaterial({
    color: MARKER_AMBER,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
    toneMapped: false,
  });
  private readonly markerBeamMat = new THREE.MeshBasicMaterial({
    color: MARKER_AMBER,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });

  // Cyan waypoint placed by the player from the tactical map.
  private readonly waypoint = new THREE.Group();
  private waypointRing!: THREE.Mesh;
  private waypointDiamond!: THREE.Mesh;
  private waypointBeam!: THREE.Mesh;
  private readonly waypointMat = new THREE.MeshBasicMaterial({
    color: 0x4fd1ff,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    toneMapped: false,
  });
  private readonly waypointBeamMat = new THREE.MeshBasicMaterial({
    color: 0x4fd1ff,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });

  constructor(scene: THREE.Scene, physics: Physics, config: WorldConfig) {
    this.physics = physics;
    this.config = config;
    this.group.name = 'environment';
    scene.add(this.group);

    this.mats = this.createMaterials();
    this.unitBox.name = 'unit-box';
    this.unitCylinder.name = 'unit-cylinder';

    // Compute the flat pad elevations from the raw noise before heightAt blends them in.
    this.stationY = this.rawHeight(STATION.x, STATION.z);
    this.spawnY = this.rawHeight(SPAWN.x, SPAWN.z);
    this.extractionY = this.rawHeight(EXTRACTION.x, EXTRACTION.z);
    this.helipadY = this.rawHeight(HELIPAD.x, HELIPAD.z);

    this.locations = {
      insertion: { x: SPAWN.x, y: this.heightAt(SPAWN.x, SPAWN.z), z: SPAWN.z },
      extraction: { x: EXTRACTION.x, y: this.heightAt(EXTRACTION.x, EXTRACTION.z), z: EXTRACTION.z },
      station: { x: STATION.x, y: this.stationY, z: STATION.z },
    };
    this.previewTarget = { x: 0, y: this.stationY + 2.4, z: -11 };

    this.buildTerrain();
    this.buildPad();
    this.buildRoad();
    this.buildStation();
    this.buildCovers();
    this.buildSupplyCache();
    this.buildHelipad();
    this.buildStagingCamp();
    this.buildTrees();
    this.buildRocks();
    this.buildGroundCover();
    this.buildMarker();
  }

  // -------------------------------------------------------------------------
  // Materials & shared mesh helpers
  // -------------------------------------------------------------------------

  private createMaterials(): Palette {
    const std = (color: number, roughness = 0.94, metalness = 0): THREE.MeshStandardMaterial =>
      new THREE.MeshStandardMaterial({ color, roughness, metalness, flatShading: true });

    const pad = std(0x77746a, 0.98);
    pad.polygonOffset = true;
    pad.polygonOffsetFactor = -1;
    pad.polygonOffsetUnits = -1;

    const road = std(0x8b7c65, 1);
    road.polygonOffset = true;
    road.polygonOffsetFactor = -2;
    road.polygonOffsetUnits = -2;

    return {
      concrete: std(0x9c9a8f, 0.96),
      concreteDark: std(0x6f6e66, 0.96),
      hesco: std(0xa89470, 0.98),
      sandbag: std(0x9d8b69, 1),
      sandbagDark: std(0x847558, 1),
      crate: std(0x8b6a45, 0.94),
      crateDark: std(0x6b5035, 0.95),
      containerRust: std(0x8a4a36, 0.8, 0.12),
      containerBlue: std(0x49606c, 0.78, 0.15),
      containerOlive: std(0x58634b, 0.82, 0.1),
      metalDark: std(0x2c3234, 0.55, 0.42),
      metalOlive: std(0x4f5948, 0.7, 0.22),
      roof: std(0x4a4f4c, 0.72, 0.25),
      pad,
      road,
      rock: std(0xffffff, 0.98),
      trunk: std(0x5b4837, 1),
      foliage: std(0xffffff, 0.96),
      tent: std(0x6f7556, 0.97),
      tentDark: std(0x4c533e, 0.97),
      dish: std(0xb9b5a5, 0.72, 0.16),
      flag: std(0xd8963c, 0.85),
      pole: std(0x3a3f40, 0.62, 0.35),
      console: std(0x3d4442, 0.68, 0.25),
      lamp: new THREE.MeshStandardMaterial({
        color: 0x2b2a24,
        roughness: 0.45,
        metalness: 0.1,
        emissive: 0xffc57a,
        emissiveIntensity: 0.03,
        flatShading: true,
      }),
      terminal: new THREE.MeshStandardMaterial({
        color: 0x18201e,
        roughness: 0.35,
        metalness: 0.2,
        emissive: TERMINAL_RED,
        emissiveIntensity: 0.25,
        flatShading: true,
      }),
      beacon: new THREE.MeshStandardMaterial({
        color: 0x2a1815,
        roughness: 0.4,
        emissive: TERMINAL_RED,
        emissiveIntensity: 1.3,
        flatShading: true,
      }),
      generatorLamp: new THREE.MeshStandardMaterial({
        color: 0x27241e,
        roughness: 0.45,
        emissive: TERMINAL_AMBER,
        emissiveIntensity: 0.6,
        flatShading: true,
      }),
      supplyMark: new THREE.MeshStandardMaterial({
        color: 0x1b3524,
        roughness: 0.5,
        emissive: 0x58e08f,
        emissiveIntensity: 0.6,
        flatShading: true,
      }),
    };
  }

  private boxMesh(w: number, h: number, d: number, material: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(this.unitBox, material);
    mesh.scale.set(w, h, d);
    return mesh;
  }

  private addBox(spec: BoxSpec): THREE.Mesh {
    const base = spec.baseY ?? this.heightAt(spec.x, spec.z);
    const centerY = base + (spec.y ?? 0) + spec.h * 0.5;
    const mesh = this.boxMesh(spec.w, spec.h, spec.d, spec.material);
    mesh.position.set(spec.x, centerY, spec.z);
    mesh.rotation.y = spec.rotY ?? 0;
    mesh.castShadow = spec.castShadow ?? true;
    mesh.receiveShadow = true;
    this.group.add(mesh);

    if (spec.collider !== false) {
      const handle = this.physics.createStaticBox(
        { x: spec.x, y: centerY, z: spec.z },
        { x: spec.w * 0.5, y: spec.h * 0.5, z: spec.d * 0.5 },
        {
          rotationY: spec.rotY ?? 0,
          surface: spec.surface,
          kind: spec.destructible ? 'prop' : 'structure',
          propId: spec.id,
        },
      );

      if (spec.destructible && spec.id) {
        const hp = spec.hp ?? 55;
        this.props.set(spec.id, {
          id: spec.id,
          kind: spec.propKind ?? 'cover',
          mesh,
          colliderHandle: handle,
          colliderSpec: {
            type: 'box',
            halfExtents: { x: spec.w * 0.5, y: spec.h * 0.5, z: spec.d * 0.5 },
            rotationY: spec.rotY ?? 0,
          },
          hp,
          maxHp: hp,
          destroyed: false,
          position: { x: spec.x, y: centerY, z: spec.z },
          surface: spec.surface,
        });
      }
    }

    return mesh;
  }

  private reserve(x: number, z: number, radius: number): void {
    this.reserved.push({ x, z, r: radius });
  }

  // -------------------------------------------------------------------------
  // Terrain & elevation
  // -------------------------------------------------------------------------

  private rawHeight(x: number, z: number): number {
    const seed = this.config.seed;
    const broad = fbm(x * 0.012 + 7.3 + seed * 0.001, z * 0.012 - 3.1, seed, 4);
    const detail = fbm(x * 0.043 - 2.2, z * 0.043 + 8.4, seed + 71, 2);
    return (broad - 0.5) * 8.2 + (detail - 0.5) * 1.2;
  }

  /**
   * Unified terrain height. The station, spawn and extraction pads are flattened
   * so the player can trust cover heights and interaction distances there.
   */
  heightAt(x: number, z: number): number {
    let h = this.rawHeight(x, z);

    h = lerp(h, this.stationY, 1 - smoothstep(27, 36, Math.hypot(x - STATION.x, z - STATION.z)));
    h = lerp(h, this.spawnY, 1 - smoothstep(9, 17, Math.hypot(x - SPAWN.x, z - SPAWN.z)));
    h = lerp(h, this.extractionY, 1 - smoothstep(5, 12, Math.hypot(x - EXTRACTION.x, z - EXTRACTION.z)));
    h = lerp(h, this.helipadY, 1 - smoothstep(7.5, 14, Math.hypot(x - HELIPAD.x, z - HELIPAD.z)));

    const rim = smoothstep(84, 118, Math.hypot(x, z));
    if (rim > 0) {
      h += rim * (19 + 7 * fbm(x * 0.03 + 1.7, z * 0.03 - 5.2, this.config.seed + 211, 2));
    }
    return h;
  }

  private buildTerrain(): void {
    const { terrainSize: size, terrainSegments: segments, seed } = this.config;
    const plane = new THREE.PlaneGeometry(size, size, segments, segments);
    plane.rotateX(-Math.PI / 2);

    const basePos = plane.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < basePos.count; i++) {
      basePos.setY(i, this.heightAt(basePos.getX(i), basePos.getZ(i)));
    }

    // Convert to independent triangles so every face gets one flat colour. This
    // gives the terrain its hand-painted low-poly facets without adding polygons.
    const geo = plane.toNonIndexed();
    plane.dispose();
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const grassLow = new THREE.Color(0x4f6642);
    const grass = new THREE.Color(0x68794e);
    const dry = new THREE.Color(0x9b895e);
    const rock = new THREE.Color(0x7b766c);
    const peak = new THREE.Color(0x9a9382);
    const c = new THREE.Color();

    for (let i = 0, tri = 0; i < pos.count; i += 3, tri++) {
      const x = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
      const z = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
      const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;

      const slope = Math.hypot(this.heightAt(x + 1.5, z) - this.heightAt(x - 1.5, z), this.heightAt(x, z + 1.5) - this.heightAt(x, z - 1.5)) / 3;
      const patch = fbm(x * 0.03 + 3.7, z * 0.03 - 6.1, seed + 17, 3);
      const grain = valueNoise(x * 0.13, z * 0.13, seed + 5);
      const jitter = (hash2(tri, 23, seed) - 0.5) * 0.1;

      c.copy(grassLow).lerp(grass, clamp01(patch * 2.5 - 0.2));
      c.lerp(dry, clamp01((patch - 0.47) * 3.4) * 0.85);
      c.lerp(rock, clamp01(slope * 1.08 - 0.07));
      const ridge = clamp01((y - this.stationY - 4.5) / 19);
      c.lerp(peak, ridge * clamp01(slope * 0.8 + 0.22) * 0.7);
      c.multiplyScalar(0.9 + grain * 0.13 + jitter);

      for (let j = 0; j < 3; j++) {
        const o = (i + j) * 3;
        colors[o] = c.r;
        colors[o + 1] = c.g;
        colors[o + 2] = c.b;
      }
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 1,
      metalness: 0,
      flatShading: true,
    });
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = 'terrain';
    mesh.receiveShadow = true;
    this.group.add(mesh);

    const vertices = new Float32Array(pos.array as ArrayLike<number>);
    const indices = new Uint32Array(pos.count);
    for (let i = 0; i < indices.length; i++) indices[i] = i;
    this.physics.createStaticTrimesh(vertices, indices, 'terrain', 1);
  }

  private buildPad(): void {
    const pad = new THREE.Mesh(
      new THREE.PlaneGeometry(PAD.halfWidth * 2, PAD.halfDepth * 2),
      this.mats.pad,
    );
    pad.name = 'station-pad';
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(PAD.centerX, this.stationY + 0.04, PAD.centerZ);
    pad.receiveShadow = true;
    this.group.add(pad);
  }

  /** Concrete circle west of the station where the helicopter is parked. */
  private buildHelipad(): void {
    const y = this.helipadY + 0.045;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(8.5, 28), this.mats.concreteDark);
    disc.name = 'helipad';
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(HELIPAD.x, y, HELIPAD.z);
    disc.receiveShadow = true;
    this.group.add(disc);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(6.7, 7.2, 28),
      new THREE.MeshStandardMaterial({ color: 0xd9c27a, roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(HELIPAD.x, y + 0.01, HELIPAD.z);
    this.group.add(ring);

    for (const axis of [-1, 1]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.02, 3.4), ring.material as THREE.Material);
      bar.position.set(HELIPAD.x + axis * 1.35, y + 0.015, HELIPAD.z);
      this.group.add(bar);
    }
    const cross = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.02, 0.55), ring.material as THREE.Material);
    cross.position.set(HELIPAD.x, y + 0.015, HELIPAD.z);
    this.group.add(cross);

    // A small wind sock marking the pad sits on a pole on the north edge.
    const pole = new THREE.Mesh(this.unitCylinder, this.mats.pole);
    pole.scale.set(0.06, 2.6, 0.06);
    pole.position.set(HELIPAD.x - 6.4, this.helipadY + 1.3, HELIPAD.z - 5.4);
    this.group.add(pole);
    const sock = new THREE.Mesh(
      new THREE.ConeGeometry(0.26, 1.1, 6, 1, true),
      new THREE.MeshStandardMaterial({ color: 0xe07a3a, roughness: 0.9, side: THREE.DoubleSide, flatShading: true }),
    );
    sock.rotation.z = Math.PI / 2;
    sock.position.set(HELIPAD.x - 5.8, this.helipadY + 2.45, HELIPAD.z - 5.4);
    this.group.add(sock);
  }

  private buildRoad(): void {
    const zStart = 64;
    const zEnd = 2;
    const steps = 52;
    const halfWidth = 2.2;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const z = lerp(zStart, zEnd, t);
      // A gentle S-bend keeps the approach from feeling like a runway.
      const x = Math.sin(t * Math.PI * 1.15) * 0.85;
      const y = this.heightAt(x, z) + 0.055;
      positions.push(x - halfWidth, y, z, x + halfWidth, y, z);
      uvs.push(0, t * 12, 1, t * 12);
      if (i < steps) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, this.mats.road);
    mesh.name = 'valley-road';
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  // -------------------------------------------------------------------------
  // Station, terminal, generator, lights and supply cache
  // -------------------------------------------------------------------------

  private buildStation(): void {
    const b = this.stationY;

    // Command post: three concrete walls, a roof and two open-front posts.
    this.addBox({ x: 0, z: -30.55, w: 15.2, h: 4.0, d: 0.5, baseY: b, material: this.mats.concrete, surface: 'concrete' });
    this.addBox({ x: -7.35, z: -27.3, w: 0.5, h: 4.0, d: 6.5, baseY: b, material: this.mats.concrete, surface: 'concrete' });
    this.addBox({ x: 7.35, z: -27.3, w: 0.5, h: 4.0, d: 6.5, baseY: b, material: this.mats.concrete, surface: 'concrete' });
    this.addBox({ x: 0, z: -27.3, w: 16.0, h: 0.45, d: 7.6, baseY: b, y: 4.0, material: this.mats.roof, surface: 'metal' });
    this.addBox({ x: -7.35, z: -24.05, w: 0.38, h: 4.0, d: 0.38, baseY: b, material: this.mats.metalDark, surface: 'metal' });
    this.addBox({ x: 7.35, z: -24.05, w: 0.38, h: 4.0, d: 0.38, baseY: b, material: this.mats.metalDark, surface: 'metal' });
    this.addBox({ x: 0, z: -29.45, w: 3.6, h: 1.0, d: 0.8, baseY: b, material: this.mats.console, surface: 'metal' });
    this.addBox({ x: 0, z: -27.2, w: 3.2, h: 0.08, d: 0.25, baseY: b, y: 3.86, material: this.mats.lamp, surface: 'metal', collider: false, castShadow: false });

    // Interior crates double as future destructible cover.
    this.crateStack('crate-interior-a', -4.9, -28.8, 2, 0.08, b);
    this.crateStack('crate-interior-b', 4.9, -28.5, 1, -0.12, b);

    // Radio mast behind the command post.
    const mastX = -5.9;
    const mastZ = -31.35;
    const mastBase = this.heightAt(mastX, mastZ);
    const mast = new THREE.Mesh(this.unitCylinder, this.mats.metalDark);
    mast.scale.set(0.1, 9.4, 0.1);
    mast.position.set(mastX, mastBase + 4.7, mastZ);
    mast.castShadow = true;
    this.group.add(mast);
    this.physics.createStaticCylinder(
      { x: mastX, y: mastBase + 4.7, z: mastZ },
      0.14,
      4.7,
      { surface: 'metal', kind: 'structure' },
    );

    const crossbarA = this.boxMesh(1.5, 0.06, 0.06, this.mats.metalDark);
    crossbarA.position.set(mastX, mastBase + 6.6, mastZ);
    const crossbarB = this.boxMesh(0.95, 0.06, 0.06, this.mats.metalDark);
    crossbarB.position.set(mastX, mastBase + 7.7, mastZ);
    this.group.add(crossbarA, crossbarB);

    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), this.mats.beacon);
    beacon.position.set(mastX, mastBase + 9.55, mastZ);
    this.group.add(beacon);

    // Relay terminal in front of the command post.
    this.addBox({ x: 0, z: -20.5, w: 2.4, h: 1.0, d: 0.85, baseY: b, material: this.mats.console, surface: 'metal' });

    const screenFrame = this.boxMesh(1.5, 0.72, 0.14, this.mats.metalDark);
    screenFrame.position.set(0, b + 1.36, -20.78);
    screenFrame.rotation.x = -0.1;
    this.group.add(screenFrame);

    const screen = this.boxMesh(1.26, 0.5, 0.035, this.mats.terminal);
    screen.position.set(0, b + 1.36, -20.7);
    screen.rotation.x = -0.1;
    this.group.add(screen);

    this.addBox({ x: 0, z: -20.12, w: 0.95, h: 0.06, d: 0.3, baseY: b, y: 1.0, material: this.mats.metalDark, surface: 'metal', collider: false, castShadow: false });

    // Generator east of the terminal.
    this.addBox({ x: 11.5, z: -20.8, w: 1.7, h: 1.15, d: 1.0, baseY: b, material: this.mats.metalOlive, surface: 'metal' });
    const exhaust = new THREE.Mesh(this.unitCylinder, this.mats.metalDark);
    exhaust.scale.set(0.11, 0.55, 0.11);
    exhaust.position.set(12.05, b + 1.42, -21.05);
    exhaust.castShadow = true;
    this.group.add(exhaust);
    this.addBox({ x: 11.5, z: -20.275, w: 0.95, h: 0.42, d: 0.04, baseY: b, y: 0.36, material: this.mats.console, surface: 'metal', collider: false, castShadow: false });
    this.addBox({ x: 10.95, z: -20.255, w: 0.18, h: 0.11, d: 0.05, baseY: b, y: 0.92, material: this.mats.generatorLamp, surface: 'metal', collider: false, castShadow: false });

    // Two floodlight poles on the pad. They are dead until the generator runs.
    this.addFloodlight(-11.0, -19.0, b);
    this.addFloodlight(9.5, -9.0, b);

    // Relay dish beside the command post; it turns slowly while the station stands.
    this.buildRadarDish(11.5, -29.2, b);

    this.interactables.push(
      {
        id: 'generator',
        kind: 'generator',
        label: 'Start generator',
        hint: 'Hold to bring station power online.',
        position: { x: 11.5, y: b + 0.9, z: -20.2 },
        radius: 2.6,
        holdTime: 1.6,
        enabled: true,
      },
      {
        id: 'terminal',
        kind: 'terminal',
        label: 'Bring relay online',
        hint: 'Hold to complete the uplink.',
        position: { x: 0, y: b + 1.36, z: -20.2 },
        radius: 2.8,
        holdTime: 2.2,
        enabled: false,
      },
    );
  }

  private buildRadarDish(x: number, z: number, baseY: number): void {
    const plinth = this.boxMesh(1.15, 1.2, 1.15, this.mats.metalDark);
    plinth.position.set(x, baseY + 0.6, z);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    this.group.add(plinth);

    const neck = new THREE.Mesh(this.unitCylinder, this.mats.metalOlive);
    neck.scale.set(0.2, 1.5, 0.2);
    neck.position.set(x, baseY + 1.95, z);
    neck.castShadow = true;
    this.group.add(neck);

    const dish = new THREE.Group();
    dish.position.set(x, baseY + 2.72, z);
    const bowl = new THREE.Mesh(
      new THREE.CylinderGeometry(1.65, 0.26, 0.62, 8, 1, true),
      new THREE.MeshStandardMaterial({ color: 0xc7c2b1, roughness: 0.68, metalness: 0.14, flatShading: true, side: THREE.DoubleSide }),
    );
    bowl.position.y = 0.44;
    bowl.rotation.x = 0.96;
    bowl.castShadow = true;

    const feed = this.boxMesh(0.055, 0.94, 0.055, this.mats.metalDark);
    feed.position.set(0, 0.44 + 0.31, 0.34);
    feed.rotation.x = 0.96;
    const feedTip = this.boxMesh(0.15, 0.15, 0.15, this.mats.flag);
    feedTip.position.set(0, 0.87, 0.62);
    dish.add(bowl, feed, feedTip);
    this.group.add(dish);
    this.radarDish = dish;

    this.physics.createStaticBox(
      { x, y: baseY + 0.95, z },
      { x: 0.65, y: 0.95, z: 0.65 },
      { surface: 'metal', kind: 'structure' },
    );
    this.reserve(x, z, 2.2);
  }

  private addFloodlight(x: number, z: number, baseY: number): void {
    const pole = new THREE.Mesh(this.unitCylinder, this.mats.pole);
    pole.scale.set(0.09, 5.2, 0.09);
    pole.position.set(x, baseY + 2.6, z);
    pole.castShadow = true;
    this.group.add(pole);

    this.physics.createStaticCylinder(
      { x, y: baseY + 2.6, z },
      0.12,
      2.6,
      { surface: 'metal', kind: 'structure' },
    );

    const head = this.boxMesh(0.7, 0.16, 0.34, this.mats.lamp);
    head.position.set(x, baseY + 5.26, z);
    this.group.add(head);

    const light = new THREE.PointLight(0xffd39a, 0, 30, 1.8);
    light.position.set(x, baseY + 4.95, z);
    this.group.add(light);
    this.stationLights.push(light);
  }

  private buildSupplyCache(): void {
    const x = 15.5;
    const z = 8.5;
    const base = this.heightAt(x, z);

    this.addBox({ x, z, w: 1.3, h: 0.85, d: 0.9, baseY: base, material: this.mats.crate, surface: 'wood' });

    this.supplyLid = new THREE.Group();
    this.supplyLid.position.set(x, base + 0.86, z - 0.47);
    const lid = this.boxMesh(1.36, 0.1, 0.96, this.mats.crateDark);
    lid.position.set(0, 0.05, 0.47);
    lid.castShadow = true;
    lid.receiveShadow = true;
    this.supplyLid.add(lid);
    this.group.add(this.supplyLid);

    const vertical = this.boxMesh(0.1, 0.36, 0.02, this.mats.supplyMark);
    vertical.position.set(x, base + 0.46, z + 0.462);
    const horizontal = this.boxMesh(0.36, 0.1, 0.02, this.mats.supplyMark);
    horizontal.position.set(x, base + 0.46, z + 0.464);
    this.group.add(vertical, horizontal);

    this.reserve(x, z, 2.6);
    this.interactables.push({
      id: 'supply',
      kind: 'supply',
      label: 'Resupply',
      hint: 'Hold to draw fresh supplies.',
      position: { x, y: base + 0.8, z },
      radius: 2.5,
      holdTime: 0.9,
      enabled: true,
    });
  }

  /** Small A-frame tents, crates and a guidon mark the staging area behind the spawn. */
  private buildStagingCamp(): void {
    this.buildTent(-10.8, 60.8, 0.32);
    this.buildTent(11.2, 62.4, -0.28);
    this.crateStack('crate-camp-a', -7.4, 64.2, 2, 0.16);
    this.crateStack('crate-camp-b', -9.0, 65.0, 1, -0.12);

    const fx = 6.4;
    const fz = 61.4;
    const base = this.heightAt(fx, fz);
    const pole = new THREE.Mesh(this.unitCylinder, this.mats.pole);
    pole.scale.set(0.07, 6.2, 0.07);
    pole.position.set(fx, base + 3.1, fz);
    pole.castShadow = true;
    this.group.add(pole);
    const banner = this.boxMesh(1.7, 1.02, 0.045, this.mats.flag);
    banner.position.set(fx + 0.88, base + 5.42, fz);
    banner.castShadow = true;
    this.group.add(banner);
    this.physics.createStaticCylinder({ x: fx, y: base + 3.1, z: fz }, 0.1, 3.1, { surface: 'metal', kind: 'structure' });
    this.reserve(fx, fz, 1.7);
  }

  private buildTent(x: number, z: number, rotY: number): void {
    const base = this.heightAt(x, z);
    const width = 3.3;
    const len = 4.3;
    const height = 2.35;
    const slope = Math.atan2(height, width * 0.5);
    const roofLen = Math.hypot(width * 0.5, height) + 0.12;

    const group = new THREE.Group();
    group.position.set(x, base, z);
    group.rotation.y = rotY;

    for (const side of [-1, 1]) {
      const roof = this.boxMesh(roofLen, 0.09, len, this.mats.tent);
      roof.position.set(side * width * 0.25, height * 0.5 - 0.02, 0);
      roof.rotation.z = -side * slope;
      roof.castShadow = true;
      roof.receiveShadow = true;
      group.add(roof);
    }

    const back = this.boxMesh(width * 0.86, height * 0.78, 0.08, this.mats.tentDark);
    back.position.set(0, height * 0.38, -len * 0.5 + 0.06);
    group.add(back);

    const door = this.boxMesh(0.96, 1.62, 0.06, this.mats.tentDark);
    door.position.set(0, 0.81, len * 0.5 - 0.02);
    group.add(door);

    const ridge = this.boxMesh(0.11, 0.11, len + 0.24, this.mats.metalDark);
    ridge.position.set(0, height + 0.02, 0);
    group.add(ridge);

    for (const sz of [-len * 0.5, len * 0.5]) {
      const stake = this.boxMesh(0.09, 2.25, 0.09, this.mats.pole);
      stake.position.set(0, 1.12, sz);
      group.add(stake);
    }

    group.traverse((child) => {
      if (child instanceof THREE.Mesh) child.castShadow = true;
    });
    this.group.add(group);
    this.physics.createStaticBox(
      { x, y: base + height * 0.44, z },
      { x: width * 0.47, y: height * 0.44, z: len * 0.5 },
      { rotationY: rotY, surface: 'wood', kind: 'structure' },
    );
    this.reserve(x, z, 3.5);
  }

  // -------------------------------------------------------------------------
  // Cover & destructible props
  // ---------------------------------------------------------------------------

  private buildCovers(): void {
    // Spawn-side sandbags frame the road without blocking it.
    this.sandbagWall(-6.8, 55.0, 0.16);
    this.sandbagWall(6.9, 53.2, -0.18);

    // Approach lane: every piece is offset from the road centerline.
    this.concreteBarrier(-7.6, 45.0, 0.25);
    this.concreteBarrier(8.0, 44.0, -0.3);
    this.hesco(-5.2, 38.5, 0.1);
    this.hesco(4.6, 34.0, -0.1);
    this.sandbagWall(-3.0, 31.2, 0.04);
    this.hesco(-10.6, 27.5, 0.55);
    this.hesco(10.8, 24.5, -0.35);
    this.concreteBarrier(-4.3, 19.5, 0.06);
    this.concreteBarrier(4.5, 15.6, -0.08);
    this.hesco(-5.6, 9.5, 0.05);
    this.hesco(5.8, 8.4, -0.08);

    // Mid-valley fighting positions: cover to break the line of sight of the
    // road patrol without blocking either lane of the convoy route.
    this.sandbagWall(-5.4, 25.2, 0.14);
    this.concreteBarrier(5.6, 27.4, -0.2);
    this.hesco(-8.8, 30.2, 0.32);
    this.hesco(8.6, 22.0, -0.2);
    this.sandbagWall(9.4, 33.0, -0.1);

    // Mid-valley containers and supply clutter.
    this.addContainer('container-rust', -15.0, 3.2, 0.08, this.mats.containerRust);
    this.addContainer('container-blue', 15.2, -2.6, -0.1, this.mats.containerBlue);
    this.crateStack('crate-c1', -9.6, 4.2, 2, 0.12);
    this.crateStack('crate-c2', 11.3, 1.1, 1, -0.2);
    this.addBarrel('barrel-c2-a', 13.35, 1.25);
    this.addBarrel('barrel-c2-b', 13.95, 0.6);
    this.sandbagWall(-15.8, 13.0, 0.25);
    this.concreteBarrier(17.0, 12.4, 0.2);

    // Station pad: cover lanes toward the generator and terminal.
    this.hesco(-5.4, -9.0, 0.06);
    this.hesco(5.6, -8.6, -0.05);
    this.hesco(-13.5, -9.5, 0.2);
    this.hesco(13.4, -9.2, -0.2);
    this.hesco(-17.0, -15.5, Math.PI / 2);
    this.hesco(17.0, -15.5, Math.PI / 2);
    this.addContainer('container-olive', -15.8, -24.8, 0.03, this.mats.containerOlive);
    this.addContainer('container-station-rust', 17.0, -26.0, Math.PI / 2, this.mats.containerRust);
    this.crateStack('crate-pad', -8.6, -13.2, 1, 0.2);
    this.addBarrel('barrel-pad-a', 8.9, -22.7);
    this.addBarrel('barrel-pad-b', 9.45, -22.15);
  }

  private hesco(x: number, z: number, rotY = 0): void {
    this.addBox({ x, z, w: 2.6, h: 1.4, d: 1.0, rotY, material: this.mats.hesco, surface: 'hesco' });
    this.reserve(x, z, 2.2);
  }

  private concreteBarrier(x: number, z: number, rotY = 0): void {
    this.addBox({ x, z, w: 2.9, h: 1.05, d: 0.72, rotY, material: this.mats.concrete, surface: 'concrete' });
    this.reserve(x, z, 2.2);
  }

  /** Three stacked sandbag courses with a single, simple box collider. */
  private sandbagWall(x: number, z: number, rotY = 0): void {
    const base = this.heightAt(x, z);
    const width = 2.8;
    const depth = 0.72;
    const totalHeight = 1.02;
    const rowHeight = 0.34;
    const rows = [
      { w: width, d: depth, material: this.mats.sandbag, y: 0.17, shift: 0 },
      { w: width - 0.2, d: depth - 0.08, material: this.mats.sandbagDark, y: 0.51, shift: 0.08 },
      { w: width - 0.42, d: depth - 0.16, material: this.mats.sandbag, y: 0.85, shift: -0.06 },
    ];

    for (const row of rows) {
      const mesh = this.boxMesh(row.w, rowHeight, row.d, row.material);
      mesh.position.set(
        x + Math.cos(rotY) * row.shift,
        base + row.y,
        z - Math.sin(rotY) * row.shift,
      );
      mesh.rotation.y = rotY;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }

    this.physics.createStaticBox(
      { x, y: base + totalHeight * 0.5, z },
      { x: width * 0.5, y: totalHeight * 0.5, z: depth * 0.5 },
      { rotationY: rotY, surface: 'sandbag', kind: 'structure' },
    );
    this.reserve(x, z, 2.3);
  }

  private addContainer(id: string, x: number, z: number, rotY: number, material: THREE.Material): void {
    const w = 6.0;
    const h = 2.6;
    const d = 2.5;
    const base = this.heightAt(x, z);

    const group = new THREE.Group();
    group.position.set(x, base, z);
    group.rotation.y = rotY;

    const body = this.boxMesh(w, h, d, material);
    body.position.y = h * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    const trim = this.mats.metalDark;
    for (const sx of [-w * 0.5 + 0.08, w * 0.5 - 0.08]) {
      for (const sz of [-d * 0.5 + 0.05, d * 0.5 - 0.05]) {
        const post = this.boxMesh(0.14, h, 0.12, trim);
        post.position.set(sx, h * 0.5, sz);
        group.add(post);
      }
    }
    for (let i = -2; i <= 2; i++) {
      const ribFront = this.boxMesh(0.07, h * 0.84, 0.05, trim);
      ribFront.position.set((i * w) / 5.4, h * 0.5, d * 0.5 + 0.026);
      const ribBack = this.boxMesh(0.07, h * 0.84, 0.05, trim);
      ribBack.position.set((i * w) / 5.4, h * 0.5, -d * 0.5 - 0.026);
      group.add(ribFront, ribBack);
    }
    const lip = this.boxMesh(w + 0.12, 0.13, d + 0.12, trim);
    lip.position.y = h + 0.04;
    group.add(lip);

    this.group.add(group);
    this.physics.createStaticBox(
      { x, y: base + h * 0.5, z },
      { x: w * 0.5, y: h * 0.5, z: d * 0.5 },
      { rotationY: rotY, surface: 'metal', kind: 'structure', propId: id },
    );
    this.reserve(x, z, 4.3);
  }

  private crateStack(id: string, x: number, z: number, levels: number, rot = 0, baseY?: number): void {
    const base = baseY ?? this.heightAt(x, z);
    const size = 1.05;
    for (let i = 0; i < levels; i++) {
      this.addBox({
        id: `${id}-${i}`,
        propKind: 'crate',
        x,
        z,
        baseY: base + i * size,
        w: size,
        h: size,
        d: size,
        rotY: rot + i * 0.16,
        material: i === 0 ? this.mats.crate : this.mats.crateDark,
        surface: 'wood',
        destructible: true,
        hp: 55,
      });
    }
    this.reserve(x, z, 1.7);
  }

  private addBarrel(id: string, x: number, z: number): void {
    const base = this.heightAt(x, z);
    const radius = 0.33;
    const height = 0.95;
    const centerY = base + height * 0.5;

    const mesh = new THREE.Mesh(this.unitCylinder, this.mats.containerRust);
    mesh.scale.set(radius, height, radius);
    mesh.position.set(x, centerY, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);

    const handle = this.physics.createStaticCylinder(
      { x, y: centerY, z },
      radius,
      height * 0.5,
      { surface: 'drum', kind: 'prop', propId: id },
    );
    this.props.set(id, {
      id,
      kind: 'barrel',
      mesh,
      colliderHandle: handle,
      colliderSpec: { type: 'cylinder', radius, halfHeight: height * 0.5 },
      hp: 40,
      maxHp: 40,
      destroyed: false,
      position: { x, y: centerY, z },
      surface: 'drum',
    });
    this.reserve(x, z, 0.9);
  }

  // -------------------------------------------------------------------------
  // Instanced scenery
  // -------------------------------------------------------------------------

  private isBlocked(x: number, z: number, radius: number): boolean {
    if (Math.hypot(x, z) > 99 - radius) return true;
    if (Math.hypot(x - STATION.x, z - STATION.z) < 40 + radius) return true;
    if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 13 + radius) return true;
    if (Math.hypot(x - EXTRACTION.x, z - EXTRACTION.z) < 10 + radius) return true;
    if (Math.hypot(x - HELIPAD.x, z - HELIPAD.z) < 12 + radius) return true;
    if (Math.abs(x) < 5.4 + radius && z > -36 && z < 70) return true;
    for (const zone of this.reserved) {
      if (Math.hypot(x - zone.x, z - zone.z) < zone.r + radius) return true;
    }
    return false;
  }

  private buildTrees(): void {
    const rnd = mulberry32(this.config.seed + 404);
    const trees: Array<{ x: number; z: number; s: number; rot: number; shade: number }> = [];

    for (let tries = 0; tries < 3200 && trees.length < 150; tries++) {
      const x = (rnd() * 2 - 1) * 100;
      const z = (rnd() * 2 - 1) * 100;
      const s = 0.8 + rnd() * 0.55;
      if (this.isBlocked(x, z, s * 0.9)) continue;
      const density = fbm(x * 0.022 + 4.2, z * 0.022 - 1.8, this.config.seed + 31, 3);
      if (density < 0.42 && rnd() > 0.22) continue;
      trees.push({ x, z, s, rot: rnd() * Math.PI * 2, shade: rnd() });
      this.reserve(x, z, 1.25 * s);
    }
    if (trees.length === 0) return;

    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 2.2, 5);
    trunkGeo.translate(0, 1.1, 0);

    const foliageParts = [
      new THREE.ConeGeometry(1.35, 2.6, 6).translate(0, 2.8, 0),
      new THREE.ConeGeometry(1.02, 2.2, 6).translate(0, 4.1, 0),
      new THREE.ConeGeometry(0.7, 1.8, 6).translate(0, 5.2, 0),
    ];
    const foliageGeo = mergeGeometries(foliageParts);
    for (const part of foliageParts) part.dispose();
    if (!foliageGeo) return;

    const trunk = new THREE.InstancedMesh(trunkGeo, this.mats.trunk, trees.length);
    const foliage = new THREE.InstancedMesh(foliageGeo, this.mats.foliage, trees.length);
    trunk.name = 'tree-trunks';
    foliage.name = 'tree-foliage';
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    foliage.castShadow = true;
    foliage.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const colorA = new THREE.Color(0x35533c);
    const colorB = new THREE.Color(0x74824a);
    const colorGold = new THREE.Color(0xa5894a);
    const color = new THREE.Color();

    for (let i = 0; i < trees.length; i++) {
      const tree = trees[i];
      const base = this.heightAt(tree.x, tree.z) - 0.06;
      dummy.position.set(tree.x, base, tree.z);
      dummy.rotation.set(0, tree.rot, 0);
      dummy.scale.setScalar(tree.s);
      dummy.updateMatrix();
      trunk.setMatrixAt(i, dummy.matrix);
      foliage.setMatrixAt(i, dummy.matrix);
      color.copy(colorA).lerp(colorB, tree.shade);
      if (tree.shade > 0.84) color.lerp(colorGold, (tree.shade - 0.84) * 5.2);
      foliage.setColorAt(i, color);

      // The collider covers the lower trunk so soldiers can use trees as cover.
      this.physics.createStaticCylinder(
        { x: tree.x, y: base + 1.4 * tree.s, z: tree.z },
        0.27 * tree.s,
        1.4 * tree.s,
        { surface: 'wood', kind: 'structure', propId: `tree-${i}` },
      );
    }

    trunk.instanceMatrix.needsUpdate = true;
    foliage.instanceMatrix.needsUpdate = true;
    if (foliage.instanceColor) foliage.instanceColor.needsUpdate = true;
    trunk.computeBoundingSphere();
    foliage.computeBoundingSphere();
    this.group.add(trunk, foliage);
  }

  private buildRocks(): void {
    const rnd = mulberry32(this.config.seed + 606);
    const rocks: Array<{ x: number; z: number; sx: number; sy: number; sz: number; rotX: number; rotY: number; rotZ: number; shade: number }> = [];

    for (let tries = 0; tries < 1300 && rocks.length < 66; tries++) {
      const x = (rnd() * 2 - 1) * 95;
      const z = (rnd() * 2 - 1) * 95;
      const s = 0.6 + rnd() * 1.05;
      if (this.isBlocked(x, z, s * 1.2)) continue;
      rocks.push({
        x,
        z,
        sx: s * (0.85 + rnd() * 0.3),
        sy: s * (0.55 + rnd() * 0.3),
        sz: s * (0.85 + rnd() * 0.3),
        rotX: (rnd() - 0.5) * 0.5,
        rotY: rnd() * Math.PI * 2,
        rotZ: (rnd() - 0.5) * 0.5,
        shade: rnd(),
      });
    }
    if (rocks.length === 0) return;

    const geo = new THREE.IcosahedronGeometry(1, 0);
    const mesh = new THREE.InstancedMesh(geo, this.mats.rock, rocks.length);
    mesh.name = 'rocks';
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const colorA = new THREE.Color(0x716f68);
    const colorB = new THREE.Color(0x908b7c);
    const color = new THREE.Color();

    for (let i = 0; i < rocks.length; i++) {
      const rock = rocks[i];
      const base = this.heightAt(rock.x, rock.z);
      dummy.position.set(rock.x, base + rock.sy * 0.38, rock.z);
      dummy.rotation.set(rock.rotX, rock.rotY, rock.rotZ);
      dummy.scale.set(rock.sx, rock.sy, rock.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.copy(colorA).lerp(colorB, rock.shade);
      mesh.setColorAt(i, color);

      this.physics.createStaticBall(
        { x: rock.x, y: base + rock.sy * 0.35, z: rock.z },
        Math.min(rock.sx, rock.sz) * 0.82,
        { surface: 'rock', kind: 'structure', propId: `rock-${i}` },
      );
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    this.group.add(mesh);
  }

  /**
   * Instanced grass tufts and low shrubs add ground detail for a few thousand
   * triangles. They have no colliders and never block movement or bullets.
   */
  private buildGroundCover(): void {
    const rnd = mulberry32(this.config.seed + 808);
    const coverMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 1,
      metalness: 0,
      flatShading: true,
      side: THREE.DoubleSide,
    });

    const tufts: Array<{ x: number; z: number; s: number; rot: number; shade: number }> = [];
    for (let tries = 0; tries < 4200 && tufts.length < 360; tries++) {
      const x = (rnd() * 2 - 1) * 98;
      const z = (rnd() * 2 - 1) * 98;
      if (this.isBlocked(x, z, 0.4)) continue;
      const density = fbm(x * 0.035 + 11.4, z * 0.035 - 4.6, this.config.seed + 44, 2);
      if (density < 0.44 && rnd() > 0.3) continue;
      const s = 0.7 + rnd() * 0.85;
      tufts.push({ x, z, s, rot: rnd() * Math.PI * 2, shade: rnd() });
    }

    const parts = [
      new THREE.ConeGeometry(0.12, 0.64, 3, 1, true).translate(0, 0.32, 0),
      new THREE.ConeGeometry(0.09, 0.5, 3, 1, true).rotateZ(0.42).translate(0.15, 0.25, 0.05),
      new THREE.ConeGeometry(0.1, 0.54, 3, 1, true).rotateZ(-0.4).rotateX(0.25).translate(-0.14, 0.27, -0.05),
    ];
    const tuftGeo = mergeGeometries(parts) ?? parts[0];
    parts.forEach((part) => part.dispose());

    if (tufts.length > 0) {
      const mesh = new THREE.InstancedMesh(tuftGeo, coverMat, tufts.length);
      mesh.name = 'grass-tufts';
      mesh.receiveShadow = true;
      const dummy = new THREE.Object3D();
      const colorDry = new THREE.Color(0xb49d67);
      const colorOlive = new THREE.Color(0x708253);
      const c = new THREE.Color();
      for (let i = 0; i < tufts.length; i++) {
        const t = tufts[i];
        dummy.position.set(t.x, this.heightAt(t.x, t.z) - 0.03, t.z);
        dummy.rotation.set(0, t.rot, 0);
        dummy.scale.set(t.s, t.s, t.s);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        c.copy(colorOlive).lerp(colorDry, t.shade);
        mesh.setColorAt(i, c);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
    }

    const bushes: Array<{ x: number; z: number; s: number; rotY: number; shade: number }> = [];
    for (let tries = 0; tries < 1200 && bushes.length < 72; tries++) {
      const x = (rnd() * 2 - 1) * 96;
      const z = (rnd() * 2 - 1) * 96;
      const s = 0.55 + rnd() * 0.8;
      if (this.isBlocked(x, z, s * 1.15)) continue;
      bushes.push({ x, z, s, rotY: rnd() * Math.PI * 2, shade: rnd() });
    }
    if (bushes.length === 0) return;

    const bushGeo = new THREE.IcosahedronGeometry(0.58, 1);
    const bush = new THREE.InstancedMesh(bushGeo, coverMat, bushes.length);
    bush.name = 'shrubs';
    bush.castShadow = true;
    bush.receiveShadow = true;
    const dummy = new THREE.Object3D();
    const cA = new THREE.Color(0x435b41);
    const cB = new THREE.Color(0x77855a);
    const c = new THREE.Color();
    for (let i = 0; i < bushes.length; i++) {
      const b = bushes[i];
      dummy.position.set(b.x, this.heightAt(b.x, b.z) + b.s * 0.28, b.z);
      dummy.rotation.set(0, b.rotY, 0);
      dummy.scale.set(b.s * 1.15, b.s * 0.72, b.s);
      dummy.updateMatrix();
      bush.setMatrixAt(i, dummy.matrix);
      c.copy(cA).lerp(cB, b.shade);
      bush.setColorAt(i, c);
    }
    bush.instanceMatrix.needsUpdate = true;
    if (bush.instanceColor) bush.instanceColor.needsUpdate = true;
    bush.computeBoundingSphere();
    this.group.add(bush);
  }

  // -------------------------------------------------------------------------
  // Objective marker & per-frame visual state
  // -------------------------------------------------------------------------

  private buildMarker(): void {
    this.marker.name = 'objective-marker';
    this.marker.visible = false;

    this.markerRing = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.05, 6, 36), this.markerMat);
    this.markerRing.rotation.x = -Math.PI / 2;
    this.markerRing.position.y = 0.09;

    this.markerBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.16, 10, 6, 1, true),
      this.markerBeamMat,
    );
    this.markerBeam.position.y = 5;

    this.markerDiamond = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0), this.markerMat);
    this.markerDiamond.position.y = 2.55;

    this.marker.add(this.markerRing, this.markerBeam, this.markerDiamond);
    this.group.add(this.marker);

    this.waypoint.name = 'waypoint-marker';
    this.waypoint.visible = false;
    this.waypointRing = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.045, 6, 30), this.waypointMat);
    this.waypointRing.rotation.x = -Math.PI / 2;
    this.waypointRing.position.y = 0.09;
    this.waypointBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.13, 9, 6, 1, true), this.waypointBeamMat);
    this.waypointBeam.position.y = 4.5;
    this.waypointDiamond = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), this.waypointMat);
    this.waypointDiamond.position.y = 2.3;
    this.waypoint.add(this.waypointRing, this.waypointBeam, this.waypointDiamond);
    this.group.add(this.waypoint);
  }

  /** Shows or hides the cyan player waypoint at a world position (y is snapped to terrain). */
  setWaypoint(target: Vector3Like | null): void {
    if (!target) {
      this.waypoint.visible = false;
      return;
    }
    this.waypoint.visible = true;
    this.waypoint.position.set(target.x, this.heightAt(target.x, target.z), target.z);
  }

  setObjectiveMarker(target: Vector3Like | null): void {
    if (!target) {
      this.marker.visible = false;
      return;
    }
    this.marker.visible = true;
    this.marker.position.set(target.x, this.heightAt(target.x, target.z), target.z);
  }

  update(dt: number, time: number): void {
    const powered = this.generatorOn;
    for (const light of this.stationLights) light.intensity = powered ? 44 : 0;
    this.mats.lamp.emissiveIntensity = powered ? 1.9 + Math.sin(time * 2.7) * 0.08 : 0.03;

    const terminal = this.getInteractable('terminal');
    const generator = this.getInteractable('generator');

    if (this.relayOnline) {
      this.mats.terminal.emissive.setHex(TERMINAL_GREEN);
      this.mats.terminal.emissiveIntensity = 1.9;
    } else if (terminal?.enabled) {
      this.mats.terminal.emissive.setHex(TERMINAL_AMBER);
      this.mats.terminal.emissiveIntensity = 0.72 + 0.35 * Math.sin(time * 5.2);
    } else {
      this.mats.terminal.emissive.setHex(TERMINAL_RED);
      this.mats.terminal.emissiveIntensity = 0.22;
    }

    if (powered) {
      this.mats.generatorLamp.emissive.setHex(0x59e08f);
      this.mats.generatorLamp.emissiveIntensity = 1.8;
    } else if (generator?.enabled) {
      this.mats.generatorLamp.emissive.setHex(TERMINAL_AMBER);
      this.mats.generatorLamp.emissiveIntensity = 0.55 + 0.35 * Math.sin(time * 4.4);
    } else {
      this.mats.generatorLamp.emissive.setHex(TERMINAL_RED);
      this.mats.generatorLamp.emissiveIntensity = 0.18;
    }

    if (this.relayOnline) {
      this.mats.beacon.emissive.setHex(0x5ff2b5);
      this.mats.beacon.emissiveIntensity = 1.1 + 0.6 * Math.abs(Math.sin(time * 2.4));
    } else {
      this.mats.beacon.emissive.setHex(TERMINAL_RED);
      this.mats.beacon.emissiveIntensity = 0.55 + 0.5 * Math.abs(Math.sin(time * 2.1));
    }

    this.mats.supplyMark.emissiveIntensity = 0.56 + 0.25 * Math.sin(time * 2.8);
    if (this.radarDish) this.radarDish.rotation.y = time * 0.5;

    if (this.marker.visible) {
      const pulse = 1 + 0.08 * Math.sin(time * 3.4);
      this.markerRing.scale.setScalar(pulse);
      this.markerDiamond.rotation.y += dt * 1.2;
      this.markerDiamond.position.y = 2.55 + 0.12 * Math.sin(time * 2.2);
      this.markerBeamMat.opacity = 0.2 + 0.07 * Math.sin(time * 3.2);
    }

    if (this.waypoint.visible) {
      const pulse = 1 + 0.08 * Math.sin(time * 4.1 + 1.2);
      this.waypointRing.scale.setScalar(pulse);
      this.waypointDiamond.rotation.y -= dt * 1.5;
      this.waypointDiamond.position.y = 2.3 + 0.1 * Math.sin(time * 2.8);
      this.waypointBeamMat.opacity = 0.18 + 0.07 * Math.sin(time * 3.6);
    }
  }

  // -------------------------------------------------------------------------
  // Interaction, damage and reset hooks
  // -------------------------------------------------------------------------

  getInteractable(id: string): InteractableDefinition | undefined {
    return this.interactables.find((item) => item.id === id);
  }

  /** Read-only lookup used by ballistics to identify barrels and crates. */
  getProp(id: string): WorldProp | null {
    return this.props.get(id) ?? null;
  }

  setInteractableEnabled(id: string, enabled: boolean): void {
    const item = this.getInteractable(id);
    if (item) item.enabled = enabled;
  }

  /** Applies the world state change for a completed hold-to-interact. */
  useInteractable(id: string): boolean {
    const item = this.getInteractable(id);
    if (!item || !item.enabled) return false;

    switch (item.kind as InteractableKind) {
      case 'generator':
        this.generatorOn = true;
        return true;
      case 'terminal':
        this.relayOnline = true;
        return true;
      case 'supply':
        this.supplyLid.rotation.x = -1.05;
        return true;
      default:
        return false;
    }
  }

  /** Damages destructible props in a blast radius and returns the ones destroyed. */
  damagePropsInRadius(center: Vector3Like, radius: number, damage: number): WorldProp[] {
    const destroyed: WorldProp[] = [];
    for (const prop of this.props.values()) {
      if (prop.destroyed) continue;
      if (Math.hypot(prop.position.x - center.x, prop.position.z - center.z) > radius) continue;
      if (this.damageProp(prop.id, damage)) destroyed.push(prop);
    }
    return destroyed;
  }

  /** Future ballistics hook: removes a destructible prop and its collider at zero HP. */
  damageProp(id: string, amount: number): boolean {
    const prop = this.props.get(id);
    if (!prop || prop.destroyed) return false;
    prop.hp -= Math.max(0, amount);
    if (prop.hp > 0) return false;

    prop.destroyed = true;
    const handle = prop.colliderHandle;
    prop.colliderHandle = null;
    if (handle !== null) this.physics.removeCollider(handle);
    this.group.remove(prop.mesh);
    return true;
  }

  reset(): void {
    this.generatorOn = false;
    this.relayOnline = false;
    if (this.supplyLid) this.supplyLid.rotation.x = 0;
    this.marker.visible = false;
    this.waypoint.visible = false;

    // Rebuild destroyed crates and barrels: same mesh, fresh HP, recreated collider.
    for (const prop of this.props.values()) {
      prop.hp = prop.maxHp;
      if (!prop.destroyed) continue;
      prop.destroyed = false;
      this.group.add(prop.mesh);
      if (prop.colliderSpec.type === 'box') {
        prop.colliderHandle = this.physics.createStaticBox(prop.position, prop.colliderSpec.halfExtents, {
          rotationY: prop.colliderSpec.rotationY,
          surface: prop.surface,
          kind: 'prop',
          propId: prop.id,
        });
      } else {
        prop.colliderHandle = this.physics.createStaticCylinder(prop.position, prop.colliderSpec.radius, prop.colliderSpec.halfHeight, {
          surface: prop.surface,
          kind: 'prop',
          propId: prop.id,
        });
      }
    }

    for (const item of this.interactables) {
      item.enabled = item.kind === 'generator' || item.kind === 'supply';
    }
    for (const light of this.stationLights) light.intensity = 0;
  }
}
