import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { VIEW_PROFILES, type WeaponSkin } from './weaponSpecs';

/** A procedural first-person weapon. Local space: bore axis at y=0, muzzle toward -Z. */
export interface BuiltWeapon {
  group: THREE.Group;
  mag: THREE.Object3D | null;
  magBase: THREE.Vector3;
  magDrop: number;
  bolt: THREE.Object3D | null;
  boltBase: THREE.Vector3;
  boltTravel: number;
  /** Local points in pose-root space. */
  muzzle: THREE.Vector3;
  eject: THREE.Vector3;
  sightY: number;
  adsZ: number;
  hip: [number, number, number];
  hipRot: [number, number, number];
  reloadAmp: number;
  flash: THREE.Group;
  flashTimer: number;
  flashScale: number;
}

const mats = {
  steel: new THREE.MeshStandardMaterial({ color: 0x545c62, roughness: 0.42, metalness: 0.34, fog: false }),
  steelDark: new THREE.MeshStandardMaterial({ color: 0x2c3135, roughness: 0.5, metalness: 0.28, fog: false }),
  gunmetal: new THREE.MeshStandardMaterial({ color: 0x3d444a, roughness: 0.4, metalness: 0.38, fog: false }),
  polymer: new THREE.MeshStandardMaterial({ color: 0x2f3335, roughness: 0.82, metalness: 0.04, fog: false }),
  fde: new THREE.MeshStandardMaterial({ color: 0xa5916f, roughness: 0.76, metalness: 0.04, fog: false }),
  olive: new THREE.MeshStandardMaterial({ color: 0x6d7a59, roughness: 0.8, metalness: 0.04, fog: false }),
  glove: new THREE.MeshStandardMaterial({ color: 0x454b3f, roughness: 0.9, metalness: 0.02, fog: false }),
  gloveDark: new THREE.MeshStandardMaterial({ color: 0x282c27, roughness: 0.93, metalness: 0.02, fog: false }),
  sleeve: new THREE.MeshStandardMaterial({ color: 0x4c5740, roughness: 0.95, metalness: 0.0, fog: false }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x1c1e1f, roughness: 0.94, metalness: 0.0, fog: false }),
  brass: new THREE.MeshStandardMaterial({ color: 0xc29a58, roughness: 0.34, metalness: 0.66, fog: false }),
  // Unlit so the holo lens stays a faint tint and never blows out under a muzzle flash.
  glass: new THREE.MeshBasicMaterial({
    color: 0x86b4c4,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    fog: false,
  }),
  lensFront: new THREE.MeshStandardMaterial({ color: 0x16262f, roughness: 0.08, metalness: 0.6, fog: false }),
  dotRed: new THREE.MeshBasicMaterial({ color: 0xff3320, fog: false, toneMapped: false }),
  dotWhite: new THREE.MeshBasicMaterial({ color: 0xf2efe4, fog: false, toneMapped: false }),
  dotGreen: new THREE.MeshBasicMaterial({ color: 0x8df29a, fog: false, toneMapped: false }),
};

type V3 = [number, number, number];
interface Rot {
  rx?: number;
  ry?: number;
  rz?: number;
  r?: number;
}

function rbox(
  parent: THREE.Object3D,
  mat: THREE.Material,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  o: Rot = {},
): THREE.Mesh {
  const seg = o.r !== undefined && o.r <= 0.002 ? 1 : 2;
  const radius = Math.max(0.0008, Math.min(o.r ?? 0.006, Math.min(w, h, d) * 0.46));
  const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, seg, radius), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0);
  parent.add(mesh);
  return mesh;
}

/** Cylinder along the Z axis. */
function cylZ(
  parent: THREE.Object3D,
  mat: THREE.Material,
  r: number,
  len: number,
  x: number,
  y: number,
  z: number,
  seg = 16,
  rFront = r,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rFront, r, len, seg), mat);
  mesh.rotation.x = Math.PI / 2;
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

/** Cylinder along the Y axis. */
function cylY(
  parent: THREE.Object3D,
  mat: THREE.Material,
  r: number,
  len: number,
  x: number,
  y: number,
  z: number,
  seg = 14,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

/** Rounded limb (capsule) between two points. */
function limb(parent: THREE.Object3D, mat: THREE.Material, a: V3, b: V3, radius: number, seg = 10): THREE.Mesh {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const dir = vb.clone().sub(va);
  const dist = dir.length();
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, Math.max(0.004, dist - radius * 1.2), 4, seg), mat);
  mesh.position.copy(va).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  parent.add(mesh);
  return mesh;
}

function part(parent: THREE.Object3D, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.set(rx, ry, rz);
  parent.add(g);
  return g;
}

// ---------------------------------------------------------------------------
// Gloved hands and sleeves
// ---------------------------------------------------------------------------

