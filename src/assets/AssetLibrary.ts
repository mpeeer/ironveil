import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Small runtime library for the CC0 asset packs baked into public/assets/models.
 * See public/assets/models/LICENSES.md for sources and licences.
 */

export interface BakedMeshData {
  triangles: number;
  materials: string[];
  palette: Record<string, string>;
  positions: number[];
  mat: number[];
  halfExtents?: [number, number, number];
  height?: number;
}

export type GunAssetKey = 'mk18' | 'mp5' | 'm249' | 'm40' | 'm9';

export interface GunAsset {
  geometry: THREE.BufferGeometry;
  halfExtents: [number, number, number];
  /** Bore height in gun-local metres (relative to bounds centre). */
  muzzleY: number;
}

const GUN_KEYS: readonly GunAssetKey[] = ['mk18', 'mp5', 'm249', 'm40', 'm9'];

const PROP_FILES = [
  'prop_sandbags',
  'prop_crate',
  'prop_barrel',
  'prop_generator',
  'prop_terminal',
  'prop_lamp',
  'prop_sign',
  'prop_fence',
  'prop_pipes',
  'prop_chest',
  'prop_tree',
  'prop_bush',
  'prop_rock',
  'prop_table',
  'prop_chair',
] as const;

export type PropAssetName = (typeof PROP_FILES)[number];

/** Squad-kit palette (the pack names materials by hex colour) remapped to muted field tones. */
const PROP_COLORS: Record<string, number> = {
  mE1D7AB: 0xb3a17a,
  mC8B48E: 0x8d7d5c,
  m9C7248: 0x6f5f47,
  m6F4E30: 0x493d2e,
  m8A929B: 0x6f767a,
  m4A5058: 0x2e3438,
  mE78D58: 0x9c6a3c,
  m2A3A44: 0x1d252b,
  m8B8981: 0x77736a,
  mA9A79E: 0x8f8a7d,
  mE4DCC8: 0xa59c86,
  m9FC7D0: 0x6fb5bd,
  m769C75: 0x566a48,
  m8FB07F: 0x75845a,
  m7A5236: 0x6a5138,
  mC0A15E: 0x7d5e3c,
  mEFD1A0: 0xffd18a,
};

/** Natural, slightly desaturated palette for the Quaternius flora meshes. */
const FLORA_COLORS: Record<string, number> = {
  Wood: 0x4d3d2e,
  LightWood: 0x6e5c49,
  Green: 0x526645,
  DarkGreen: 0x394c37,
  Rock: 0x77746b,
  Yellow: 0xb59b5e,
  White: 0xbfb8a6,
  Black: 0x2a2a27,
  Cyan: 0x6f9a86,
  Berry: 0x7b3a33,
  Coconuts: 0x6b543e,
  Leaves: 0x665746,
  Mushroom_Bottom: 0x9c8b7a,
  Mushroom_Top: 0x6d5a4f,
};

const gunData: Partial<Record<GunAssetKey, BakedMeshData>> = {};
const floraData: Record<string, BakedMeshData> = {};
const gunAssets = new Map<GunAssetKey, GunAsset>();
const floraGeometries = new Map<string, THREE.BufferGeometry>();
const propTemplates = new Map<string, THREE.Group>();

let loaded = false;

function baseUrl(path: string): string {
  return `${import.meta.env.BASE_URL}${path}`;
}

