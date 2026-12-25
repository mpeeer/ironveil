import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Physics } from '../core/Physics';
import { getFloraGeometry, getProp, type PropAssetName } from '../assets/AssetLibrary';
import type {
  FoliageZone,
  InteractableDefinition,
  InteractableKind,
  LightZone,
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
  stone: THREE.MeshStandardMaterial;
  stoneDark: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  plywood: THREE.MeshStandardMaterial;
  canvas: THREE.MeshStandardMaterial;
}

export type PropColliderSpec =
  | { type: 'box'; halfExtents: Vector3Like; rotationY: number }
  | { type: 'cylinder'; radius: number; halfHeight: number };

export interface EnvironmentBuildState {
  generatorOn: boolean;
  relayOnline: boolean;
  supplyOpen: boolean;
  props: Record<string, { destroyed: boolean; hp: number }>;
}

type ThinMaterial = 'glass' | 'plywood' | 'canvas';

/** Snapshot of one thin breakaway object (glass pane, plywood panel or canvas sheet). */
export interface ThinPropState {
  id: string;
  kind: PropKind;
  surface: SurfaceKind;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  decals: number;
}

interface FlutterState {
  mesh: THREE.Mesh;
  base: Float32Array;
  phase: number;
  halfHeight: number;
  /** Decays to zero; strikes and blasts make the sheet swing. */
  kick: number;
}

interface DebrisPiece {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  spin: number;
  life: number;
  maxLife: number;
  gravity: number;
  landed: boolean;
}