/** Right hand wrapped around a pistol grip. `gx,gy,gz` is the top of the grip under the receiver. */
function rightGripHand(parent: THREE.Object3D, gx: number, gy: number, gz: number, tilt = 0.3): void {
  const h = part(parent, gx, gy, gz, tilt, 0, 0);
  rbox(h, mats.glove, 0.052, 0.088, 0.064, 0.024, -0.036, 0.016, { r: 0.02 });
  rbox(h, mats.gloveDark, 0.056, 0.03, 0.052, 0.03, -0.004, 0.03, { r: 0.012 });
  rbox(h, mats.gloveDark, 0.02, 0.06, 0.04, 0.046, -0.04, 0.022, { r: 0.008 });
  for (let i = 0; i < 3; i++) {
    const y = -0.024 - i * 0.027;
    limb(h, mats.glove, [0.04, y, -0.016], [-0.026, y - 0.004, -0.022], 0.0115, 8);
  }
  // Trigger finger rests along the receiver above the guard.
  limb(h, mats.glove, [0.04, 0.026, -0.008], [0.004, 0.03, -0.06], 0.0105, 8);
  // Thumb wraps the left side.
  limb(h, mats.glove, [0.004, 0.014, 0.018], [-0.024, 0.026, -0.028], 0.012, 8);
  // Wrist, cuff and sleeve run back toward the camera's lower right.
  limb(h, mats.glove, [0.04, -0.074, 0.042], [0.075, -0.115, 0.09], 0.028, 10);
  rbox(h, mats.gloveDark, 0.062, 0.032, 0.062, 0.074, -0.112, 0.088, { rx: -0.75, r: 0.016 });
  limb(h, mats.sleeve, [0.08, -0.12, 0.1], [0.24, -0.3, 0.34], 0.033, 10);
}

/** Left hand supporting a handguard. `x,y,z` is the centre of the handguard at the grip point. */
function leftForeHand(parent: THREE.Object3D, x: number, y: number, z: number, width = 0.048): void {
  const half = width * 0.5;
  rbox(parent, mats.glove, width + 0.014, 0.034, 0.085, x - 0.004, y - 0.042, z, { r: 0.016 });
  rbox(parent, mats.gloveDark, 0.032, 0.022, 0.062, x - half - 0.002, y - 0.056, z, { r: 0.008 });
  for (let i = 0; i < 3; i++) {
    const fz = z - 0.03 + i * 0.028;
    limb(parent, mats.glove, [x + half * 0.6, y - 0.042, fz], [x + half + 0.012, y + 0.02, fz - 0.004], 0.0115, 8);
  }
  limb(parent, mats.glove, [x - half * 0.6, y - 0.044, z + 0.014], [x - half - 0.012, y + 0.022, z - 0.018], 0.012, 8);
  // Heel of the hand and forearm drop away to the lower left.
  limb(parent, mats.glove, [x - half * 0.4, y - 0.058, z + 0.046], [x - 0.085, y - 0.1, z + 0.1], 0.027, 10);
  rbox(parent, mats.gloveDark, 0.058, 0.032, 0.064, x - 0.086, y - 0.1, z + 0.1, { rx: -0.6, ry: 0.3, r: 0.016 });
  limb(parent, mats.sleeve, [x - 0.095, y - 0.11, z + 0.115], [x - 0.29, y - 0.25, z + 0.34], 0.033, 10);
}

/** Left hand cupping a pistol grip from the left. */
function leftPistolHand(parent: THREE.Object3D, gx: number, gy: number, gz: number, tilt = 0.3): void {
  const h = part(parent, gx, gy, gz, tilt, 0, 0);
  rbox(h, mats.glove, 0.03, 0.078, 0.06, -0.026, -0.036, 0.006, { r: 0.014 });
  rbox(h, mats.gloveDark, 0.022, 0.026, 0.052, -0.032, -0.004, -0.006, { r: 0.01 });
  for (let i = 0; i < 3; i++) {
    const y = -0.022 - i * 0.026;
    limb(h, mats.glove, [-0.018, y, -0.02], [0.024, y - 0.005, -0.028], 0.011, 8);
  }
  limb(h, mats.glove, [-0.014, 0.022, -0.018], [0.016, 0.028, -0.054], 0.0105, 8);
  limb(h, mats.glove, [-0.036, -0.07, 0.034], [-0.07, -0.106, 0.078], 0.026, 10);
  rbox(h, mats.gloveDark, 0.06, 0.032, 0.064, -0.07, -0.104, 0.078, { rx: -0.75, r: 0.016 });
  limb(h, mats.sleeve, [-0.076, -0.11, 0.088], [-0.22, -0.3, 0.32], 0.032, 10);
}

// ---------------------------------------------------------------------------
// Muzzle flash rig
// ---------------------------------------------------------------------------

let flashTexture: THREE.Texture | null = null;

function getFlashTexture(): THREE.Texture {
  if (flashTexture) return flashTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const glow = g.createRadialGradient(64, 64, 0, 64, 64, 62);
  glow.addColorStop(0, 'rgba(255,252,232,1)');
  glow.addColorStop(0.2, 'rgba(255,214,128,0.95)');
  glow.addColorStop(0.48, 'rgba(255,150,52,0.42)');
  glow.addColorStop(1, 'rgba(255,96,16,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, 128, 128);
  g.globalCompositeOperation = 'lighter';
  g.translate(64, 64);
  for (let i = 0; i < 8; i++) {
    g.rotate(Math.PI / 4);
    const len = i % 2 === 0 ? 62 : 40;
    const w = i % 2 === 0 ? 10 : 7;
    const lg = g.createLinearGradient(0, 0, len, 0);
    lg.addColorStop(0, 'rgba(255,244,204,0.95)');
    lg.addColorStop(1, 'rgba(255,150,52,0)');
    g.fillStyle = lg;
    g.beginPath();
    g.moveTo(0, -w);
    g.lineTo(len, 0);
    g.lineTo(0, w);
    g.closePath();
    g.fill();
  }
  flashTexture = new THREE.CanvasTexture(c);
  flashTexture.colorSpace = THREE.SRGBColorSpace;
  return flashTexture;
}

function addFlashRig(parent: THREE.Object3D, muzzle: V3): THREE.Group {
  const flash = new THREE.Group();
  flash.position.set(...muzzle);
  flash.visible = false;
  parent.add(flash);
  // Depth-tested and placed ahead of the muzzle so the sight housing and barrel
  // occlude the flash instead of letting it paint over the optic window.
  const mat = new THREE.MeshBasicMaterial({
    map: getFlashTexture(),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
    fog: false,
  });
  const core = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.02, 1),
    new THREE.MeshBasicMaterial({ color: 0xfff1c4, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }),
  );
  core.renderOrder = 9;
  flash.add(core);
  for (let i = 0; i < 2; i++) {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), mat);
    plane.rotation.z = i * (Math.PI / 4);
    plane.position.z = -0.018 - i * 0.012;
    plane.renderOrder = 10;
    flash.add(plane);
  }
  return flash;
}

