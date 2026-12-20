import * as THREE from 'three';

// Weapon definitions use meters per second for projectiles and radians for spread/recoil.
export const WEAPONS = [
  {
    id: 'm4',
    slot: '1',
    name: 'M4A1 CARBINE',
    short: 'M4A1',
    caliber: '5.56×45 MM',
    kind: 'rifle',
    sound: 'rifle',
    damage: 36,
    headMult: 2.35,
    rpm: 780,
    magSize: 30,
    reserveMax: 180,
    reloadTime: 2.25,
    auto: true,
    defaultMode: 'AUTO',
    spreadHip: 0.026,
    spreadAds: 0.0032,
    recoilPitch: 0.0105,
    recoilYaw: 0.0045,
    adsZoom: 0.72,
    bulletSpeed: 760,
    rangeStart: 45,
    rangeEnd: 165,
    minDamageMult: 0.55,
    scope: false,
    sightHeight: 0.112,
    hipPos: new THREE.Vector3(0.235, -0.235, -0.47),
    adsPos: new THREE.Vector3(0.0, -0.112, -0.335),
    muzzle: new THREE.Vector3(0, 0.015, -0.69),
  },
  {
    id: 'mk14',
    slot: '2',
    name: 'MK14 EBR',
    short: 'MK14',
    caliber: '7.62×51 MM',
    kind: 'dmr',
    sound: 'dmr',
    damage: 84,
    headMult: 2.25,
    rpm: 190,
    magSize: 10,
    reserveMax: 50,
    reloadTime: 2.85,
    auto: false,
    defaultMode: 'SEMI',
    spreadHip: 0.04,
    spreadAds: 0.0007,
    recoilPitch: 0.032,
    recoilYaw: 0.011,
    adsZoom: 0.34,
    bulletSpeed: 860,
    rangeStart: 260,
    rangeEnd: 430,
    minDamageMult: 0.82,
    scope: true,
    sightHeight: 0.12,
    hipPos: new THREE.Vector3(0.245, -0.25, -0.48),
    adsPos: new THREE.Vector3(0.0, -0.12, -0.30),
    muzzle: new THREE.Vector3(0, 0.015, -0.93),
  },
  {
    id: 'm17',
    slot: '3',
    name: 'M17 SIDEARM',
    short: 'M17',
    caliber: '9×19 MM',
    kind: 'pistol',
    sound: 'pistol',
    damage: 30,
    headMult: 2.2,
    rpm: 400,
    magSize: 17,
    reserveMax: 68,
    reloadTime: 1.65,
    auto: false,
    defaultMode: 'SEMI',
    spreadHip: 0.021,
    spreadAds: 0.0055,
    recoilPitch: 0.017,
    recoilYaw: 0.005,
    adsZoom: 0.84,
    bulletSpeed: 390,
    rangeStart: 18,
    rangeEnd: 55,
    minDamageMult: 0.5,
    scope: false,
    sightHeight: 0.055,
    hipPos: new THREE.Vector3(0.185, -0.165, -0.43),
    adsPos: new THREE.Vector3(0.0, -0.055, -0.37),
    muzzle: new THREE.Vector3(0, 0.018, -0.235),
  },
];