export interface WorldProp {
  id: string;
  kind: PropKind;
  mesh: THREE.Object3D;
  colliderHandle: number | null;
  colliderSpec: PropColliderSpec;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  position: Vector3Like;
  surface: SurfaceKind;
  /** Local-space holder for bullet-hole, crack and rip decals (created on the first strike). */
  decals?: THREE.Group;
  /** Canvas sheets flutter in the wind and swing after strikes; other props have none. */
  flutter?: FlutterState;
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

const NO_LIGHTS: readonly LightZone[] = [];
const MARKER_AMBER = 0xffb454;
const TERMINAL_GREEN = 0x58e39a;
const TERMINAL_AMBER = 0xffb04a;
const TERMINAL_RED = 0xff5a47;

/** Approximate collider footprints for squad-kit props (metres at scale 1). */
const PROP_COLLIDERS: Partial<Record<PropAssetName, [number, number, number]>> = {
  prop_lamp: [0.3, 2.6, 0.3],
  prop_sign: [0.9, 2.4, 0.22],
  prop_fence: [1.94, 1.15, 0.22],
  prop_generator: [1.7, 1.55, 1.05],
  prop_terminal: [0.8, 0.98, 0.6],
  prop_pipes: [2.4, 1.45, 0.36],
  prop_chest: [0.92, 0.84, 0.56],
  prop_table: [1.5, 0.78, 0.95],
  prop_chair: [0.5, 0.9, 0.5],
  prop_barrel: [0.64, 0.92, 0.64],
  prop_crate: [0.92, 0.92, 0.92],
  prop_rock: [1.5, 0.8, 1.1],
  prop_tree: [0.5, 2.4, 0.5],
  prop_bush: [0.8, 0.7, 0.7],
  prop_sandbags: [1.7, 0.78, 0.7],
};

/** Rotates a local (x, z) offset around Y, matching THREE.Object3D.rotation.y. */
function rotatePoint(cx: number, cz: number, lx: number, lz: number, rotY: number): { x: number; z: number } {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  return { x: cx + cos * lx + sin * lz, z: cz - sin * lx + cos * lz };
}

/** Thin objects that rounds punch through and that break easily. */
function isThinPropKind(kind: PropKind): boolean {
  return kind === 'glass' || kind === 'panel' || kind === 'tarp';
}

const UNIT_Z = new THREE.Vector3(0, 0, 1);
/** Upper bound on strike decals per prop, so sustained fire cannot grow draw calls without limit. */
const MAX_PROP_DECALS = 10;
/** Upper bound on loose shards, splinters and cloth scraps in the scene. */
const MAX_DEBRIS = 90;

/** Procedural decal texture: a ragged bullet hole or a spider-web glass crack (white on alpha). */
function makeDecalTexture(kind: 'hole' | 'crack'): THREE.CanvasTexture {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const c = size / 2;
    if (kind === 'hole') {
      // Pale splintered rim around a dark core, so the hole reads on dark wood and canvas.
      const core = ctx.createRadialGradient(c, c, 1, c, c, size * 0.38);
      core.addColorStop(0, 'rgba(214,196,158,1)');
      core.addColorStop(0.75, 'rgba(198,178,138,0.9)');
      core.addColorStop(1, 'rgba(198,178,138,0)');
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(c, c, size * 0.38, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(206,188,150,0.92)';
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 + 0.35;
        const r = size * (0.28 + ((i * 37) % 11) / 40);
        ctx.beginPath();
        ctx.arc(c + Math.cos(a) * r, c + Math.sin(a) * r, size * (0.04 + ((i * 13) % 5) / 100), 0, Math.PI * 2);
        ctx.fill();
      }
      const hole = ctx.createRadialGradient(c, c, 1, c, c, size * 0.24);
      hole.addColorStop(0, 'rgba(10,8,6,1)');
      hole.addColorStop(0.6, 'rgba(16,12,9,1)');
      hole.addColorStop(0.86, 'rgba(16,12,9,0.85)');
      hole.addColorStop(1, 'rgba(16,12,9,0)');
      ctx.fillStyle = hole;
      ctx.beginPath();
      ctx.arc(c, c, size * 0.24, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineCap = 'round';
      for (let i = 0; i < 11; i++) {
        const a = (i / 11) * Math.PI * 2 + (i % 3) * 0.14;
        const len = size * (0.26 + ((i * 29) % 9) / 18);
        ctx.lineWidth = i % 2 === 0 ? 2.2 : 1.3;
        ctx.beginPath();
        ctx.moveTo(c, c);
        const mx = c + Math.cos(a) * len * 0.5;
        const my = c + Math.sin(a) * len * 0.5;
        ctx.lineTo(mx + Math.cos(a + 0.22) * len * 0.06, my + Math.sin(a + 0.22) * len * 0.06);
        ctx.lineTo(c + Math.cos(a - 0.07) * len, c + Math.sin(a - 0.07) * len);
        ctx.stroke();
      }
      for (const ring of [0.2, 0.35, 0.44]) {
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (let i = 0; i <= 11; i++) {
          const a = (i / 11) * Math.PI * 2;
          const r = size * ring * (0.88 + ((i * 7) % 5) / 26);
          const x = c + Math.cos(a) * r;
          const y = c + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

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
  /** Shared resources for strike decals (holes, cracks, rips) attached to props. */
  private readonly decalGeometry = new THREE.PlaneGeometry(1, 1);
  private holeDecalMat: THREE.MeshBasicMaterial | null = null;
  private crackDecalMat: THREE.MeshBasicMaterial | null = null;
  private readonly decalRandom = mulberry32(0x51a7e);
  /** Loose shards, splinters and cloth scraps thrown out when a thin prop breaks. */
  private readonly debris: DebrisPiece[] = [];
  private readonly shardGeometry = new THREE.TetrahedronGeometry(1, 0);
  private shardMats: { glass: THREE.Material; wood: THREE.Material; fabric: THREE.Material } | null = null;
  private readonly stationLights: THREE.PointLight[] = [];
  /** Ground-plane concealment from bushes, wheat, tall grass, tree canopies and camo nets. */
  private readonly foliageZones: FoliageZone[] = [];
  /** Lamp pools that expose a target while the generator runs. */
  private readonly lightZones: LightZone[] = [];

  private supplyLid!: THREE.Group;
  private radarDish: THREE.Group | null = null;
  private generatorOn = false;
  private relayOnline = false;
  private supplyOpen = false;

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
    this.buildBreakawayObjects();
    this.buildSupplyCache();
    this.buildHelipad();
    this.buildStagingCamp();
    this.buildTacticalWorks();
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
      stone: std(0x817b6d, 0.98),
      stoneDark: std(0x676156, 0.98),
      steel: std(0x343a3d, 0.6, 0.35),
      glass: new THREE.MeshStandardMaterial({
        color: 0xcfe6ea,
        roughness: 0.08,
        metalness: 0.1,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        depthWrite: false,
        emissive: 0x2c4046,
        emissiveIntensity: 0.35,
        flatShading: true,
      }),
      plywood: std(0xa27e4d, 0.93),
      canvas: new THREE.MeshStandardMaterial({
        color: 0x76744e,
        roughness: 0.99,
        metalness: 0,
        side: THREE.DoubleSide,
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
    const grassLow = new THREE.Color(0x465c3c);
    const grass = new THREE.Color(0x63744d);
    const dry = new THREE.Color(0x998760);
    const field = new THREE.Color(0xa69562);
    const earth = new THREE.Color(0x6b5b46);
    const rock = new THREE.Color(0x7c776d);
    const peak = new THREE.Color(0x999284);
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
      c.lerp(dry, clamp01((patch - 0.45) * 3.2) * 0.9);
      // Farm strips in the two southern fields give the valley a worked, rural read.
      const westField = x > -38 && x < -13 && z > 16 && z < 38;
      const eastField = x > 19 && x < 38 && z > 15 && z < 33;
      if (westField || eastField) {
        const row = Math.sin((westField ? (x + z * 0.25) * 1.35 : (x - z * 0.25) * 1.35)) * 0.5 + 0.5;
        const edge = westField
          ? smoothstep(16, 21, z) * (1 - smoothstep(33, 38, z)) * smoothstep(-38, -34, x) * (1 - smoothstep(-17, -13, x))
          : smoothstep(15, 19, z) * (1 - smoothstep(29, 33, z)) * smoothstep(19, 22, x) * (1 - smoothstep(34, 38, x));
        c.lerp(field, clamp01(edge * (0.35 + 0.5 * row)));
        c.lerp(earth, clamp01(edge * 0.22 * (1 - row)));
      }
      c.lerp(rock, clamp01(slope * 1.05 - 0.06));
      const ridge = clamp01((y - this.stationY - 4.5) / 19);
      c.lerp(peak, ridge * clamp01(slope * 0.8 + 0.22) * 0.7);
      const padWear = 1 - smoothstep(18, 34, Math.hypot(x, z + 14));
      c.lerp(earth, padWear * 0.2 * (0.5 + grain * 0.5));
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

    const buildRibbon = (halfWidth: number, lateral: number, lift: number, material: THREE.Material, name: string): void => {
      const positions: number[] = [];
      const indices: number[] = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const z = lerp(zStart, zEnd, t);
        const x = Math.sin(t * Math.PI * 1.15) * 0.85;
        const slope = (Math.cos(t * Math.PI * 1.15) * Math.PI * 1.15 * 0.85) / (zStart - zEnd);
        const nLen = Math.hypot(1, slope) || 1;
        const nx = 1 / nLen;
        const nz = -slope / nLen;
        const cx = x + nx * lateral;
        const cz = z + nz * lateral;
        const y = this.heightAt(cx, cz) + lift;
        positions.push(cx - nx * halfWidth, y, cz - nz * halfWidth, cx + nx * halfWidth, y, cz + nz * halfWidth);
        if (i < steps) {
          const a = i * 2;
          indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, material);
      mesh.name = name;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    };

    const shoulderMat = new THREE.MeshStandardMaterial({ color: 0x6e604b, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const trackMat = new THREE.MeshStandardMaterial({ color: 0x665640, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    buildRibbon(3.05, 0, 0.03, shoulderMat, 'road-shoulder');
    buildRibbon(2.2, 0, 0.055, this.mats.road, 'valley-road');
    buildRibbon(0.2, -0.85, 0.066, trackMat, 'road-rut-left');
    buildRibbon(0.2, 0.85, 0.066, trackMat, 'road-rut-right');
  }

  // -------------------------------------------------------------------------
  // Station, terminal, generator, lights and supply cache
  // -------------------------------------------------------------------------

  private buildStation(): void {
    const b = this.stationY;

    // Command post: concrete walls with two glass windows in the rear wall, a roof and two open-front posts.
    this.addBox({ x: -6.25, z: -30.55, w: 2.7, h: 4.0, d: 0.5, baseY: b, material: this.mats.concrete, surface: 'concrete' });
    this.addBox({ x: 0, z: -30.55, w: 4.6, h: 4.0, d: 0.5, baseY: b, material: this.mats.concrete, surface: 'concrete' });
    this.addBox({ x: 6.25, z: -30.55, w: 2.7, h: 4.0, d: 0.5, baseY: b, material: this.mats.concrete, surface: 'concrete' });
    for (const wx of [-3.6, 3.6]) {
      // Sill below and lintel above each window opening; a glass pane fills the gap.
      this.addBox({ x: wx, z: -30.55, w: 2.6, h: 1.15, d: 0.5, baseY: b, material: this.mats.concrete, surface: 'concrete' });
      this.addBox({ x: wx, z: -30.55, w: 2.6, h: 1.25, d: 0.5, baseY: b, y: 2.75, material: this.mats.concrete, surface: 'concrete' });
      this.addBreakaway({
        id: `window-post-${wx < 0 ? 'w' : 'e'}`,
        x: wx,
        z: -30.55,
        baseY: b,
        width: 2.6,
        height: 1.6,
        bottom: 1.15,
        material: 'glass',
        frame: 'none',
      });
    }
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
        repeatable: true,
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
    this.lightZones.push({ x, y: baseY + 4.95, z, r: 21 });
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
    this.assetSandbagWall(-6.8, 55.0, 0.16);
    this.assetSandbagWall(6.9, 53.2, -0.18);
    // Forward fighting positions on the south edge of the pad watch the approach.
    this.assetSandbagWall(-9.4, -4.6, 0.2);
    this.assetSandbagWall(9.6, -4.3, -0.22);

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

  // -------------------------------------------------------------------------
  // Thin breakaway objects: glass panes, plywood panels and canvas sheets
  // -------------------------------------------------------------------------

  /**
   * Places the free-standing thin objects: a steel-framed glass wind screen on
   * the pad, a plywood hoarding at the checkpoint and two canvas wind breaks.
   * The command post windows are built with the station walls.
   */
  private buildBreakawayObjects(): void {
    // Glass wind screen on the west side of the pad: two steel-framed panes.
    const screenX = -12.4;
    const screenZ = -13.4;
    const screenRot = Math.PI / 2;
    for (const side of [-1, 1]) {
      const p = rotatePoint(screenX, screenZ, side * 1.0, 0, screenRot);
      this.addBreakaway({
        id: `glass-screen-${side < 0 ? 's' : 'n'}`,
        x: p.x,
        z: p.z,
        width: 1.9,
        height: 2.05,
        bottom: 0.2,
        material: 'glass',
        rotY: screenRot,
        frame: 'steel',
      });
    }
    this.reserve(screenX, screenZ, 2.8);

    // Plywood hoarding by the approach checkpoint: two timber-framed panels.
    // Kept clear of both convoy routes: route_k7_south runs about 2.6 m south-east of here.
    const hoardX = -6.9;
    const hoardZ = 40.0;
    const hoardRot = 0.22;
    for (const side of [-1, 1]) {
      const p = rotatePoint(hoardX, hoardZ, side * 0.9, 0, hoardRot);
      this.addBreakaway({
        id: `plywood-checkpoint-${side < 0 ? 'w' : 'e'}`,
        x: p.x,
        z: p.z,
        width: 1.7,
        height: 2.0,
        bottom: 0.14,
        material: 'plywood',
        rotY: hoardRot,
        frame: 'timber',
      });
    }
    this.reserve(hoardX, hoardZ, 2.4);

    // Canvas wind breaks: one beside the road at the staging camp, one by the helipad.
    this.addBreakaway({
      id: 'tarp-staging',
      x: -3.9,
      z: 60.0,
      width: 3.0,
      height: 1.85,
      bottom: 0.4,
      material: 'canvas',
      rotY: Math.PI / 2 + 0.06,
      frame: 'poles',
      reserveRadius: 2.0,
    });
    this.addBreakaway({
      id: 'tarp-helipad',
      x: -20.6,
      z: 1.2,
      width: 2.8,
      height: 1.75,
      bottom: 0.4,
      material: 'canvas',
      rotY: 1.1,
      frame: 'poles',
      reserveRadius: 2.0,
    });
  }

  /**
   * Adds a thin object that rounds pass through. The fill (glass, plywood or
   * canvas) is the destructible prop; the frame around it stays in the world
   * when the fill breaks, leaving an open gap for sight and movement.
   */
  private addBreakaway(opts: {
    id: string;
    x: number;
    z: number;
    width: number;
    height: number;
    material: ThinMaterial;
    rotY?: number;
    baseY?: number;
    /** Height of the bottom edge above the base. */
    bottom?: number;
    frame?: 'steel' | 'timber' | 'poles' | 'none';
    reserveRadius?: number;
  }): WorldProp {
    const rotY = opts.rotY ?? 0;
    const base = opts.baseY ?? this.heightAt(opts.x, opts.z);
    const bottom = opts.bottom ?? 0.12;
    const w = opts.width;
    const h = opts.height;
    const centerY = base + bottom + h * 0.5;
    const material = opts.material;
    const surface: SurfaceKind = material === 'glass' ? 'glass' : material === 'canvas' ? 'fabric' : 'wood';
    const kind: PropKind = material === 'glass' ? 'glass' : material === 'canvas' ? 'tarp' : 'panel';
    const thickness = material === 'canvas' ? 0.03 : material === 'glass' ? 0.035 : 0.04;
    const hp = material === 'glass' ? 55 : material === 'plywood' ? 50 : 38;

    const holder = new THREE.Group();
    holder.position.set(opts.x, centerY, opts.z);
    holder.rotation.y = rotY;

    let flutter: FlutterState | undefined;
    if (material === 'canvas') {
      const geometry = new THREE.PlaneGeometry(w - 0.14, h, 6, 4);
      const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
      flutter = {
        mesh: new THREE.Mesh(geometry, this.mats.canvas),
        base: new Float32Array(pos.array),
        phase: (opts.x * 0.7 + opts.z * 0.3) % 6.28,
        halfHeight: h * 0.5,
        kick: 0,
      };
      flutter.mesh.castShadow = true;
      flutter.mesh.receiveShadow = true;
      holder.add(flutter.mesh);
    } else {
      const fill = this.boxMesh(w, h, thickness, material === 'glass' ? this.mats.glass : this.mats.plywood);
      fill.castShadow = material !== 'glass';
      fill.receiveShadow = material !== 'glass';
      holder.add(fill);
    }
    this.group.add(holder);

    const frameStyle = opts.frame ?? (material === 'glass' ? 'steel' : material === 'plywood' ? 'timber' : 'poles');
    this.buildBreakawayFrame(frameStyle, opts.x, base, opts.z, w, h, bottom, rotY);

    const handle = this.physics.createStaticBox(
      { x: opts.x, y: centerY, z: opts.z },
      { x: w * 0.5, y: h * 0.5, z: thickness * 0.5 },
      { rotationY: rotY, surface, kind: 'prop', propId: opts.id },
    );
    const prop: WorldProp = {
      id: opts.id,
      kind,
      mesh: holder,
      colliderHandle: handle,
      colliderSpec: {
        type: 'box',
        halfExtents: { x: w * 0.5, y: h * 0.5, z: thickness * 0.5 },
        rotationY: rotY,
      },
      hp,
      maxHp: hp,
      destroyed: false,
      position: { x: opts.x, y: centerY, z: opts.z },
      surface,
    };
    if (flutter) prop.flutter = flutter;
    this.props.set(opts.id, prop);
    if (opts.reserveRadius) this.reserve(opts.x, opts.z, opts.reserveRadius);
    return prop;
  }

  /** Static posts, rails and braces around a breakaway fill; they survive when the fill breaks. */
  private buildBreakawayFrame(
    style: 'steel' | 'timber' | 'poles' | 'none',
    x: number,
    base: number,
    z: number,
    w: number,
    h: number,
    bottom: number,
    rotY: number,
  ): void {
    if (style === 'none') return;
    const g = new THREE.Group();
    g.name = 'breakaway-frame';
    g.position.set(x, base, z);
    g.rotation.y = rotY;
    const add = (sw: number, sh: number, sd: number, mat: THREE.Material, px: number, py: number, pz = 0): void => {
      const mesh = this.boxMesh(sw, sh, sd, mat);
      mesh.position.set(px, py, pz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
    };
    const top = bottom + h;

    if (style === 'steel') {
      const mat = this.mats.metalDark;
      const post = 0.085;
      const postH = top + 0.2;
      for (const side of [-1, 1]) {
        const px = side * (w * 0.5 + post * 0.5);
        add(post, postH, post, mat, px, postH * 0.5);
        add(0.26, 0.035, 0.26, mat, px, 0.018);
      }
      add(w + post * 2, 0.09, 0.1, mat, 0, top + 0.045);
      add(w + post * 2, 0.07, 0.1, mat, 0, bottom - 0.035);
      // One flat mullion bar sits just behind the glass and divides the pane in half.
      add(0.05, h, 0.06, mat, 0, bottom + h * 0.5, -0.05);
    } else if (style === 'timber') {
      const mat = this.mats.pole;
      const post = 0.11;
      const postH = top + 0.16;
      for (const side of [-1, 1]) {
        add(post, postH, post, mat, side * (w * 0.5 + post * 0.4), postH * 0.5);
      }
      add(w + post * 2.2, 0.1, 0.09, mat, 0, bottom - 0.05);
      add(w + post * 2.2, 0.1, 0.09, mat, 0, top + 0.05);
      // Diagonal brace nailed across the back of the panel.
      const brace = this.boxMesh(Math.hypot(w, h) * 0.92, 0.085, 0.06, this.mats.plywood);
      brace.position.set(0, bottom + h * 0.5, -0.058);
      brace.rotation.z = Math.atan2(h, w);
      brace.castShadow = true;
      g.add(brace);
    } else {
      const mat = this.mats.pole;
      const post = 0.085;
      const postH = top + 0.34;
      for (const side of [-1, 1]) {
        add(post, postH, post, mat, side * (w * 0.5 + 0.02), postH * 0.5);
      }
      // Top bar the canvas hangs from.
      add(w + 0.36, 0.075, 0.075, mat, 0, top + 0.035);
    }
    this.group.add(g);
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
      const centerY = base + i * size + size * 0.5;
      const holder = new THREE.Group();
      const model = getProp('prop_crate');
      model.scale.setScalar(size / 0.8);
      holder.add(model);
      holder.position.set(x, base + i * size, z);
      holder.rotation.y = rot + i * 0.16;
      this.group.add(holder);

      const handle = this.physics.createStaticBox(
        { x, y: centerY, z },
        { x: size * 0.5, y: size * 0.5, z: size * 0.5 },
        {
          rotationY: holder.rotation.y,
          surface: 'wood',
          kind: 'prop',
          propId: `${id}-${i}`,
        },
      );
      this.props.set(`${id}-${i}`, {
        id: `${id}-${i}`,
        kind: 'crate',
        mesh: holder,
        colliderHandle: handle,
        colliderSpec: {
          type: 'box',
          halfExtents: { x: size * 0.5, y: size * 0.5, z: size * 0.5 },
          rotationY: holder.rotation.y,
        },
        hp: 55,
        maxHp: 55,
        destroyed: false,
        position: { x, y: centerY, z },
        surface: 'wood',
      });
    }
    this.reserve(x, z, 1.7);
  }

  private addBarrel(id: string, x: number, z: number): void {
    const base = this.heightAt(x, z);
    const radius = 0.33;
    const height = 0.95;
    const centerY = base + height * 0.5;

    const holder = new THREE.Group();
    const model = getProp('prop_barrel');
    model.scale.setScalar(height / 0.88);
    holder.add(model);
    holder.position.set(x, base, z);
    holder.rotation.y = (x * 1.7 + z * 0.9) % Math.PI;
    this.group.add(holder);

    const handle = this.physics.createStaticCylinder(
      { x, y: centerY, z },
      radius,
      height * 0.5,
      { surface: 'drum', kind: 'prop', propId: id },
    );
    this.props.set(id, {
      id,
      kind: 'barrel',
      mesh: holder,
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
  // Instanced scenery + CC0 asset props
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

  /** Places a squad-kit prop on the terrain (base at ground level) with an optional box collider. */
  private addProp(
    name: PropAssetName,
    x: number,
    z: number,
    rotY = 0,
    scale: number | [number, number, number] = 1,
    opts: {
      baseY?: number;
      collide?: boolean;
      collider?: [number, number, number];
      surface?: SurfaceKind;
      reserveRadius?: number;
    } = {},
  ): THREE.Group {
    const [sx, sy, sz] = Array.isArray(scale) ? scale : [scale, scale, scale];
    const base = opts.baseY ?? this.heightAt(x, z);
    const holder = new THREE.Group();
    const model = getProp(name);
    model.scale.set(sx, sy, sz);
    holder.add(model);
    holder.position.set(x, base, z);
    holder.rotation.y = rotY;
    this.group.add(holder);

    const dims = opts.collider ?? PROP_COLLIDERS[name];
    if (dims && opts.collide !== false) {
      const [w, h, d] = dims;
      const hh = h * sy * 0.5;
      this.physics.createStaticBox(
        { x, y: base + hh, z },
        { x: (w * sx) * 0.5, y: hh, z: (d * sz) * 0.5 },
        { rotationY: rotY, surface: opts.surface ?? 'wood', kind: 'structure' },
      );
    }
    if (opts.reserveRadius) this.reserve(x, z, opts.reserveRadius);
    return holder;
  }

  /** Renders a Quaternius flora mesh as one InstancedMesh with per-instance tint variation. */
  private addFlora(
    name: string,
    items: Array<{ x: number; z: number; s: number; rot: number; tint?: number }>,
    opts: {
      name?: string;
      doubleSided?: boolean;
      castShadow?: boolean;
      yOffset?: number;
      warmth?: number;
    } = {},
  ): THREE.InstancedMesh | null {
    if (items.length === 0) return null;
    const geometry = getFloraGeometry(name);
    if (!geometry) return null;
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.97,
      metalness: 0,
      flatShading: true,
      side: opts.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    });
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    mesh.name = opts.name ?? `flora-${name}`;
    mesh.castShadow = opts.castShadow ?? true;
    mesh.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const warmth = opts.warmth ?? 0.06;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      dummy.position.set(item.x, this.heightAt(item.x, item.z) + (opts.yOffset ?? 0), item.z);
      dummy.rotation.set(0, item.rot, 0);
      dummy.scale.setScalar(item.s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      const t = item.tint ?? 0.5;
      const v = 0.8 + t * 0.2;
      color.setRGB(v, v * (0.96 + warmth * 0.4), v * (0.88 + (1 - t) * 0.16));
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    this.group.add(mesh);
    return mesh;
  }

  // -------------------------------------------------------------------------
  // Tactical works: watchtowers, camo nets, field walls, poles and checkpoint
  // -------------------------------------------------------------------------

  private buildTacticalWorks(): void {
    // Overwatch towers just outside the pad; their lamps wake with the generator.
    this.buildWatchtower(-20.8, -18.6, 0.35);
    this.buildWatchtower(21.4, -13.2, Math.PI + 0.3);

    // Camouflage netting over the supply point and the staging command table.
    this.buildCamoNet(15.5, 8.6, 5.8, 4.8, 0.06, this.heightAt(15.5, 8.6));
    this.reserve(15.5, 8.6, 4.2);
    this.buildCamoNet(3.6, 62.6, 4.6, 3.6, 0.1, this.heightAt(3.6, 62.6));
    this.reserve(3.6, 62.6, 3.4);

    // Staging area: briefing table, lamp, crates and a route sign.
    this.addProp('prop_table', 3.7, 62.7, 0.08, 1.15, { collide: true });
    this.addProp('prop_chair', 2.15, 62.3, 1.4, 1.1, { collide: false });
    this.addProp('prop_chair', 5.15, 63.6, -2.0, 1.1, { collide: false });
    this.addProp('prop_lamp', 0.6, 62.3, 0.4, 1.2, { reserveRadius: 0.9 });
    this.crateStack('dress-crate-staging', -5.9, 61.7, 1, 0.4);
    this.addProp('prop_sign', 8.5, 58.6, -0.1, 1.1, { reserveRadius: 1.0 });

    // Approach checkpoint on the shoulders of the valley road.
    this.addProp('prop_sign', 4.7, 48.9, -0.18, 1.1, { reserveRadius: 1.0 });
    this.addProp('prop_lamp', -4.6, 49.2, 0.4, 1.15, { reserveRadius: 0.9 });
    this.addProp('prop_fence', 7.1, 51.5, 0.32, 1.2, { reserveRadius: 1.1 });
    this.addProp('prop_fence', -7.3, 50.8, -0.22, 1.2, { reserveRadius: 1.1 });
    this.addBarrel('dress-barrel-check-1', 3.9, 47.6);
    this.addBarrel('dress-barrel-check-2', -4.0, 46.7);

    // Station pad: secondary generator, console, pipe run, lamps and supply clutter.
    this.addProp('prop_generator', -10.6, -26.2, 0.25, 1.0, { surface: 'metal', reserveRadius: 1.9 });
    this.addProp('prop_terminal', 3.6, -26.3, 0, 1.1, { surface: 'metal', reserveRadius: 1.3 });
    this.addProp('prop_pipes', 8.4, -29.3, 0.08, 1.0, { surface: 'metal', reserveRadius: 2.0 });
    this.addProp('prop_lamp', 14.2, -18.8, 0.3, 1.25, { reserveRadius: 0.9 });
    this.addProp('prop_lamp', -9.4, -21.8, -0.2, 1.25, { reserveRadius: 0.9 });
    this.crateStack('dress-crate-pad-1', 8.0, -17.2, 1, 0.2);
    this.crateStack('dress-crate-pad-2', -17.6, -21.6, 1, 0.3);
    this.addBarrel('dress-barrel-pad-1', -19.1, -20.3);
    this.addProp('prop_chest', 6.1, -25.2, 0, 1.1, { reserveRadius: 1.0 });

    // Mid-valley dressing: paddock fence, sign, crates and boulders.
    this.addProp('prop_fence', -21.8, 11.2, 1.18, 1.2, { reserveRadius: 1.1 });
    this.addProp('prop_fence', -23.6, 13.4, 1.1, 1.2, { reserveRadius: 1.1 });
    this.addProp('prop_fence', -19.8, 9.0, 1.22, 1.2, { reserveRadius: 1.1 });
    this.addBarrel('dress-barrel-field-1', -11.0, 13.0);
    this.crateStack('dress-crate-field-1', 17.2, 21.3, 1, -0.2);
    this.addProp('prop_sign', -4.9, 33.6, 0.12, 1.0, { reserveRadius: 1.0 });
    this.addProp('prop_rock', -24.2, 20.4, 0.6, [1.6, 1.5, 1.6], { surface: 'rock', reserveRadius: 1.8 });
    this.addProp('prop_rock', 25.6, 28.4, 2.1, [1.4, 1.3, 1.4], { surface: 'rock', reserveRadius: 1.6 });

    // Broken dry-stone field walls shape the two farm strips and give waist-high cover.
    this.buildStoneWall(-37.0, 23.5, -25.5, 25.2);
    this.buildStoneWall(-21.5, 25.9, -13.4, 25.6);
    this.buildStoneWall(20.5, 20.2, 29.5, 22.0);
    this.buildStoneWall(32.6, 22.5, 37.5, 23.4);
    this.buildStoneWall(-27.5, 38.5, -19.5, 36.0);

    // Telegraph poles march down the road shoulder.
    this.buildUtilityPoles();
  }

  private buildWatchtower(x: number, z: number, rotY: number): void {
    const base = this.heightAt(x, z);
    const g = new THREE.Group();
    g.name = 'watchtower';
    g.position.set(x, base, z);
    g.rotation.y = rotY;

    const add = (w: number, h: number, d: number, material: THREE.Material, px: number, py: number, pz: number, rz = 0, rx = 0): THREE.Mesh => {
      const mesh = this.boxMesh(w, h, d, material);
      mesh.position.set(px, py, pz);
      mesh.rotation.z = rz;
      mesh.rotation.x = rx;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
      return mesh;
    };

    // Legs and cross-bracing.
    for (const sx of [-0.95, 0.95]) {
      for (const sz of [-0.95, 0.95]) add(0.17, 4.7, 0.17, this.mats.metalDark, sx, 2.35, sz);
    }
    for (const sz of [-0.99, 0.99]) {
      add(2.75, 0.085, 0.085, this.mats.metalOlive, 0, 1.9, sz, 0.72);
      add(2.75, 0.085, 0.085, this.mats.metalOlive, 0, 1.9, sz, -0.72);
      add(2.75, 0.085, 0.085, this.mats.metalOlive, 0, 3.45, sz, 0.72);
      add(2.75, 0.085, 0.085, this.mats.metalOlive, 0, 3.45, sz, -0.72);
    }
    for (const sx of [-0.99, 0.99]) {
      add(0.085, 0.085, 2.75, this.mats.metalOlive, sx, 2.68, 0, 0, 0.72);
      add(0.085, 0.085, 2.75, this.mats.metalOlive, sx, 2.68, 0, 0, -0.72);
    }

    // Platform, sandbag parapet and roof.
    add(2.9, 0.16, 2.9, this.mats.hesco, 0, 4.72, 0);
    add(2.75, 0.66, 0.22, this.mats.sandbag, 0, 5.13, 1.32);
    add(0.22, 0.66, 2.75, this.mats.sandbag, -1.32, 5.13, 0);
    add(0.22, 0.66, 2.75, this.mats.sandbag, 1.32, 5.13, 0);
    add(2.75, 0.2, 0.16, this.mats.sandbagDark, 0, 4.92, -1.3);
    for (const sx of [-1.22, 1.22]) {
      for (const sz of [-1.22, 1.22]) add(0.1, 1.75, 0.1, this.mats.metalDark, sx, 5.65, sz);
    }
    add(3.3, 0.12, 3.3, this.mats.roof, 0, 6.58, 0, 0.05);

    // Ladder on the rear face.
    add(0.07, 4.3, 0.07, this.mats.metalOlive, -0.28, 2.35, -1.42);
    add(0.07, 4.3, 0.07, this.mats.metalOlive, 0.28, 2.35, -1.42);
    for (let i = 0; i < 9; i++) add(0.56, 0.055, 0.055, this.mats.metalDark, 0, 0.5 + i * 0.46, -1.42);

    // Searchlight on the front rail (shares the generator power state).
    add(0.08, 0.46, 0.08, this.mats.steel, 0.82, 5.5, 1.16);
    add(0.44, 0.24, 0.32, this.mats.lamp, 0.82, 5.76, 1.16);

    this.group.add(g);

    for (const sx of [-0.95, 0.95]) {
      for (const sz of [-0.95, 0.95]) {
        const p = rotatePoint(x, z, sx, sz, rotY);
        this.physics.createStaticBox(
          { x: p.x, y: base + 2.35, z: p.z },
          { x: 0.1, y: 2.35, z: 0.1 },
          { rotationY: rotY, surface: 'metal', kind: 'structure' },
        );
      }
    }
    this.physics.createStaticBox(
      { x, y: base + 4.8, z },
      { x: 1.55, y: 0.38, z: 1.55 },
      { rotationY: rotY, surface: 'wood', kind: 'structure' },
    );
    this.physics.createStaticBox(
      { x, y: base + 6.6, z },
      { x: 1.65, y: 0.1, z: 1.65 },
      { rotationY: rotY, surface: 'metal', kind: 'structure' },
    );

    const lamp = rotatePoint(x, z, 0.82, 1.3, rotY);
    const light = new THREE.PointLight(0xffd39a, 0, 27, 1.9);
    light.position.set(lamp.x, base + 5.6, lamp.z);
    this.group.add(light);
    this.stationLights.push(light);
    this.lightZones.push({ x: lamp.x, y: base + 5.6, z: lamp.z, r: 20 });
    this.reserve(x, z, 2.7);
  }

  private buildCamoNet(cx: number, cz: number, width: number, depth: number, rotY: number, baseY: number): void {
    const g = new THREE.Group();
    g.name = 'camo-net';
    g.position.set(cx, baseY, cz);
    g.rotation.y = rotY;

    // Three overlapping circles approximate the shaded rectangle under the net.
    for (const ox of [-width * 0.3, 0, width * 0.3]) {
      const p = rotatePoint(cx, cz, ox, 0, rotY);
      this.foliageZones.push({ kind: 'net', x: p.x, z: p.z, r: depth * 0.5 });
    }

    const h = 3.2;
    const hw = width * 0.5;
    const hd = depth * 0.5;
    for (const sx of [-hw * 0.94, hw * 0.94]) {
      for (const sz of [-hd * 0.94, hd * 0.94]) {
        const pole = new THREE.Mesh(this.unitCylinder, this.mats.pole);
        pole.scale.set(0.065, h, 0.065);
        pole.position.set(sx, h * 0.5, sz);
        pole.castShadow = true;
        g.add(pole);
        const p = rotatePoint(cx, cz, sx, sz, rotY);
        this.physics.createStaticCylinder(
          { x: p.x, y: baseY + h * 0.5, z: p.z },
          0.09,
          h * 0.5,
          { surface: 'metal', kind: 'structure' },
        );
      }
    }

    const nx = 4;
    const nz = 3;
    const grid: Array<[number, number, number]> = [];
    for (let iz = 0; iz <= nz; iz++) {
      for (let ix = 0; ix <= nx; ix++) {
        const u = ix / nx;
        const v = iz / nz;
        const sag = Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * 0.42 + (Math.sin(u * 7 + v * 5) * 0.5 + 0.5) * 0.08;
        grid.push([lerp(-hw, hw, u), h - 0.06 - sag, lerp(-hd, hd, v)]);
      }
    }
    const camo = [new THREE.Color(0x4c593f), new THREE.Color(0x5f6a46), new THREE.Color(0x3a4433), new THREE.Color(0x746c53)];
    const positions: number[] = [];
    const colors: number[] = [];
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const a = iz * (nx + 1) + ix;
        const b = a + 1;
        const c = a + nx + 1;
        const d = c + 1;
        const color = camo[(ix * 3 + iz * 5 + ((ix + iz) % 2)) % camo.length];
        for (const vi of [a, c, b, b, c, d]) {
          const p = grid[vi];
          positions.push(p[0], p[1], p[2]);
          colors.push(color.r, color.g, color.b);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const net = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 1,
        metalness: 0,
        flatShading: true,
        side: THREE.FrontSide,
      }),
    );
    net.castShadow = true;
    net.receiveShadow = true;
    g.add(net);
    // Underside: the shaded face under the canopy keeps its camo blotches readable.
    const under = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        side: THREE.BackSide,
        toneMapped: true,
      }),
    );
    under.material.color.setRGB(1.45, 1.4, 1.25);
    g.add(under);
    this.group.add(g);
  }

  private buildStoneWall(x1: number, z1: number, x2: number, z2: number): void {
    const len = Math.hypot(x2 - x1, z2 - z1);
    if (len < 0.5) return;
    const segs = Math.max(1, Math.round(len / 3.4));
    const ux = (x2 - x1) / len;
    const uz = (z2 - z1) / len;
    const rotY = Math.atan2(-uz, ux);
    const segLen = len / segs;

    for (let i = 0; i < segs; i++) {
      const cx = x1 + ux * (i + 0.5) * segLen;
      const cz = z1 + uz * (i + 0.5) * segLen;
      const h = 0.92 + ((i * 7) % 3) * 0.07;
      const base = this.heightAt(cx, cz);

      const body = this.boxMesh(segLen + 0.06, h + 0.35, 0.6, i % 2 === 0 ? this.mats.stone : this.mats.stoneDark);
      body.position.set(cx, base + h * 0.5 - 0.16, cz);
      body.rotation.y = rotY + (i % 2 === 0 ? 0.016 : -0.014);
      body.castShadow = true;
      body.receiveShadow = true;
      this.group.add(body);

      const cap = this.boxMesh(segLen * 0.86, 0.13, 0.7, i % 2 === 0 ? this.mats.stoneDark : this.mats.stone);
      cap.position.set(cx, base + h + 0.04, cz);
      cap.rotation.y = body.rotation.y + 0.025;
      cap.castShadow = true;
      cap.receiveShadow = true;
      this.group.add(cap);

      this.physics.createStaticBox(
        { x: cx, y: base + h * 0.5 - 0.1, z: cz },
        { x: segLen * 0.5, y: h * 0.5 + 0.05, z: 0.3 },
        { rotationY: rotY, surface: 'rock', kind: 'structure' },
      );
      this.reserve(cx, cz, segLen * 0.5 + 0.5);
    }
  }

  private buildUtilityPoles(): void {
    const poles: Array<[number, number]> = [
      [-4.9, 58.8],
      [5.4, 49.4],
      [-4.7, 41.2],
      [5.6, 32.6],
      [-5.0, 23.8],
      [5.3, 14.8],
    ];
    const wireMat = new THREE.LineBasicMaterial({ color: 0x1d201f, transparent: true, opacity: 0.7 });
    let prev: { x: number; y: number; z: number } | null = null;
    for (const [x, z] of poles) {
      const base = this.heightAt(x, z);
      const poleH = 7.4;
      const pole = this.boxMesh(0.16, poleH, 0.16, this.mats.pole);
      pole.position.set(x, base + poleH * 0.5, z);
      pole.castShadow = true;
      this.group.add(pole);
      const arm = this.boxMesh(1.55, 0.09, 0.09, this.mats.pole);
      arm.position.set(x, base + poleH - 0.55, z);
      arm.rotation.y = 0.35;
      arm.castShadow = true;
      this.group.add(arm);
      this.physics.createStaticCylinder(
        { x, y: base + poleH * 0.5, z },
        0.16,
        poleH * 0.5,
        { surface: 'wood', kind: 'structure' },
      );
      this.reserve(x, z, 0.9);

      const top = { x, y: base + poleH - 0.5, z };
      if (prev) {
        for (const off of [-0.45, 0.45]) {
          const ax = prev.x + off * 0.9;
          const az = prev.z + off * 0.32;
          const bx = top.x + off * 0.9;
          const bz = top.z + off * 0.32;
          const pts: THREE.Vector3[] = [];
          for (let k = 0; k <= 8; k++) {
            const t = k / 8;
            pts.push(new THREE.Vector3(lerp(ax, bx, t), lerp(prev.y, top.y, t) - Math.sin(t * Math.PI) * 0.75, lerp(az, bz, t)));
          }
          const geo = new THREE.BufferGeometry().setFromPoints(pts);
          this.group.add(new THREE.Line(geo, wireMat));
        }
      }
      prev = top;
    }
  }

  /** Sandbag wall using the squad-kit sandbag asset (two stitched bags) over a simple box collider. */
  private assetSandbagWall(x: number, z: number, rotY = 0): void {
    const base = this.heightAt(x, z);
    const g = new THREE.Group();
    g.position.set(x, base, z);
    g.rotation.y = rotY;
    for (const side of [-1, 1]) {
      const bag = getProp('prop_sandbags');
      bag.scale.set(0.86, 1.28, 0.95);
      bag.position.set(side * 0.72, 0, 0);
      bag.rotation.y = side * 0.03;
      g.add(bag);
    }
    this.group.add(g);
    this.physics.createStaticBox(
      { x, y: base + 0.5, z },
      { x: 1.4, y: 0.5, z: 0.35 },
      { rotationY: rotY, surface: 'sandbag', kind: 'structure' },
    );
    this.reserve(x, z, 2.3);
  }

  // -------------------------------------------------------------------------
  // Trees, rocks and ground cover
  // -------------------------------------------------------------------------

  private buildTrees(): void {
    const rnd = mulberry32(this.config.seed + 404);
    const pines: Array<{ x: number; z: number; s: number; rot: number; tint: number }> = [];
    const dead: Array<{ x: number; z: number; s: number; rot: number; tint: number }> = [];
    const heroes: Array<{ x: number; z: number; s: number; rot: number }> = [];

    const place = (list: Array<{ x: number; z: number; s: number; rot: number; tint: number }>, max: number, minS: number, maxS: number, densityCut: number, keepChance: number, canopy: boolean): void => {
      for (let tries = 0; tries < 3600 && list.length < max; tries++) {
        const x = (rnd() * 2 - 1) * 100;
        const z = (rnd() * 2 - 1) * 100;
        const s = lerp(minS, maxS, rnd());
        if (this.isBlocked(x, z, s * 0.95)) continue;
        const density = fbm(x * 0.022 + 4.2, z * 0.022 - 1.8, this.config.seed + 31, 3);
        if (density < densityCut && rnd() > keepChance) continue;
        const tint = rnd();
        list.push({ x, z, s, rot: rnd() * Math.PI * 2, tint });
        this.reserve(x, z, s * 1.15);
        if (canopy) this.foliageZones.push({ kind: 'canopy', x, z, r: s * 0.95 });
        const base = this.heightAt(x, z);
        this.physics.createStaticCylinder(
          { x, y: base + 1.3 * s, z },
          0.26 * s,
          1.3 * s,
          { surface: 'wood', kind: 'structure', propId: `tree-${list.length}` },
        );
      }
    };

    place(pines, 10, 1.3, 2.1, 0.45, 0.25, true);
    place(dead, 4, 1.2, 1.7, 0.44, 0.2, false);

    // Squad-kit hero trees closer to the play space; cheap and characterful.
    for (let tries = 0; tries < 1600 && heroes.length < 6; tries++) {
      const x = (rnd() * 2 - 1) * 82;
      const z = (rnd() * 2 - 1) * 82;
      const s = 0.85 + rnd() * 0.4;
      if (this.isBlocked(x, z, s * 1.3)) continue;
      const density = fbm(x * 0.025 + 1.3, z * 0.025 + 6.2, this.config.seed + 57, 2);
      if (density < 0.46 && rnd() > 0.3) continue;
      heroes.push({ x, z, s, rot: rnd() * Math.PI * 2 });
      this.reserve(x, z, s * 1.35);
      this.foliageZones.push({ kind: 'canopy', x, z, r: s * 1.75 });
      const base = this.heightAt(x, z);
      const holder = new THREE.Group();
      const model = getProp('prop_tree');
      model.scale.setScalar(s);
      holder.add(model);
      holder.position.set(x, base - 0.04, z);
      holder.rotation.y = rnd() * Math.PI * 2;
      this.group.add(holder);
      this.physics.createStaticCylinder(
        { x, y: base + 1.5 * s, z },
        0.3 * s,
        1.5 * s,
        { surface: 'wood', kind: 'structure', propId: `hero-tree-${heroes.length}` },
      );
    }

    this.addFlora('PineTree_5', pines, { name: 'asset-pines', warmth: 0.05 });
    this.addFlora('BirchTree_Dead_2', dead, { name: 'asset-dead-trees', warmth: 0.1 });

    // Far tree line: cheap layered cones around the valley rim keep the forest silhouette.
    const far: Array<{ x: number; z: number; s: number; rot: number; tint: number }> = [];
    for (let tries = 0; tries < 2600 && far.length < 82; tries++) {
      const ang = rnd() * Math.PI * 2;
      const rad = 50 + rnd() * 48;
      const x = Math.cos(ang) * rad;
      const z = Math.sin(ang) * rad;
      const s = 0.95 + rnd() * 0.8;
      if (this.isBlocked(x, z, s * 1.2)) continue;
      far.push({ x, z, s, rot: rnd() * Math.PI * 2, tint: rnd() });
    }
    if (far.length > 0) {
      const lower = new THREE.ConeGeometry(1.45, 4.6, 6, 1).translate(0, 2.9, 0);
      const upper = new THREE.ConeGeometry(1.0, 3.3, 6, 1).translate(0, 5.1, 0);
      const farGeo = mergeGeometries([lower, upper]);
      lower.dispose();
      upper.dispose();
      if (farGeo) {
        const farMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, flatShading: true });
        const mesh = new THREE.InstancedMesh(farGeo, farMat, far.length);
        mesh.name = 'far-treeline';
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        const dummy = new THREE.Object3D();
        const cDark = new THREE.Color(0x2f4437);
        const cLit = new THREE.Color(0x55634a);
        const color = new THREE.Color();
        for (let i = 0; i < far.length; i++) {
          const t = far[i];
          dummy.position.set(t.x, this.heightAt(t.x, t.z) - 0.25, t.z);
          dummy.rotation.set(0, t.rot, 0);
          dummy.scale.setScalar(t.s);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
          color.copy(cDark).lerp(cLit, t.tint);
          mesh.setColorAt(i, color);
        }
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingSphere();
        this.group.add(mesh);
      }
    }
  }

  private buildRocks(): void {
    const rnd = mulberry32(this.config.seed + 606);
    const variants = ['Rock_1', 'Rock_2', 'Rock_3', 'Rock_4', 'Rock_5', 'Rock_Moss_2'];
    const buckets: Array<Array<{ x: number; z: number; s: number; rot: number; tint: number }>> = variants.map(() => []);
    const total = 42;
    let placed = 0;
    for (let tries = 0; tries < 1600 && placed < total; tries++) {
      const x = (rnd() * 2 - 1) * 95;
      const z = (rnd() * 2 - 1) * 95;
      const s = 1.0 + rnd() * 1.7;
      if (this.isBlocked(x, z, s * 0.55)) continue;
      const bucket = buckets[placed % variants.length];
      bucket.push({ x, z, s, rot: rnd() * Math.PI * 2, tint: rnd() });
      placed++;
      this.reserve(x, z, s * 0.65);
      const base = this.heightAt(x, z);
      this.physics.createStaticBall(
        { x, y: base + 0.24 * s, z },
        0.34 * s,
        { surface: 'rock', kind: 'structure', propId: `rock-${placed}` },
      );
    }
    for (let v = 0; v < variants.length; v++) {
      this.addFlora(variants[v], buckets[v], { name: `asset-${variants[v].toLowerCase()}`, warmth: 0.04 });
    }
  }

  /**
   * Instanced Quaternius grass, wheat, shrubs, stumps and logs plus cheap procedural
   * tufts. None of these carry colliders; they never block movement or bullets.
   */
  private buildGroundCover(): void {
    const rnd = mulberry32(this.config.seed + 808);
    const seed = this.config.seed;

    // --- grass clumps ---------------------------------------------------------
    const grassShort: Array<{ x: number; z: number; s: number; rot: number; tint: number }> = [];
    const grassTall: Array<{ x: number; z: number; s: number; rot: number; tint: number }> = [];
    for (let tries = 0; tries < 2400 && grassShort.length < 26; tries++) {
      const x = (rnd() * 2 - 1) * 90;
      const z = (rnd() * 2 - 1) * 90;
      const s = 0.95 + rnd() * 0.7;
      if (this.isBlocked(x, z, s * 0.45)) continue;
      const density = fbm(x * 0.035 + 11.4, z * 0.035 - 4.6, seed + 44, 2);
      if (density < 0.45 && rnd() > 0.3) continue;
      grassShort.push({ x, z, s, rot: rnd() * Math.PI * 2, tint: rnd() });
    }
    // Tall grass is placed across the playable valley so low-profile concealment is findable.
    for (let tries = 0; tries < 1800 && grassTall.length < 22; tries++) {
      const x = (rnd() * 2 - 1) * 58;
      const z = -44 + rnd() * 116;
      const s = 0.95 + rnd() * 0.5;
      if (this.isBlocked(x, z, s * 0.5)) continue;
      const density = fbm(x * 0.03 - 3.1, z * 0.03 + 5.8, seed + 91, 2);
      if (density < 0.5 && rnd() > 0.3) continue;
      grassTall.push({ x, z, s, rot: rnd() * Math.PI * 2, tint: rnd() });
      this.foliageZones.push({ kind: 'grass', x, z, r: s * 1.15 });
    }
    this.addFlora('Grass_Short', grassShort, { name: 'asset-grass-short', doubleSided: true, castShadow: false, yOffset: -0.02, warmth: 0.18 });
    this.addFlora('Grass_2', grassTall, { name: 'asset-grass-tall', doubleSided: true, castShadow: false, yOffset: -0.02, warmth: 0.2 });

    // --- wheat in the two farm strips ---------------------------------------
    const wheat: Array<{ x: number; z: number; s: number; rot: number; tint: number }> = [];
    const wheatClusters: Array<[number, number, number]> = [
      [-28.5, 28.5, 5.5],
      [-22.5, 31.0, 4.5],
      [-18.0, 22.5, 4.2],
      [24.0, 24.5, 4.6],
      [29.0, 26.0, 4.4],
    ];
    for (let i = 0; i < 55; i++) {
      const [cx, cz, rad] = wheatClusters[i % wheatClusters.length];
      for (let tries = 0; tries < 10; tries++) {
        const ang = rnd() * Math.PI * 2;
        const d = Math.sqrt(rnd()) * rad;
        const x = cx + Math.cos(ang) * d;
        const z = cz + Math.sin(ang) * d;
        if (this.isBlocked(x, z, 0.3)) continue;
        wheat.push({ x, z, s: 0.95 + rnd() * 0.35, rot: rnd() * Math.PI * 2, tint: rnd() });
        break;
      }
    }
    for (const [cx, cz, rad] of wheatClusters) {
      this.foliageZones.push({ kind: 'wheat', x: cx, z: cz, r: rad * 0.86 });
    }
    this.addFlora('Wheat', wheat, { name: 'asset-wheat', doubleSided: true, castShadow: false, yOffset: -0.02, warmth: 0.15 });

    // --- shrubs, stumps and fallen logs -------------------------------------
    const bushes: Array<{ x: number; z: number; s: number; rot: number; tint: number }> = [];
    for (let tries = 0; tries < 1600 && bushes.length < 13; tries++) {
      const x = (rnd() * 2 - 1) * 92;
      const z = (rnd() * 2 - 1) * 92;
      const s = 0.75 + rnd() * 0.65;
      if (this.isBlocked(x, z, s * 1.05)) continue;
      bushes.push({ x, z, s, rot: rnd() * Math.PI * 2, tint: rnd() });
      this.reserve(x, z, s * 0.6);
      this.foliageZones.push({ kind: 'bush', x, z, r: s * 1.15 });
    }
    this.addFlora('Bush_2', bushes, { name: 'asset-bushes', yOffset: -0.03, warmth: 0.05 });

    const stumps: Array<{ x: number; z: number; s: number; rot: number; tint: number }> = [];
    const logs: Array<{ x: number; z: number; s: number; rot: number; tint: number }> = [];
    for (let tries = 0; tries < 900 && stumps.length < 4; tries++) {
      const x = (rnd() * 2 - 1) * 90;
      const z = (rnd() * 2 - 1) * 90;
      if (this.isBlocked(x, z, 0.7)) continue;
      stumps.push({ x, z, s: 1.0 + rnd() * 0.4, rot: rnd() * Math.PI * 2, tint: rnd() });
      this.reserve(x, z, 0.8);
    }
    for (let tries = 0; tries < 900 && logs.length < 3; tries++) {
      const x = (rnd() * 2 - 1) * 88;
      const z = (rnd() * 2 - 1) * 88;
      if (this.isBlocked(x, z, 1.2)) continue;
      logs.push({ x, z, s: 1.05 + rnd() * 0.35, rot: rnd() * Math.PI * 2, tint: rnd() });
      this.reserve(x, z, 1.4);
    }
    this.addFlora('TreeStump', stumps, { name: 'asset-stumps', yOffset: -0.02, warmth: 0.04 });
    this.addFlora('WoodLog', logs, { name: 'asset-logs', yOffset: -0.02, warmth: 0.04 });

    // --- cheap procedural tufts fill the remaining ground -------------------
    const tufts: Array<{ x: number; z: number; s: number; rot: number; shade: number }> = [];
    for (let tries = 0; tries < 4200 && tufts.length < 220; tries++) {
      const x = (rnd() * 2 - 1) * 96;
      const z = (rnd() * 2 - 1) * 96;
      if (this.isBlocked(x, z, 0.35)) continue;
      const density = fbm(x * 0.035 + 11.4, z * 0.035 - 4.6, seed + 44, 2);
      if (density < 0.44 && rnd() > 0.3) continue;
      tufts.push({ x, z, s: 0.7 + rnd() * 0.85, rot: rnd() * Math.PI * 2, shade: rnd() });
    }
    const tuftParts = [
      new THREE.ConeGeometry(0.12, 0.64, 3, 1, true).translate(0, 0.32, 0),
      new THREE.ConeGeometry(0.09, 0.5, 3, 1, true).rotateZ(0.42).translate(0.15, 0.25, 0.05),
      new THREE.ConeGeometry(0.1, 0.54, 3, 1, true).rotateZ(-0.4).rotateX(0.25).translate(-0.14, 0.27, -0.05),
    ];
    const tuftGeo = mergeGeometries(tuftParts) ?? tuftParts[0];
    tuftParts.forEach((part) => part.dispose());
    if (tufts.length > 0) {
      const coverMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 1,
        metalness: 0,
        flatShading: true,
        side: THREE.DoubleSide,
      });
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

    this.updateFlutter(dt, time);
    this.updateDebris(dt);
  }

  // -------------------------------------------------------------------------
  // Interaction, damage and reset hooks
  // -------------------------------------------------------------------------

  /** True while the station generator is running and the floodlights are live. */
  get isPowered(): boolean {
    return this.generatorOn;
  }

  /** Static concealment volumes built with the flora, trees and camo nets. */
  getFoliageZones(): readonly FoliageZone[] {
    return this.foliageZones;
  }

  /** Lamp pools that currently expose targets; empty while the generator is off. */
  getPoweredLightZones(): readonly LightZone[] {
    return this.generatorOn ? this.lightZones : NO_LIGHTS;
  }

  getInteractable(id: string): InteractableDefinition | undefined {
    return this.interactables.find((item) => item.id === id);
  }

  /** Read-only lookup used by ballistics to identify barrels, crates and thin objects. */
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
        // The generator doubles as a stealth switch: cutting power kills the lights.
        this.generatorOn = !this.generatorOn;
        this.refreshGeneratorInteractable();
        return true;
      case 'terminal':
        if (!this.generatorOn) return false;
        this.relayOnline = true;
        return true;
      case 'supply':
        this.supplyOpen = true;
        this.supplyLid.rotation.x = -1.05;
        return true;
      default:
        return false;
    }
  }

  private refreshGeneratorInteractable(): void {
    const item = this.getInteractable('generator');
    if (!item) return;
    if (this.generatorOn) {
      item.label = 'Cut station power';
      item.hint = 'Hold to kill the station lights.';
    } else {
      item.label = 'Start generator';
      item.hint = 'Hold to bring station power online.';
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

  /**
   * Damages thin breakaway props (glass panes, plywood panels, canvas sheets)
   * inside a blast radius and returns the ones destroyed. Every blast calls
   * this, even when it leaves heavy crates and barrels alone.
   */
  damageBreakawaysInRadius(center: Vector3Like, radius: number, damage: number): WorldProp[] {
    const destroyed: WorldProp[] = [];
    for (const prop of this.props.values()) {
      if (prop.destroyed || !isThinPropKind(prop.kind)) continue;
      const d = Math.hypot(prop.position.x - center.x, prop.position.z - center.z);
      if (d > radius) continue;
      // A near miss still cracks a pane or tugs a sheet; the yield grows toward the centre.
      const yieldDamage = damage * (0.6 + 0.4 * (1 - d / radius));
      if (prop.flutter) prop.flutter.kick = Math.min(2.4, prop.flutter.kick + 1.3 * (1 - d / radius));
      if (this.damageProp(prop.id, yieldDamage)) destroyed.push(prop);
    }
    return destroyed;
  }

  /**
   * Marks a round strike on a prop: a dark bullet hole in wood, steel or canvas,
   * or a crack in glass. Canvas sheets also swing from the hit. Decals live in
   * the prop's local space, so they follow it and vanish when it breaks.
   */
  strikeProp(id: string, point: Vector3Like, normal: Vector3Like, surface: SurfaceKind): void {
    const prop = this.props.get(id);
    if (!prop || prop.destroyed) return;
    this.ensureDecalMaterials();
    const crack = surface === 'glass';
    const material = crack ? this.crackDecalMat : this.holeDecalMat;
    if (!material) return;

    let group = prop.decals;
    if (!group) {
      group = new THREE.Group();
      group.name = 'strike-decals';
      prop.mesh.add(group);
      prop.decals = group;
    }
    // Recycle the oldest mark so sustained fire cannot grow draw calls without limit.
    while (group.children.length >= MAX_PROP_DECALS) group.remove(group.children[0]);

    prop.mesh.updateMatrixWorld(true);
    const worldQuat = new THREE.Quaternion();
    prop.mesh.getWorldQuaternion(worldQuat);
    const localNormal = new THREE.Vector3(normal.x, normal.y, normal.z);
    if (localNormal.lengthSq() < 1e-6) localNormal.set(0, 0, 1);
    localNormal.normalize().applyQuaternion(worldQuat.invert());
    const localPoint = new THREE.Vector3(point.x, point.y, point.z);
    prop.mesh.worldToLocal(localPoint);

    const decal = new THREE.Mesh(this.decalGeometry, material);
    const rnd = this.decalRandom;
    const size = crack ? 0.46 + rnd() * 0.22 : surface === 'fabric' ? 0.1 + rnd() * 0.05 : 0.12 + rnd() * 0.06;
    decal.quaternion.setFromUnitVectors(UNIT_Z, localNormal);
    decal.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(UNIT_Z, rnd() * Math.PI * 2));
    decal.position.copy(localPoint).addScaledVector(localNormal, 0.009);
    decal.scale.setScalar(size);
    decal.renderOrder = 3;
    group.add(decal);

    if (prop.flutter) {
      prop.flutter.kick = Math.min(2.4, prop.flutter.kick + 0.9);
      // The sheet swings, so remember the rest depth and let updateFlutter move the decal with it.
      decal.userData.baseZ = decal.position.z;
    }
  }

  /** Debug/test helper: state of the thin breakaway objects. */
  getThinPropStates(): ThinPropState[] {
    const list: ThinPropState[] = [];
    for (const prop of this.props.values()) {
      if (!isThinPropKind(prop.kind)) continue;
      list.push({
        id: prop.id,
        kind: prop.kind,
        surface: prop.surface,
        hp: Math.round(prop.hp * 10) / 10,
        maxHp: prop.maxHp,
        destroyed: prop.destroyed,
        decals: prop.decals?.children.length ?? 0,
      });
    }
    return list;
  }

  /** Save hook: static build state that differs from the fresh world. */
  getBuildState(): EnvironmentBuildState {
    const props: Record<string, { destroyed: boolean; hp: number }> = {};
    for (const prop of this.props.values()) {
      props[prop.id] = { destroyed: prop.destroyed, hp: prop.hp };
    }
    return {
      generatorOn: this.generatorOn,
      relayOnline: this.relayOnline,
      supplyOpen: this.supplyOpen,
      props,
    };
  }

  /** Save hook: restores generator, relay, supply lid and destroyed props. */
  applyBuildState(state: EnvironmentBuildState): void {
    this.generatorOn = Boolean(state.generatorOn);
    this.relayOnline = Boolean(state.relayOnline);
    this.supplyOpen = Boolean(state.supplyOpen);
    if (this.supplyLid) this.supplyLid.rotation.x = this.supplyOpen ? -1.05 : 0;

    for (const [id, saved] of Object.entries(state.props)) {
      const prop = this.props.get(id);
      if (!prop) continue;
      if (saved.destroyed) {
        prop.hp = 0;
        if (!prop.destroyed) this.destroyPropNode(prop);
      } else if (prop.destroyed) {
        prop.destroyed = false;
        prop.hp = Math.max(1, saved.hp);
        this.restorePropNode(prop);
      } else {
        prop.hp = Math.max(1, Math.min(prop.maxHp, saved.hp));
      }
    }
  }

  private ensureDecalMaterials(): void {
    if (this.holeDecalMat) return;
    this.holeDecalMat = new THREE.MeshBasicMaterial({
      map: makeDecalTexture('hole'),
      color: 0xffffff,
      transparent: true,
      opacity: 0.97,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.crackDecalMat = new THREE.MeshBasicMaterial({
      map: makeDecalTexture('crack'),
      color: 0xdff3fa,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
  }

  private ensureShardMaterials(): void {
    if (this.shardMats) return;
    this.shardMats = {
      glass: new THREE.MeshStandardMaterial({
        color: 0xcfe9ee,
        roughness: 0.2,
        metalness: 0.1,
        transparent: true,
        opacity: 0.72,
        flatShading: true,
      }),
      wood: new THREE.MeshStandardMaterial({ color: 0x9c7848, roughness: 0.95, metalness: 0, flatShading: true }),
      fabric: new THREE.MeshStandardMaterial({
        color: 0x74724c,
        roughness: 1,
        metalness: 0,
        side: THREE.DoubleSide,
        flatShading: true,
      }),
    };
  }

  private clearDecals(prop: WorldProp): void {
    if (prop.decals) prop.decals.clear();
  }

  private clearDebris(): void {
    for (const piece of this.debris) this.group.remove(piece.mesh);
    this.debris.length = 0;
  }

  /** Throws shards, splinters or cloth scraps outward from a breaking thin prop. */
  private spawnDebris(prop: WorldProp): void {
    const material: 'glass' | 'wood' | 'fabric' | null =
      prop.kind === 'glass' ? 'glass' : prop.kind === 'tarp' ? 'fabric' : prop.kind === 'panel' ? 'wood' : null;
    if (!material) return;
    this.ensureShardMaterials();
    const mats = this.shardMats;
    if (!mats) return;
    const count = material === 'glass' ? 16 : material === 'wood' ? 10 : 8;
    for (let i = 0; i < count; i++) {
      if (this.debris.length >= MAX_DEBRIS) {
        const oldest = this.debris.shift();
        if (oldest) this.group.remove(oldest.mesh);
      }
      const mesh = new THREE.Mesh(this.shardGeometry, mats[material]);
      const spread = material === 'glass' ? 0.9 : 0.65;
      mesh.position.set(
        prop.position.x + (Math.random() - 0.5) * spread * 1.6,
        prop.position.y + (Math.random() - 0.5) * spread,
        prop.position.z + (Math.random() - 0.5) * spread * 1.6,
      );
      const s = material === 'glass' ? 0.055 + Math.random() * 0.06 : 0.045 + Math.random() * 0.05;
      mesh.scale.set(s, s * (material === 'fabric' ? 0.25 : 0.4), s * 0.75);
      mesh.rotation.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
      this.group.add(mesh);
      const away = 1.4 + Math.random() * 2.2;
      const angle = Math.random() * Math.PI * 2;
      this.debris.push({
        mesh,
        velocity: new THREE.Vector3(
          Math.cos(angle) * away,
          (material === 'fabric' ? 0.5 : 1.1) + Math.random() * 2.0,
          Math.sin(angle) * away,
        ),
        spin: (Math.random() - 0.5) * 9,
        life: 0,
        maxLife: material === 'fabric' ? 2.8 : 2.2,
        gravity: material === 'fabric' ? 2.3 : 9.81,
        landed: false,
      });
    }
  }

  private updateDebris(dt: number): void {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const piece = this.debris[i];
      piece.life += dt;
      if (piece.life >= piece.maxLife) {
        this.group.remove(piece.mesh);
        this.debris.splice(i, 1);
        continue;
      }
      if (!piece.landed && dt > 0) {
        piece.velocity.y -= piece.gravity * dt;
        if (piece.gravity < 5) {
          // Cloth scraps flutter sideways while they fall.
          piece.velocity.x += Math.sin(piece.life * 5.2 + piece.spin) * 1.6 * dt;
          piece.velocity.z += Math.cos(piece.life * 4.4 + piece.spin) * 1.6 * dt;
        }
        const nx = piece.mesh.position.x + piece.velocity.x * dt;
        const ny = piece.mesh.position.y + piece.velocity.y * dt;
        const nz = piece.mesh.position.z + piece.velocity.z * dt;
        const ground = this.heightAt(nx, nz) + 0.03;
        if (ny <= ground) {
          piece.landed = true;
          piece.mesh.position.set(nx, ground, nz);
          piece.velocity.set(0, 0, 0);
          piece.mesh.rotation.x = -Math.PI / 2 + (Math.random() - 0.5) * 0.5;
        } else {
          piece.mesh.position.set(nx, ny, nz);
          piece.mesh.rotation.x += piece.spin * dt;
          piece.mesh.rotation.z += piece.spin * 0.6 * dt;
        }
      }
      // Shrink away over the final half second.
      const left = piece.maxLife - piece.life;
      if (left < 0.5) piece.mesh.scale.multiplyScalar(Math.max(0.1, 1 - dt * 4));
    }
  }

  /** Depth of the cloth wave (holder-local metres) at a sheet point for the current wind and kick. */
  private flutterWave(flutter: FlutterState, bx: number, by: number, time: number): number {
    const hh = flutter.halfHeight;
    // 0 at the top bar, 1 at the free bottom edge.
    const hang = Math.min(1, Math.max(0, (hh - by) / (hh * 2)));
    const weight = 0.15 + 0.85 * hang;
    const amp = 0.04 * (1 + flutter.kick * 1.7);
    const wave =
      Math.sin(time * 1.9 + bx * 1.5 + by * 1.2 + flutter.phase) * 0.7 +
      Math.sin(time * 3.4 + bx * 2.7 + flutter.phase * 1.7) * 0.3;
    return amp * weight * wave;
  }

  /** Canvas sheets ripple in the wind; the sway grows for a moment after strikes and blasts. */
  private updateFlutter(dt: number, time: number): void {
    for (const prop of this.props.values()) {
      const flutter = prop.flutter;
      if (!flutter || prop.destroyed) continue;
      flutter.kick = Math.max(0, flutter.kick - dt * 1.6);
      const attr = flutter.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const base = flutter.base;
      const amp = 0.04 * (1 + flutter.kick * 1.7);
      const hh = flutter.halfHeight;
      for (let i = 0; i < arr.length; i += 3) {
        const bx = base[i];
        const by = base[i + 1];
        const hang = Math.min(1, Math.max(0, (hh - by) / (hh * 2)));
        const weight = 0.15 + 0.85 * hang;
        arr[i] = bx + amp * 0.22 * weight * Math.sin(time * 1.2 + by * 1.8 + flutter.phase);
        arr[i + 1] = by;
        arr[i + 2] = base[i + 2] + this.flutterWave(flutter, bx, by, time);
      }
      attr.needsUpdate = true;
      flutter.mesh.geometry.computeVertexNormals();

      // Rip decals ride the cloth, so they stay on the sheet while it swings.
      const decals = prop.decals;
      if (decals && decals.children.length > 0) {
        for (const decal of decals.children) {
          const baseZ = decal.userData.baseZ as number | undefined;
          if (baseZ === undefined) continue;
          decal.position.z = baseZ + this.flutterWave(flutter, decal.position.x, decal.position.y, time);
        }
      }
    }
  }

  private destroyPropNode(prop: WorldProp, react = false): void {
    prop.destroyed = true;
    const handle = prop.colliderHandle;
    prop.colliderHandle = null;
    if (handle !== null) this.physics.removeCollider(handle);
    this.group.remove(prop.mesh);
    this.clearDecals(prop);
    if (prop.flutter) prop.flutter.kick = 0;
    // Debris only flies for a live break; loading a saved broken prop stays quiet.
    if (react) this.spawnDebris(prop);
  }

  private restorePropNode(prop: WorldProp): void {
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

  /** Future ballistics hook: removes a destructible prop and its collider at zero HP. */
  damageProp(id: string, amount: number): boolean {
    const prop = this.props.get(id);
    if (!prop || prop.destroyed) return false;
    prop.hp -= Math.max(0, amount);
    if (prop.hp > 0) return false;

    this.destroyPropNode(prop, true);
    return true;
  }

  reset(): void {
    this.generatorOn = false;
    this.relayOnline = false;
    this.supplyOpen = false;
    if (this.supplyLid) this.supplyLid.rotation.x = 0;
    this.marker.visible = false;
    this.waypoint.visible = false;

    // Rebuild destroyed crates, barrels and thin objects: same mesh, fresh HP, recreated collider.
    for (const prop of this.props.values()) {
      prop.hp = prop.maxHp;
      this.clearDecals(prop);
      if (prop.flutter) prop.flutter.kick = 0;
      if (!prop.destroyed) continue;
      prop.destroyed = false;
      this.restorePropNode(prop);
    }
    this.clearDebris();

    for (const item of this.interactables) {
      item.enabled = item.kind === 'generator' || item.kind === 'supply';
    }
    this.refreshGeneratorInteractable();
    for (const light of this.stationLights) light.intensity = 0;
  }
}