/**
 * Bakes every static mesh of the weapon (body, furniture, hands) into one mesh
 * per material. Keeps draw calls around ten per weapon; moving parts stay separate.
 */
function mergeStatic(root: THREE.Group, keep: THREE.Object3D[]): void {
  root.updateMatrixWorld(true);
  const protectedNodes = new Set<THREE.Object3D>();
  for (const node of keep) node.traverse((child) => protectedNodes.add(child));

  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const baked: THREE.Mesh[] = [];
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (Array.isArray(obj.material)) return;
    let cursor: THREE.Object3D | null = obj;
    while (cursor) {
      if (protectedNodes.has(cursor)) return;
      cursor = cursor.parent;
    }
    const geom = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone();
    geom.applyMatrix4(obj.matrixWorld);
    for (const name of Object.keys(geom.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') geom.deleteAttribute(name);
    }
    geom.morphAttributes = {};
    const list = buckets.get(obj.material);
    if (list) list.push(geom);
    else buckets.set(obj.material, [geom]);
    baked.push(obj);
  });
  for (const mesh of baked) mesh.removeFromParent();
  for (const [material, geos] of buckets) {
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    root.add(new THREE.Mesh(merged, material));
    for (const g of geos) g.dispose();
  }
}

interface BuiltCore {
  mag: THREE.Object3D | null;
  magDrop: number;
  bolt: THREE.Object3D | null;
  boltTravel: number;
  muzzle: V3;
  eject: V3;
  sightY: number;
}

function finish(skin: WeaponSkin, build: (root: THREE.Group) => BuiltCore): BuiltWeapon {
  const group = new THREE.Group();
  const core = build(group);
  const keep: THREE.Object3D[] = [];
  if (core.mag) keep.push(core.mag);
  if (core.bolt) keep.push(core.bolt);
  mergeStatic(group, keep);
  const flash = addFlashRig(group, core.muzzle);
  const profile = VIEW_PROFILES[skin];
  return {
    group,
    mag: core.mag,
    magBase: core.mag ? core.mag.position.clone() : new THREE.Vector3(),
    magDrop: core.magDrop,
    bolt: core.bolt,
    boltBase: core.bolt ? core.bolt.position.clone() : new THREE.Vector3(),
    boltTravel: core.boltTravel,
    muzzle: new THREE.Vector3(...core.muzzle),
    eject: new THREE.Vector3(...core.eject),
    sightY: core.sightY,
    adsZ: profile.adsZ,
    hip: profile.hip,
    hipRot: profile.hipRot,
    reloadAmp: profile.reloadAmp,
    flash,
    flashTimer: 0,
    flashScale: 1,
  };
}