function bakedGeometry(data: BakedMeshData, colorOf: (mat: string) => number): THREE.BufferGeometry {
  const positions = new Float32Array(data.positions);
  const colors = new Float32Array(positions.length);
  const c = new THREE.Color();
  for (let t = 0; t < data.mat.length; t++) {
    c.setHex(colorOf(data.materials[data.mat[t]]));
    const o = t * 9;
    for (let v = 0; v < 3; v++) {
      colors[o + v * 3] = c.r;
      colors[o + v * 3 + 1] = c.g;
      colors[o + v * 3 + 2] = c.b;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function makeGunAsset(key: GunAssetKey): GunAsset | null {
  const cached = gunAssets.get(key);
  if (cached) return cached;
  const data = gunData[key];
  if (!data?.halfExtents) return null;
  const geometry = bakedGeometry(data, (mat) => {
    if (key === 'mk18') {
      return mat === 'Main' ? 0x66735f : mat === 'MainDark' ? 0x343b3e : mat === 'MainLight' ? 0x8a9189 : 0x4a5256;
    }
    if (key === 'm249') {
      return mat === 'Main' ? 0x55614f : mat === 'MainDark' ? 0x2d3437 : mat === 'MainLight' ? 0x7d857e : 0x444c50;
    }
    if (key === 'm40') {
      if (mat === 'Green') return 0x62734c;
      if (mat === 'Glass') return 0x2a4c60;
      if (mat === 'Grey') return 0x6a7278;
      if (mat === 'Black') return 0x2b3033;
      return 0x3f464b;
    }
    if (key === 'm9') {
      if (mat === 'LightMetal') return 0xa3aaae;
      if (mat === 'Metal') return 0x5f676d;
      return 0x2c3134;
    }
    // MP5
    if (mat === 'Black') return 0x2b3033;
    if (mat === 'Grey') return 0x60686d;
    if (mat === 'Metal') return 0x747c82;
    return 0x3d4449;
  });

  const pos = geometry.attributes.position as THREE.BufferAttribute;
  const hz = data.halfExtents[2];
  let sum = 0;
  let count = 0;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getZ(i) < -hz * 0.985) {
      sum += pos.getY(i);
      count++;
    }
  }
  const asset: GunAsset = {
    geometry,
    halfExtents: data.halfExtents,
    muzzleY: count > 0 ? sum / count : 0,
  };
  gunAssets.set(key, asset);
  return asset;
}

export function getGunAsset(key: GunAssetKey): GunAsset {
  const asset = makeGunAsset(key);
  if (!asset) throw new Error(`Gun asset "${key}" is not loaded. Call loadAssetLibrary() first.`);
  return asset;
}

/** Shared geometry for flora models (vertex-coloured, flat shaded). Null when unknown. */
export function getFloraGeometry(name: string): THREE.BufferGeometry | null {
  const cached = floraGeometries.get(name);
  if (cached) return cached;
  const data = floraData[name];
  if (!data) return null;
  const geometry = bakedGeometry(data, (mat) => FLORA_COLORS[mat] ?? new THREE.Color(data.palette[mat] ?? '#77756c').getHex());
  floraGeometries.set(name, geometry);
  return geometry;
}

/** Returns a fresh clone of a squad-kit prop with its base at y = 0 and centre at x/z = 0. */
export function getProp(name: PropAssetName): THREE.Group {
  const template = propTemplates.get(name);
  if (!template) throw new Error(`Prop asset "${name}" is not loaded.`);
  return template.clone(true);
}

export function propsLoaded(): boolean {
  return loaded;
}

function recolorProps(root: THREE.Object3D): void {
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.castShadow = true;
    node.receiveShadow = true;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    materials.forEach((material, index) => {
      if (!(material instanceof THREE.MeshStandardMaterial)) return;
      const key = material.name.split('.')[0];
      const color = PROP_COLORS[key];
      if (color !== undefined) material.color.setHex(color);
      material.roughness = 0.88;
      material.metalness = key === 'm8A929B' || key === 'm4A5058' ? 0.3 : 0.08;
      material.flatShading = true;
      if (key === 'mEFD1A0') {
        material.emissive.setHex(0xffb85c);
        material.emissiveIntensity = 0.55;
      } else if (key === 'm9FC7D0') {
        material.emissive.setHex(0x3d8892);
        material.emissiveIntensity = 0.35;
      }
      material.needsUpdate = true;
      if (Array.isArray(node.material)) node.material[index] = material;
    });
  });
}

/**
 * Merges the squad-kit meshes of each material into one geometry, so every placed
 * prop costs one draw call per material (usually 2-4) instead of 6-15 meshes.
 * Also recentres the prop with its base at y = 0.
 */
function normalizeProp(root: THREE.Group): THREE.Group {
  root.updateMatrixWorld(true);
  const buckets = new Map<string, { material: THREE.Material; geometries: THREE.BufferGeometry[] }>();
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const material = Array.isArray(node.material) ? node.material[0] : node.material;
    if (!material) return;
    const source = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry.clone();
    source.applyMatrix4(node.matrixWorld);
    for (const name of Object.keys(source.attributes)) {
      if (name !== 'position' && name !== 'normal') source.deleteAttribute(name);
    }
    if (!source.attributes.normal) source.computeVertexNormals();
    let bucket = buckets.get(material.uuid);
    if (!bucket) {
      bucket = { material, geometries: [] };
      buckets.set(material.uuid, bucket);
    }
    bucket.geometries.push(source);
  });

  const merged = new THREE.Group();
  for (const { material, geometries } of buckets.values()) {
    const geometry = geometries.length > 1 ? mergeGeometries(geometries) : geometries[0];
    if (!geometry) continue;
    if (geometry !== geometries[0]) geometries.forEach((g) => g.dispose());
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    merged.add(mesh);
  }
  merged.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(merged);
  const center = box.getCenter(new THREE.Vector3());
  merged.position.set(-center.x, -box.min.y, -center.z);
  const wrapper = new THREE.Group();
  wrapper.add(merged);
  return wrapper;
}

/**
 * Retries a network task a few times with a short delay. A static host can answer
 * one request of the startup burst with a transient error such as 503, and a
 * single retry keeps the game starting.
 */
async function withRetry<T>(task: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await task();
    } catch (error) {
      lastError = error;
      if (attempt < attempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
      }
    }
  }
  throw lastError;
}

async function fetchJson<T>(path: string): Promise<T> {
  return withRetry(async () => {
    const res = await fetch(baseUrl(path));
    if (!res.ok) throw new Error(`Asset request failed (${res.status}): ${path}`);
    return (await res.json()) as T;
  });
}

/** Loads the baked mesh JSON and squad-kit GLB props once before the world is built. */
export async function loadAssetLibrary(): Promise<void> {
  if (loaded) return;
  const loader = new GLTFLoader();
  const [guns, flora, ...props] = await Promise.all([
    fetchJson<Record<GunAssetKey, BakedMeshData>>('assets/models/guns.json'),
    fetchJson<Record<string, BakedMeshData>>('assets/models/flora.json'),
    ...PROP_FILES.map(async (name) => {
      const gltf = await withRetry(() => loader.loadAsync(baseUrl(`assets/models/squad/${name}.glb`)));
      recolorProps(gltf.scene);
      return [name, normalizeProp(gltf.scene)] as const;
    }),
  ]);
  for (const key of GUN_KEYS) {
    if (guns[key]) gunData[key] = guns[key];
  }
  Object.assign(floraData, flora);
  for (const [name, template] of props) propTemplates.set(name, template);
  loaded = true;
}