const M = {
  metal: new THREE.MeshStandardMaterial({ color: 0x4e555b, roughness: 0.44, metalness: 0.68 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x25292d, roughness: 0.6, metalness: 0.32 }),
  polymer: new THREE.MeshStandardMaterial({ color: 0x343a3f, roughness: 0.82, metalness: 0.08 }),
  tan: new THREE.MeshStandardMaterial({ color: 0x9c8b6b, roughness: 0.84, metalness: 0.06 }),
  olive: new THREE.MeshStandardMaterial({ color: 0x5c634f, roughness: 0.8, metalness: 0.08 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x1b1d1f, roughness: 0.95, metalness: 0.0 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x1c3642, roughness: 0.1, metalness: 0.4, transparent: true, opacity: 0.3, depthWrite: false }),
  lens: new THREE.MeshBasicMaterial({ color: 0x86c7dd, transparent: true, opacity: 0.42 }),
  lensDark: new THREE.MeshBasicMaterial({ color: 0x15242e, transparent: true, opacity: 0.75 }),
  reticle: new THREE.MeshBasicMaterial({ color: 0xff4234 }),
  flash: new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  flashCore: new THREE.MeshBasicMaterial({ color: 0xfff3cf, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
};

const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 10);
const CONE = new THREE.ConeGeometry(1, 1, 8, 1, true);
const SPH = new THREE.SphereGeometry(1, 8, 6);
const TORUS = new THREE.TorusGeometry(1, 0.22, 6, 12);

function part(parent, geo, mat, sx, sy, sz, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}
const bx = (p, mat, sx, sy, sz, x, y, z, rx = 0, ry = 0, rz = 0) => part(p, BOX, mat, sx, sy, sz, x, y, z, rx, ry, rz);
// Cylinder axis Y -> Z uses rotation.x = PI/2.
const cz = (p, mat, r, len, x, y, z, rx = Math.PI / 2) => part(p, CYL, mat, r, len, r, x, y, z, rx, 0, 0);

function addFlash(group, muzzle, scale = 1) {
  const fg = new THREE.Group();
  fg.position.copy(muzzle);
  const outer = new THREE.Mesh(CONE, M.flash);
  outer.scale.set(0.07 * scale, 0.26 * scale, 0.07 * scale);
  outer.rotation.x = -Math.PI / 2;
  outer.position.z = -0.10 * scale;
  fg.add(outer);
  const inner = new THREE.Mesh(CONE, M.flashCore);
  inner.scale.set(0.032 * scale, 0.14 * scale, 0.032 * scale);
  inner.rotation.x = -Math.PI / 2;
  inner.position.z = -0.045 * scale;
  fg.add(inner);
  const side = new THREE.Mesh(CONE, M.flash);
  side.scale.set(0.035 * scale, 0.16 * scale, 0.035 * scale);
  side.rotation.x = -Math.PI / 2;
  side.rotation.z = Math.PI / 2;
  side.position.set(0.07 * scale, 0, -0.03);
  fg.add(side);
  fg.visible = false;
  group.add(fg);
  return fg;
}

function buildM4() {
  const g = new THREE.Group();
  // receivers
  bx(g, M.metal, 0.062, 0.074, 0.26, 0, 0.012, -0.07);
  bx(g, M.dark, 0.054, 0.064, 0.2, 0, -0.044, -0.01);
  bx(g, M.metal, 0.068, 0.02, 0.075, 0, 0.058, -0.05); // sight base/rail
  // handguard
  bx(g, M.tan, 0.058, 0.064, 0.25, 0, 0.012, -0.315);
  for (let i = 0; i < 5; i++) bx(g, M.dark, 0.064, 0.012, 0.022, 0, 0.047, -0.215 - i * 0.05);
  bx(g, M.dark, 0.012, 0.03, 0.2, 0.036, 0.012, -0.315);
  // barrel + muzzle
  cz(g, M.dark, 0.0115, 0.27, 0, 0.015, -0.50);
  cz(g, M.metal, 0.018, 0.07, 0, 0.015, -0.66);
  for (let i = 0; i < 3; i++) part(g, TORUS, M.black || M.dark, 0.014, 0.014, 0.008, 0, 0.015, -0.64 - i * 0.02, 0, 0, 0);
  bx(g, M.dark, 0.032, 0.044, 0.035, 0, 0.034, -0.43); // gas block
  bx(g, M.dark, 0.012, 0.03, 0.03, 0, 0.06, -0.615); // folded front sight
  // stock
  cz(g, M.metal, 0.015, 0.14, 0, 0.006, 0.18);
  bx(g, M.polymer, 0.046, 0.095, 0.17, 0, -0.026, 0.255);
  bx(g, M.rubber, 0.054, 0.125, 0.022, 0, -0.028, 0.35);
  bx(g, M.dark, 0.05, 0.032, 0.07, 0, 0.026, 0.24);
  // grip + trigger guard + magazine
  bx(g, M.polymer, 0.042, 0.105, 0.05, 0, -0.105, 0.045, -0.3);
  bx(g, M.metal, 0.008, 0.05, 0.01, 0, -0.072, -0.03);
  bx(g, M.polymer, 0.045, 0.14, 0.065, 0, -0.118, -0.062, 0.12);
  bx(g, M.polymer, 0.041, 0.05, 0.062, 0, -0.188, -0.052, -0.16);
  bx(g, M.dark, 0.012, 0.03, 0.06, 0.04, 0.006, -0.06); // ejection port
  bx(g, M.metal, 0.02, 0.012, 0.04, 0.035, 0.02, 0.02); // forward assist
  // red dot sight (optics centered at y=0.112)
  bx(g, M.dark, 0.036, 0.016, 0.08, 0, 0.076, -0.04);
  bx(g, M.dark, 0.054, 0.012, 0.078, 0, 0.153, -0.04);
  bx(g, M.dark, 0.01, 0.072, 0.078, -0.025, 0.114, -0.04);
  bx(g, M.dark, 0.01, 0.072, 0.078, 0.025, 0.114, -0.04);
  const lens = part(g, BOX, M.glass, 0.04, 0.066, 0.003, 0, 0.114, -0.073);
  lens.renderOrder = 2;
  part(g, SPH, M.reticle, 0.0037, 0.0037, 0.0037, 0, 0.112, -0.062);
  // charging handle sling loop
  bx(g, M.metal, 0.03, 0.012, 0.014, 0, 0.052, 0.07);
  const flash = addFlash(g, WEAPONS[0].muzzle, 1);
  return { group: g, flash };
}

function buildMk14() {
  const g = new THREE.Group();
  bx(g, M.metal, 0.072, 0.085, 0.34, 0, 0.01, -0.08);
  bx(g, M.dark, 0.064, 0.07, 0.22, 0, -0.045, -0.02);
  bx(g, M.olive, 0.062, 0.062, 0.34, 0, 0.008, -0.41);
  for (let i = 0; i < 7; i++) bx(g, M.dark, 0.068, 0.014, 0.026, 0, 0.045, -0.27 - i * 0.05);
  bx(g, M.dark, 0.014, 0.04, 0.27, 0.037, 0.008, -0.41);
  cz(g, M.dark, 0.015, 0.35, 0, 0.014, -0.68);
  cz(g, M.metal, 0.024, 0.085, 0, 0.014, -0.875);
  for (let i = 0; i < 4; i++) part(g, TORUS, M.dark, 0.019, 0.019, 0.01, 0, 0.014, -0.845 - i * 0.02, 0, 0, 0);
  bx(g, M.dark, 0.036, 0.05, 0.04, 0, 0.035, -0.57);
  // stock with adjustable cheek rest
  cz(g, M.metal, 0.017, 0.16, 0, 0.006, 0.18);
  bx(g, M.polymer, 0.058, 0.09, 0.21, 0, -0.024, 0.27);
  bx(g, M.polymer, 0.062, 0.04, 0.13, 0, 0.035, 0.255);
  bx(g, M.rubber, 0.066, 0.13, 0.024, 0, -0.024, 0.385);
  bx(g, M.dark, 0.06, 0.035, 0.09, 0, 0.0, 0.17);
  bx(g, M.olive, 0.05, 0.04, 0.1, 0, -0.075, 0.27);
  // grip + mag
  bx(g, M.polymer, 0.046, 0.11, 0.052, 0, -0.108, 0.05, -0.28);
  bx(g, M.metal, 0.008, 0.052, 0.011, 0, -0.075, -0.035);
  bx(g, M.dark, 0.05, 0.17, 0.08, 0, -0.13, -0.085, 0.12);
  bx(g, M.dark, 0.012, 0.032, 0.065, 0.04, 0.005, -0.07);
  // folded bipod hint
  cz(g, M.dark, 0.009, 0.24, 0, -0.045, -0.61);
  // large scope, optical axis at y = 0.12
  cz(g, M.dark, 0.036, 0.28, 0, 0.12, -0.11);
  cz(g, M.dark, 0.052, 0.085, 0, 0.12, -0.26);
  cz(g, M.dark, 0.044, 0.07, 0, 0.12, 0.04);
  cz(g, M.metal, 0.039, 0.025, 0, 0.12, -0.305);
  part(g, BOX, M.lens, 0.074, 0.074, 0.004, 0, 0.12, -0.318);
  part(g, SPH, M.lensDark, 0.038, 0.038, 0.006, 0, 0.12, 0.078);
  // turrets
  part(g, CYL, M.metal, 0.019, 0.036, 0.019, 0, 0.165, -0.11, 0, 0, 0);
  part(g, CYL, M.metal, 0.017, 0.034, 0.017, 0.045, 0.12, -0.11, 0, 0, Math.PI / 2);
  // mounts
  bx(g, M.metal, 0.03, 0.07, 0.03, 0, 0.07, -0.19);
  bx(g, M.metal, 0.03, 0.07, 0.03, 0, 0.07, -0.025);
  bx(g, M.metal, 0.05, 0.022, 0.28, 0, 0.052, -0.1);
  const flash = addFlash(g, WEAPONS[1].muzzle, 1.25);
  return { group: g, flash };
}

function buildM17() {
  const g = new THREE.Group();
  bx(g, M.metal, 0.044, 0.055, 0.225, 0, 0.018, -0.09);
  for (let i = 0; i < 6; i++) bx(g, M.dark, 0.046, 0.05, 0.006, 0, 0.018, 0.0 - i * 0.025);
  bx(g, M.polymer, 0.042, 0.04, 0.19, 0, -0.028, -0.06);
  bx(g, M.polymer, 0.042, 0.14, 0.066, 0, -0.103, 0.018, -0.25);
  bx(g, M.dark, 0.047, 0.03, 0.068, 0, -0.155, 0.038, -0.25);
  bx(g, M.polymer, 0.011, 0.014, 0.09, 0, -0.064, -0.075);
  bx(g, M.dark, 0.008, 0.03, 0.011, 0, -0.056, -0.04, 0.3);
  cz(g, M.metal, 0.0105, 0.07, 0, 0.02, -0.20);
  bx(g, M.dark, 0.012, 0.014, 0.014, 0, 0.052, -0.185);
  bx(g, M.dark, 0.02, 0.012, 0.014, 0, 0.052, 0.008);
  bx(g, M.dark, 0.01, 0.018, 0.016, -0.019, 0.058, 0.008);
  bx(g, M.dark, 0.01, 0.018, 0.016, 0.019, 0.058, 0.008);
  bx(g, M.dark, 0.014, 0.03, 0.006, 0, 0.026, 0.022);
  bx(g, M.metal, 0.012, 0.025, 0.03, 0.029, 0.015, -0.045);
  const flash = addFlash(g, WEAPONS[2].muzzle, 0.72);
  return { group: g, flash };
}

export class WeaponView {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.01, 12);
    this.scene.add(this.camera);

    const hemi = new THREE.HemisphereLight(0xd4e0f0, 0x46423c, 3.0);
    this.scene.add(hemi);
    this.keyLight = new THREE.DirectionalLight(0xffe8cf, 3.1);
    this.keyLight.position.set(1.2, 2.0, 1.4);
    this.scene.add(this.keyLight);
    this.rimLight = new THREE.DirectionalLight(0x9fb8d8, 1.5);
    this.rimLight.position.set(-1.5, 0.6, -1.2);
    this.scene.add(this.rimLight);

    this.rig = new THREE.Group();
    this.scene.add(this.rig);

    this.models = [buildM4(), buildMk14(), buildM17()];
    this.groups = [];
    this.flashes = [];
    for (const m of this.models) {
      this.rig.add(m.group);
      m.group.visible = false;
      this.groups.push(m.group);
      this.flashes.push(m.flash);
    }
    this.rig.position.copy(WEAPONS[0].hipPos);
    this.groups[0].visible = true;

    this.kick = 0;
    this.flashT = 0;
    this.current = 0;
    this._pos = new THREE.Vector3();
    this._rot = new THREE.Vector3();
    this.time = 0;
  }

  setAspect(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  setWeapon(i) {
    this.current = i;
    for (let k = 0; k < this.groups.length; k++) this.groups[k].visible = k === i;
  }

  fire(i) {
    this.flashT = 0.055;
    this.kick = Math.min(1.25, this.kick + 0.85);
    const f = this.flashes[i];
    if (f) {
      f.rotation.z = Math.random() * Math.PI * 2;
      const s = 0.8 + Math.random() * 0.55;
      f.scale.setScalar(s);
    }
  }

  update(dt, s) {
    this.time += dt;
    const def = WEAPONS[s.weaponIndex];
    const eased = s.adsT * s.adsT * (3 - 2 * s.adsT);

    // decay fire visuals
    this.kick *= Math.exp(-13 * dt);
    if (this.flashT > 0) this.flashT -= dt;
    const flashing = this.flashT > 0;
    for (let i = 0; i < this.flashes.length; i++) {
      this.flashes[i].visible = flashing && i === s.weaponIndex && !(def.scope && eased > 0.6);
    }

    const hip = def.hipPos;
    const ads = def.adsPos;
    let px = hip.x + (ads.x - hip.x) * eased;
    let py = hip.y + (ads.y - hip.y) * eased;
    let pz = hip.z + (ads.z - hip.z) * eased;

    // walk bob
    const bob = s.bobAmp * (1 - 0.86 * eased);
    px += Math.cos(s.bobPhase) * 0.011 * bob;
    py += -Math.abs(Math.sin(s.bobPhase)) * 0.013 * bob + 0.005 * bob;

    // sprint carry
    const sp = s.sprintT;
    px += sp * 0.035;
    py -= sp * 0.095;
    pz += sp * 0.02;

    // weapon lowered while switching / climbing
    const low = s.switchLower || 0;
    py -= low * 0.32;
    px += low * 0.05;

    // look sway + idle breathing
    const swayScale = 1 - 0.68 * eased;
    px += s.swayX * 0.045 * swayScale + Math.sin(this.time * 0.9) * 0.0018 * swayScale;
    py += s.swayY * 0.04 * swayScale + Math.sin(this.time * 1.35) * 0.0024 * swayScale;
    px += s.moveStrafe * 0.018 * (1 - 0.8 * eased);

    // recoil kick (viewmodel slides toward camera)
    const k = this.kick;
    pz += k * 0.038;
    py += k * 0.014 * (1 - eased * 0.4);

    this._pos.set(px, py, pz);
    const damp = 1 - Math.exp(-20 * dt);
    this.rig.position.lerp(this._pos, damp);

    const reloadArc = s.reloading ? Math.sin(Math.PI * Math.max(0, Math.min(1, s.reloadProgress))) : 0;
    let rx = -sp * 0.17 + s.swayY * 0.1 * swayScale + k * 0.035 - reloadArc * 0.42 + Math.abs(Math.sin(s.bobPhase)) * 0.006 * bob;
    let ry = -sp * 0.28 + s.swayX * 0.13 * swayScale + reloadArc * 0.16;
    let rz = sp * 0.24 + s.swayX * 0.09 * swayScale - reloadArc * 0.3 + s.moveStrafe * 0.035 * (1 - eased);
    rx += low * -0.35;
    this.rig.rotation.x += (rx - this.rig.rotation.x) * damp;
    this.rig.rotation.y += (ry - this.rig.rotation.y) * damp;
    this.rig.rotation.z += (rz - this.rig.rotation.z) * damp;

    // scoped weapons hide the viewmodel behind the scope overlay
    const scoped = def.scope && eased > 0.58;
    for (let i = 0; i < this.groups.length; i++) {
      this.groups[i].visible = i === s.weaponIndex && !scoped;
    }
  }

  render(renderer) {
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }
}