// ---------------------------------------------------------------------------
// MK18 CARBINE — FDE handguard and optic, holographic sight
// ---------------------------------------------------------------------------
function buildRifle(): BuiltWeapon {
  return finish('rifle', (root) => {
    // Receivers
    rbox(root, mats.steel, 0.048, 0.054, 0.22, 0, 0.014, -0.085, { r: 0.01 });
    rbox(root, mats.gunmetal, 0.042, 0.052, 0.18, 0, -0.03, -0.07, { r: 0.008 });
    rbox(root, mats.gunmetal, 0.046, 0.03, 0.062, 0, -0.05, -0.118, { r: 0.006 });
    // Top rail with teeth near the optic
    rbox(root, mats.steelDark, 0.024, 0.012, 0.5, 0, 0.046, -0.24, { r: 0.003 });
    for (let i = 0; i < 9; i++) {
      rbox(root, mats.steelDark, 0.027, 0.005, 0.012, 0, 0.052, -0.02 - i * 0.05, { r: 0.0015 });
    }
    // Handguard with M-LOK slots
    rbox(root, mats.fde, 0.05, 0.056, 0.27, 0, 0.012, -0.335, { r: 0.014 });
    for (let i = 0; i < 3; i++) {
      const z = -0.255 - i * 0.08;
      rbox(root, mats.steelDark, 0.004, 0.012, 0.05, 0.025, 0.012, z, { r: 0.001 });
      rbox(root, mats.steelDark, 0.004, 0.012, 0.05, -0.025, 0.012, z, { r: 0.001 });
      rbox(root, mats.steelDark, 0.012, 0.004, 0.05, 0, -0.0165, z, { r: 0.001 });
    }
    // Barrel, gas block and muzzle brake
    cylZ(root, mats.steelDark, 0.0085, 0.18, 0, 0, -0.535);
    rbox(root, mats.steelDark, 0.022, 0.042, 0.03, 0, 0.02, -0.488, { r: 0.004 });
    cylZ(root, mats.steelDark, 0.0145, 0.014, 0, 0, -0.605);
    cylZ(root, mats.steel, 0.0125, 0.055, 0, 0, -0.635);
    rbox(root, mats.steelDark, 0.006, 0.012, 0.03, 0.009, 0, -0.635, { r: 0.001 });
    rbox(root, mats.steelDark, 0.006, 0.012, 0.03, -0.009, 0, -0.635, { r: 0.001 });
    // Stock
    cylZ(root, mats.steelDark, 0.0155, 0.21, 0, 0.022, 0.112);
    cylZ(root, mats.gunmetal, 0.02, 0.022, 0, 0.022, 0.012);
    rbox(root, mats.fde, 0.042, 0.086, 0.145, 0, -0.004, 0.158, { r: 0.014 });
    rbox(root, mats.fde, 0.038, 0.022, 0.13, 0, 0.036, 0.152, { r: 0.008 });
    rbox(root, mats.steelDark, 0.036, 0.014, 0.03, 0, -0.036, 0.155, { r: 0.004 });
    rbox(root, mats.rubber, 0.046, 0.104, 0.024, 0, -0.014, 0.242, { r: 0.008 });
    // Grip, trigger and guard
    const grip = part(root, 0, -0.058, 0.0, 0.33, 0, 0);
    rbox(grip, mats.polymer, 0.034, 0.1, 0.046, 0, -0.05, 0, { r: 0.012 });
    rbox(grip, mats.steelDark, 0.036, 0.01, 0.05, 0, -0.103, 0, { r: 0.004 });
    rbox(root, mats.steelDark, 0.012, 0.006, 0.078, 0, -0.08, -0.07, { r: 0.002 });
    rbox(root, mats.steelDark, 0.01, 0.028, 0.008, 0, -0.068, -0.035, { r: 0.002 });
    rbox(root, mats.steel, 0.006, 0.026, 0.008, 0, -0.062, -0.06, { rx: -0.25, r: 0.002 });
    // Magazine
    const mag = part(root, 0, -0.058, -0.112, 0.16, 0, 0);
    rbox(mag, mats.fde, 0.03, 0.135, 0.056, 0, -0.06, 0, { r: 0.008 });
    rbox(mag, mats.polymer, 0.034, 0.016, 0.06, 0, -0.132, 0, { r: 0.005 });
    rbox(mag, mats.steelDark, 0.032, 0.008, 0.02, 0, -0.035, -0.02, { r: 0.002 });
    rbox(mag, mats.steelDark, 0.032, 0.008, 0.02, 0, -0.075, -0.02, { r: 0.002 });
    // Ejection port, deflector and charging handle
    rbox(root, mats.steelDark, 0.006, 0.022, 0.058, 0.0235, 0.02, -0.085, { r: 0.002 });
    rbox(root, mats.steel, 0.014, 0.018, 0.02, 0.028, 0.018, -0.052, { ry: -0.5, r: 0.004 });
    rbox(root, mats.steel, 0.016, 0.016, 0.045, 0.028, 0.014, -0.145, { r: 0.006 });
    const bolt = part(root, 0, 0.047, 0.0);
    rbox(bolt, mats.steelDark, 0.04, 0.01, 0.028, 0, 0, 0.012, { r: 0.004 });
    rbox(bolt, mats.steelDark, 0.02, 0.012, 0.05, 0, 0, 0.03, { r: 0.004 });
    // Holographic sight
    rbox(root, mats.steelDark, 0.042, 0.02, 0.088, 0, 0.061, -0.108, { r: 0.004 });
    rbox(root, mats.steelDark, 0.046, 0.01, 0.014, 0, 0.118, -0.148, { r: 0.003 });
    rbox(root, mats.steelDark, 0.046, 0.01, 0.014, 0, 0.118, -0.068, { r: 0.003 });
    rbox(root, mats.steelDark, 0.008, 0.046, 0.074, 0.021, 0.097, -0.108, { r: 0.003 });
    rbox(root, mats.steelDark, 0.008, 0.046, 0.074, -0.021, 0.097, -0.108, { r: 0.003 });
    rbox(root, mats.glass, 0.032, 0.036, 0.002, 0, 0.097, -0.12, { r: 0.0005 });
    rbox(root, mats.dotRed, 0.0045, 0.0045, 0.001, 0, 0.094, -0.117, { r: 0.002 });
    // Reticle ring drawn as four thin bars around the dot
    rbox(root, mats.dotRed, 0.0009, 0.016, 0.001, 0, 0.104, -0.117, { r: 0.0004 });
    rbox(root, mats.dotRed, 0.0009, 0.016, 0.001, 0, 0.084, -0.117, { r: 0.0004 });
    rbox(root, mats.dotRed, 0.016, 0.0009, 0.001, 0.008, 0.094, -0.117, { r: 0.0004 });
    rbox(root, mats.dotRed, 0.016, 0.0009, 0.001, -0.008, 0.094, -0.117, { r: 0.0004 });
    cylY(root, mats.steelDark, 0.006, 0.012, -0.026, 0.068, -0.12);
    cylY(root, mats.steelDark, 0.006, 0.012, -0.026, 0.068, -0.095);
    // Folded backup front sight
    rbox(root, mats.steelDark, 0.024, 0.012, 0.05, 0, 0.054, -0.455, { r: 0.004 });
    // Hands
    rightGripHand(root, 0, -0.055, 0.006, 0.33);
    leftForeHand(root, 0, 0.012, -0.335, 0.05);
    return {
      mag,
      magDrop: 0.18,
      bolt,
      boltTravel: 0.05,
      muzzle: [0, 0, -0.668],
      eject: [0.032, 0.026, -0.085],
      sightY: 0.094,
    };
  });
}

// ---------------------------------------------------------------------------
// MP5 SMG — compact, hooded ring sights, curved magazine
// ---------------------------------------------------------------------------
function buildSmg(): BuiltWeapon {
  return finish('smg', (root) => {
    rbox(root, mats.steelDark, 0.048, 0.066, 0.25, 0, 0.006, -0.075, { r: 0.01 });
    cylZ(root, mats.gunmetal, 0.024, 0.25, 0, 0.022, -0.075, 18);
    rbox(root, mats.steelDark, 0.05, 0.016, 0.05, 0, -0.042, -0.125, { r: 0.004 });
    // Cocking tube and handle
    cylZ(root, mats.steelDark, 0.011, 0.31, -0.013, 0.048, -0.205);
    cylZ(root, mats.gunmetal, 0.0135, 0.02, -0.013, 0.048, -0.36);
    const bolt = part(root, -0.028, 0.05, -0.255);
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.03, 10), mats.steel);
    knob.rotation.z = Math.PI / 2;
    knob.position.x = -0.012;
    bolt.add(knob);
    // Polymer handguard with vent slots
    rbox(root, mats.polymer, 0.052, 0.052, 0.155, 0, -0.006, -0.262, { r: 0.019 });
    for (let i = 0; i < 3; i++) {
      const z = -0.215 - i * 0.045;
      rbox(root, mats.rubber, 0.003, 0.011, 0.03, 0.0265, -0.004, z, { r: 0.001 });
      rbox(root, mats.rubber, 0.003, 0.011, 0.03, -0.0265, -0.004, z, { r: 0.001 });
    }
    // Barrel and muzzle
    cylZ(root, mats.steelDark, 0.009, 0.11, 0, 0.005, -0.385);
    cylZ(root, mats.steel, 0.0125, 0.03, 0, 0.005, -0.43);
    cylZ(root, mats.steelDark, 0.008, 0.012, 0, 0.005, -0.45);
    // Hooded ring front sight
    rbox(root, mats.steelDark, 0.03, 0.03, 0.028, 0, 0.054, -0.408, { r: 0.006 });
    const frontRing = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.0036, 8, 22), mats.steelDark);
    frontRing.position.set(0, 0.078, -0.408);
    root.add(frontRing);
    rbox(root, mats.steelDark, 0.0035, 0.028, 0.004, 0, 0.072, -0.406, { r: 0.001 });
    rbox(root, mats.dotWhite, 0.0032, 0.0032, 0.002, 0, 0.0865, -0.4, { r: 0.001 });
    // Rear drum sight
    rbox(root, mats.steelDark, 0.032, 0.02, 0.05, 0, 0.05, -0.03, { r: 0.005 });
    cylZ(root, mats.gunmetal, 0.012, 0.03, 0, 0.066, -0.025);
    rbox(root, mats.steelDark, 0.008, 0.024, 0.02, 0.016, 0.068, -0.016, { r: 0.003 });
    rbox(root, mats.steelDark, 0.008, 0.024, 0.02, -0.016, 0.068, -0.016, { r: 0.003 });
    const rearRing = new THREE.Mesh(new THREE.TorusGeometry(0.0085, 0.003, 8, 20), mats.steelDark);
    rearRing.position.set(0, 0.078, -0.008);
    root.add(rearRing);
    // Curved magazine
    const mag = part(root, 0, -0.05, -0.118, 0.05, 0, 0);
    rbox(mag, mats.steelDark, 0.028, 0.125, 0.05, 0, -0.05, 0, { r: 0.006 });
    rbox(mag, mats.steelDark, 0.028, 0.105, 0.05, 0, -0.142, -0.026, { rx: 0.5, r: 0.006 });
    rbox(mag, mats.rubber, 0.03, 0.012, 0.054, 0, -0.19, -0.058, { rx: 0.5, r: 0.004 });
    // Trigger housing and grip
    rbox(root, mats.steelDark, 0.016, 0.034, 0.085, 0, -0.052, -0.058, { r: 0.006 });
    rbox(root, mats.steelDark, 0.012, 0.006, 0.08, 0, -0.086, -0.072, { r: 0.002 });
    rbox(root, mats.steelDark, 0.01, 0.032, 0.008, 0, -0.072, -0.036, { r: 0.002 });
    rbox(root, mats.steel, 0.006, 0.026, 0.008, 0, -0.068, -0.064, { rx: -0.25, r: 0.002 });
    const grip = part(root, 0, -0.056, -0.008, 0.32, 0, 0);
    rbox(grip, mats.polymer, 0.036, 0.1, 0.05, 0, -0.05, 0, { r: 0.014 });
    rbox(grip, mats.steelDark, 0.038, 0.01, 0.052, 0, -0.102, 0, { r: 0.004 });
    // Selector lever and ejection port
    cylZ(root, mats.steel, 0.007, 0.012, -0.026, -0.022, -0.045);
    rbox(root, mats.steel, 0.006, 0.008, 0.03, -0.029, -0.022, -0.03, { r: 0.002 });
    rbox(root, mats.steelDark, 0.005, 0.022, 0.065, 0.024, 0.022, -0.09, { r: 0.002 });
    // Collapsible stock
    cylZ(root, mats.steelDark, 0.006, 0.2, 0.018, 0.024, 0.142);
    cylZ(root, mats.steelDark, 0.006, 0.2, -0.018, 0.024, 0.142);
    rbox(root, mats.steelDark, 0.022, 0.012, 0.03, 0, 0.024, 0.04, { r: 0.004 });
    rbox(root, mats.steelDark, 0.05, 0.085, 0.018, 0, 0.0, 0.226, { r: 0.006 });
    rbox(root, mats.rubber, 0.052, 0.092, 0.012, 0, 0.0, 0.238, { r: 0.004 });
    // Hands
    rightGripHand(root, 0, -0.055, -0.004, 0.32);
    leftForeHand(root, 0, -0.006, -0.268, 0.052);
    return {
      mag,
      magDrop: 0.21,
      bolt,
      boltTravel: 0.06,
      muzzle: [0, 0.005, -0.458],
      eject: [0.03, 0.03, -0.09],
      sightY: 0.08,
    };
  });
}

// ---------------------------------------------------------------------------
// M249 LIGHT MACHINE GUN — bulky receiver, ammo box and belt, ghost-ring sights
// ---------------------------------------------------------------------------
function buildLmg(): BuiltWeapon {
  return finish('lmg', (root) => {
    // Receiver and feed cover
    rbox(root, mats.gunmetal, 0.066, 0.09, 0.3, 0, 0.0, -0.1, { r: 0.012 });
    rbox(root, mats.steel, 0.06, 0.026, 0.17, 0, 0.058, -0.12, { r: 0.008 });
    cylZ(root, mats.steelDark, 0.009, 0.17, -0.034, 0.05, -0.12);
    rbox(root, mats.steelDark, 0.02, 0.03, 0.02, 0.036, 0.028, -0.03, { r: 0.005 });
    rbox(root, mats.steelDark, 0.01, 0.018, 0.075, 0.0305, 0.04, -0.11, { r: 0.003 });
    // Carry handle folded on the left
    limb(root, mats.steelDark, [-0.024, 0.074, -0.2], [-0.06, 0.088, -0.176], 0.007);
    limb(root, mats.steelDark, [-0.06, 0.088, -0.176], [-0.06, 0.088, -0.3], 0.0065);
    // Heat shield / handguard
    rbox(root, mats.polymer, 0.064, 0.064, 0.2, 0, -0.004, -0.36, { r: 0.018 });
    for (let i = 0; i < 4; i++) {
      const z = -0.29 - i * 0.045;
      rbox(root, mats.rubber, 0.003, 0.014, 0.028, 0.0325, 0.0, z, { r: 0.001 });
      rbox(root, mats.rubber, 0.003, 0.014, 0.028, -0.0325, 0.0, z, { r: 0.001 });
    }
    // Barrel, gas tube, gas block and flash hider
    cylZ(root, mats.steelDark, 0.012, 0.36, 0, 0.014, -0.6);
    cylZ(root, mats.steel, 0.009, 0.3, 0, -0.022, -0.58);
    rbox(root, mats.steelDark, 0.028, 0.068, 0.036, 0, 0.0, -0.725, { r: 0.006 });
    cylZ(root, mats.steel, 0.017, 0.085, 0, 0.014, -0.79);
    rbox(root, mats.steelDark, 0.008, 0.018, 0.05, 0.013, 0.014, -0.79, { r: 0.002 });
    rbox(root, mats.steelDark, 0.008, 0.018, 0.05, -0.013, 0.014, -0.79, { r: 0.002 });
    // Front sight tower
    rbox(root, mats.steelDark, 0.032, 0.052, 0.03, 0, 0.052, -0.715, { r: 0.006 });
    rbox(root, mats.steelDark, 0.006, 0.04, 0.022, 0.015, 0.082, -0.715, { r: 0.002 });
    rbox(root, mats.steelDark, 0.006, 0.04, 0.022, -0.015, 0.082, -0.715, { r: 0.002 });
    rbox(root, mats.steelDark, 0.004, 0.03, 0.005, 0, 0.084, -0.71, { r: 0.001 });
    rbox(root, mats.dotWhite, 0.0034, 0.0034, 0.002, 0, 0.098, -0.7, { r: 0.001 });
    // Rear ghost-ring sight
    rbox(root, mats.steelDark, 0.038, 0.022, 0.055, 0, 0.076, -0.03, { r: 0.006 });
    rbox(root, mats.steelDark, 0.008, 0.03, 0.03, 0.02, 0.09, -0.022, { r: 0.003 });
    rbox(root, mats.steelDark, 0.008, 0.03, 0.03, -0.02, 0.09, -0.022, { r: 0.003 });
    const ghost = new THREE.Mesh(new THREE.TorusGeometry(0.0105, 0.0034, 8, 20), mats.steelDark);
    ghost.position.set(0, 0.096, -0.006);
    root.add(ghost);
    // Stock
    rbox(root, mats.polymer, 0.046, 0.09, 0.22, 0, -0.02, 0.16, { r: 0.016 });
    rbox(root, mats.polymer, 0.044, 0.03, 0.14, 0, 0.032, 0.152, { r: 0.01 });
    rbox(root, mats.steelDark, 0.048, 0.028, 0.09, 0, -0.036, 0.19, { r: 0.008 });
    rbox(root, mats.rubber, 0.054, 0.118, 0.024, 0, -0.02, 0.276, { r: 0.008 });
    // Grip and trigger group
    const grip = part(root, 0, -0.062, 0.028, 0.3, 0, 0);
    rbox(grip, mats.polymer, 0.04, 0.11, 0.052, 0, -0.05, 0, { r: 0.014 });
    rbox(grip, mats.steelDark, 0.042, 0.01, 0.056, 0, -0.108, 0, { r: 0.004 });
    rbox(root, mats.steelDark, 0.014, 0.007, 0.09, 0, -0.092, -0.05, { r: 0.002 });
    rbox(root, mats.steelDark, 0.012, 0.036, 0.009, 0, -0.076, -0.012, { r: 0.002 });
    rbox(root, mats.steel, 0.007, 0.028, 0.009, 0, -0.07, -0.044, { rx: -0.25, r: 0.002 });
    // Charging handle (animated on fire)
    const bolt = part(root, 0.038, 0.038, -0.055);
    rbox(bolt, mats.steel, 0.022, 0.014, 0.03, 0.008, 0, 0, { r: 0.005 });
    // Ammo box and belt
    const mag = part(root, 0.034, -0.062, -0.12);
    rbox(mag, mats.olive, 0.086, 0.12, 0.15, 0, -0.058, 0, { r: 0.016 });
    rbox(mag, mats.olive, 0.092, 0.018, 0.156, 0, 0.004, 0, { r: 0.006 });
    rbox(mag, mats.steelDark, 0.03, 0.022, 0.012, 0, 0.0, 0.078, { r: 0.004 });
    for (let i = 0; i < 5; i++) {
      rbox(mag, mats.brass, 0.03, 0.013, 0.013, -0.004 - i * 0.006, 0.02 + i * 0.02, 0.02 - i * 0.002, {
        rx: 0.5 - i * 0.25,
        r: 0.003,
      });
    }
    // Hands
    rightGripHand(root, 0, -0.058, 0.036, 0.3);
    leftForeHand(root, 0, -0.004, -0.36, 0.064);
    return {
      mag,
      magDrop: 0.25,
      bolt,
      boltTravel: 0.055,
      muzzle: [0, 0.014, -0.838],
      eject: [0.036, 0.05, -0.09],
      sightY: 0.096,
    };
  });
}

// ---------------------------------------------------------------------------
// M40 MARKSMAN RIFLE — olive stock, bolt handle, scoped
// ---------------------------------------------------------------------------
function buildSniper(): BuiltWeapon {
  return finish('sniper', (root) => {
    // Stock and forend
    rbox(root, mats.olive, 0.052, 0.058, 0.4, 0, -0.03, -0.29, { r: 0.018 });
    rbox(root, mats.olive, 0.048, 0.046, 0.08, 0, -0.028, -0.52, { r: 0.014 });
    rbox(root, mats.olive, 0.05, 0.1, 0.24, 0, -0.04, 0.17, { r: 0.018 });
    rbox(root, mats.olive, 0.046, 0.034, 0.13, 0, 0.022, 0.145, { r: 0.014 });
    rbox(root, mats.rubber, 0.054, 0.112, 0.024, 0, -0.035, 0.298, { r: 0.008 });
    rbox(root, mats.olive, 0.046, 0.062, 0.075, 0, -0.068, 0.04, { rx: 0.32, r: 0.02 });
    // Receiver
    rbox(root, mats.steel, 0.05, 0.056, 0.2, 0, 0.016, -0.05, { r: 0.008 });
    rbox(root, mats.gunmetal, 0.046, 0.034, 0.18, 0, -0.016, -0.05, { r: 0.006 });
    // Barrel and muzzle
    cylZ(root, mats.steelDark, 0.012, 0.6, 0, 0.016, -0.4);
    cylZ(root, mats.steel, 0.014, 0.03, 0, 0.016, -0.695);
    // Trigger guard and trigger
    rbox(root, mats.steelDark, 0.012, 0.006, 0.08, 0, -0.072, -0.035, { r: 0.002 });
    rbox(root, mats.steelDark, 0.01, 0.03, 0.008, 0, -0.058, -0.078, { r: 0.002 });
    rbox(root, mats.steel, 0.006, 0.026, 0.008, 0, -0.052, -0.04, { rx: -0.2, r: 0.002 });
    // Bolt with handle (animated during reload and after shots)
    const bolt = part(root, 0, 0.018, -0.015);
    cylZ(bolt, mats.steel, 0.012, 0.11, 0, 0.004, -0.01);
    limb(bolt, mats.steel, [0.016, 0.004, 0.0], [0.052, -0.012, 0.03], 0.0065);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.0145, 14, 10), mats.steelDark);
    knob.position.set(0.056, -0.014, 0.033);
    bolt.add(knob);
    // Scope rail, mounts and tube
    rbox(root, mats.steelDark, 0.024, 0.014, 0.3, 0, 0.05, -0.09, { r: 0.004 });
    rbox(root, mats.steelDark, 0.03, 0.034, 0.022, 0, 0.072, -0.18, { r: 0.005 });
    rbox(root, mats.steelDark, 0.03, 0.034, 0.022, 0, 0.072, -0.005, { r: 0.005 });
    cylZ(root, mats.gunmetal, 0.019, 0.3, 0, 0.102, -0.095, 22);
    cylZ(root, mats.gunmetal, 0.028, 0.085, 0, 0.102, -0.272, 22);
    cylZ(root, mats.steelDark, 0.0295, 0.01, 0, 0.102, -0.316, 22);
    cylZ(root, mats.gunmetal, 0.025, 0.07, 0, 0.102, 0.085, 22);
    cylZ(root, mats.rubber, 0.0268, 0.016, 0, 0.102, 0.122, 22);
    cylZ(root, mats.lensFront, 0.022, 0.002, 0, 0.102, 0.1265, 22);
    rbox(root, mats.steelDark, 0.026, 0.022, 0.03, 0.0, 0.07, -0.095, { r: 0.006 });
    rbox(root, mats.steelDark, 0.026, 0.022, 0.03, 0.0, 0.07, -0.006, { r: 0.006 });
    // Turrets
    cylY(root, mats.steelDark, 0.01, 0.024, 0, 0.13, -0.06);
    const wind = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.022, 12), mats.steelDark);
    wind.rotation.z = Math.PI / 2;
    wind.position.set(-0.026, 0.102, -0.06);
    root.add(wind);
    const side = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.018, 12), mats.steelDark);
    side.rotation.z = Math.PI / 2;
    side.position.set(0.026, 0.102, -0.06);
    root.add(side);
    // Folded bipod
    limb(root, mats.steelDark, [0.022, -0.055, -0.46], [0.03, -0.05, -0.2], 0.006);
    limb(root, mats.steelDark, [-0.022, -0.055, -0.46], [-0.03, -0.05, -0.2], 0.006);
    rbox(root, mats.steelDark, 0.05, 0.016, 0.03, 0, -0.055, -0.465, { r: 0.005 });
    // Hands
    rightGripHand(root, 0, -0.038, 0.055, 0.45);
    leftForeHand(root, 0, -0.03, -0.33, 0.054);
    return {
      mag: null,
      magDrop: 0,
      bolt,
      boltTravel: 0.075,
      muzzle: [0, 0.016, -0.715],
      eject: [0.03, 0.032, -0.035],
      sightY: 0.102,
    };
  });
}

// ---------------------------------------------------------------------------
// M9 SIDEARM — two-hand grip, three-dot sights, moving slide
// ---------------------------------------------------------------------------
function buildPistol(): BuiltWeapon {
  return finish('pistol', (root) => {
    // Slide (animated)
    const bolt = part(root, 0, 0.032, -0.06);
    rbox(bolt, mats.steel, 0.032, 0.036, 0.205, 0, 0, 0, { r: 0.008 });
    for (let i = 0; i < 4; i++) {
      rbox(bolt, mats.steelDark, 0.0335, 0.028, 0.005, 0, 0, 0.058 + i * 0.011, { r: 0.0015 });
    }
    rbox(bolt, mats.steelDark, 0.008, 0.012, 0.042, 0.013, 0.004, 0.0, { r: 0.002 });
    rbox(bolt, mats.steel, 0.02, 0.02, 0.03, 0, 0.0, -0.1, { r: 0.006 });
    // Front sight with white dot
    rbox(bolt, mats.steelDark, 0.006, 0.012, 0.012, 0, 0.023, -0.088, { r: 0.002 });
    rbox(bolt, mats.dotWhite, 0.0034, 0.0036, 0.002, 0, 0.026, -0.081, { r: 0.001 });
    // Rear sight with two white dots
    rbox(bolt, mats.steelDark, 0.026, 0.012, 0.014, 0, 0.022, 0.09, { r: 0.003 });
    rbox(bolt, mats.steelDark, 0.008, 0.012, 0.012, 0.009, 0.03, 0.092, { r: 0.002 });
    rbox(bolt, mats.steelDark, 0.008, 0.012, 0.012, -0.009, 0.03, 0.092, { r: 0.002 });
    rbox(bolt, mats.dotWhite, 0.0034, 0.0036, 0.002, 0.009, 0.031, 0.099, { r: 0.001 });
    rbox(bolt, mats.dotWhite, 0.0034, 0.0036, 0.002, -0.009, 0.031, 0.099, { r: 0.001 });
    // Frame, rail and barrel
    rbox(root, mats.polymer, 0.032, 0.03, 0.175, 0, 0.0, -0.05, { r: 0.008 });
    rbox(root, mats.gunmetal, 0.03, 0.016, 0.09, 0, 0.008, -0.115, { r: 0.005 });
    cylZ(root, mats.steel, 0.0075, 0.05, 0, 0.026, -0.145);
    cylZ(root, mats.steelDark, 0.005, 0.004, 0, 0.026, -0.171);
    // Hammer, slide stop and takedown lever
    rbox(root, mats.steelDark, 0.01, 0.022, 0.014, 0, 0.016, 0.05, { rx: -0.35, r: 0.003 });
    rbox(root, mats.steelDark, 0.005, 0.008, 0.05, -0.018, 0.02, -0.035, { r: 0.002 });
    cylZ(root, mats.steel, 0.006, 0.036, 0, 0.014, -0.075);
    // Grip with panels and magazine
    const gripFrame = part(root, 0, -0.012, 0.032, 0.26, 0, 0);
    rbox(gripFrame, mats.polymer, 0.034, 0.105, 0.054, 0, -0.05, 0, { r: 0.014 });
    rbox(gripFrame, mats.rubber, 0.0365, 0.07, 0.04, 0, -0.052, 0.0, { r: 0.006 });
    rbox(gripFrame, mats.steelDark, 0.036, 0.008, 0.056, 0, -0.1, 0, { r: 0.003 });
    const mag = part(root, 0, -0.012, 0.032, 0.26, 0, 0);
    rbox(mag, mats.steelDark, 0.024, 0.088, 0.04, 0, -0.056, 0, { r: 0.004 });
    rbox(mag, mats.steel, 0.036, 0.014, 0.058, 0, -0.104, 0, { r: 0.005 });
    // Trigger guard and trigger
    rbox(root, mats.polymer, 0.014, 0.006, 0.07, 0, -0.056, -0.025, { r: 0.002 });
    rbox(root, mats.polymer, 0.012, 0.04, 0.008, 0, -0.038, -0.06, { rx: 0.15, r: 0.002 });
    rbox(root, mats.steel, 0.006, 0.026, 0.008, 0, -0.032, -0.03, { rx: -0.2, r: 0.002 });
    // Hands
    rightGripHand(root, 0, -0.012, 0.036, 0.26);
    leftPistolHand(root, 0, -0.012, 0.036, 0.26);
    return {
      mag,
      magDrop: 0.17,
      bolt,
      boltTravel: 0.028,
      muzzle: [0, 0.026, -0.175],
      eject: [0.022, 0.046, -0.06],
      sightY: 0.061,
    };
  });
}

const BUILDERS: Record<WeaponSkin, () => BuiltWeapon> = {
  rifle: buildRifle,
  smg: buildSmg,
  lmg: buildLmg,
  sniper: buildSniper,
  pistol: buildPistol,
};

export function buildWeaponModel(skin: WeaponSkin): BuiltWeapon {
  return BUILDERS[skin]();
}
