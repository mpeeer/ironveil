import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, smoothstep, fbm, vnoise, mulberry32, segBox, segCylY } from './world/util.js';
import { buildTextures } from './world/textures.js';
import { STRUCTURE_METHODS } from './structures.js';
import { SITE_METHODS } from './sites.js';

const ENVS = {
  dawn: {
    skyTop: '#1b3556', skyHorizon: '#e7a569', skyBottom: '#6b564d', sunColor: '#ffd2a0', sunDir: [0.55, 0.36, 0.28],
    sunIntensity: 2.7, hemiSky: '#a3bddb', hemiGround: '#4f4637', hemiIntensity: 1.2,
    fogColor: '#c49a80', fogNear: 60, fogFar: 360, stars: 0, sunDisc: 1.2,
    mountainNear: '#6f6876', mountainFar: '#99868b', snow: '#e0c8ba',
    groundGrass: '#5c6347', groundDry: '#817853', groundRock: '#716b62',
    treeA: '#314a37', treeB: '#4d5c39', trunk: '#493a2c', tuft: '#6f7451',
    roadType: 'asphalt', padTint: '#c4c0b4', helipadTint: '#ffffff', fogDensity: 0,
    floodlights: false, ambient: 0.0,
  },
  overcast: {
    skyTop: '#3b4c5c', skyHorizon: '#aab5bb', skyBottom: '#707a7c', sunColor: '#e3ebef', sunDir: [-0.35, 0.72, 0.3],
    sunIntensity: 2.3, hemiSky: '#bfccd8', hemiGround: '#53584b', hemiIntensity: 1.35,
    fogColor: '#96a3aa', fogNear: 45, fogFar: 310, stars: 0, sunDisc: 0.4,
    mountainNear: '#687880', mountainFar: '#8f9da4', snow: '#c9d2d5',
    groundGrass: '#566046', groundDry: '#767253', groundRock: '#6b6c66',
    treeA: '#2f4a3b', treeB: '#49583f', trunk: '#44382c', tuft: '#687050',
    roadType: 'dirt', padTint: '#bcbab2', helipadTint: '#f4f4f0', fogDensity: 0.0,
    floodlights: false, ambient: 0.05,
  },
  dusk: {
    skyTop: '#0b152b', skyHorizon: '#d97a52', skyBottom: '#403a4b', sunColor: '#ffb27a', sunDir: [-0.62, 0.14, -0.36],
    sunIntensity: 2.2, hemiSky: '#7b8fb8', hemiGround: '#34322c', hemiIntensity: 1.2,
    fogColor: '#4d4d61', fogNear: 45, fogFar: 330, stars: 1, sunDisc: 1.35,
    mountainNear: '#3a3a52', mountainFar: '#634f61', snow: '#b58984',
    groundGrass: '#454b3d', groundDry: '#605945', groundRock: '#535058',
    treeA: '#22372f', treeB: '#384431', trunk: '#332a25', tuft: '#4c5342',
    roadType: 'asphalt', padTint: '#a9a9ad', helipadTint: '#d9d7d6', fogDensity: 0,
    floodlights: true, ambient: 0.05,
  },
};

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 topColor;
  uniform vec3 horizonColor;
  uniform vec3 bottomColor;
  uniform vec3 sunColor;
  uniform vec3 sunDir;
  uniform float starAmt;
  uniform float sunDisc;
  varying vec3 vDir;

  float hash13(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    float t = pow(clamp(h, 0.0, 1.0), 0.5);
    vec3 col = mix(horizonColor, topColor, t);
    col = mix(col, bottomColor, smoothstep(0.0, -0.28, h));
    float s = max(dot(d, normalize(sunDir)), 0.0);
    col += sunColor * (pow(s, 1400.0) * 5.0 * sunDisc + pow(s, 42.0) * 0.32 + pow(s, 5.0) * 0.14);
    col = mix(col, horizonColor * 1.08, exp(-abs(h) * 16.0) * 0.34);
    if (starAmt > 0.0 && h > 0.06) {
      vec3 q = floor(d * 260.0);
      float r = hash13(q);
      float star = step(0.9972, r) * smoothstep(0.06, 0.4, h) * starAmt;
      col += vec3(0.82, 0.88, 1.0) * star * (0.55 + 0.45 * sin(r * 900.0));
    }
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

const DEFAULT_PAD = { x: 0, z: 0, w: 62, d: 48 };

export class World {
  constructor(scene, def) {
    this.scene = scene;
    this.def = def || {};
    this.seed = this.def.seed || 1337;
    this.envKey = this.def.env || 'dawn';
    this.env = ENVS[this.envKey] || ENVS.dawn;
    this.time = 0;
    this.beacons = [];
    this.layout = {};
    this.root = new THREE.Group();
    this.root.name = 'world-root';
    scene.add(this.root);

    this.colliders = [];
    this.blockers = [];

    const seed = this.seed;
    const raw = (x, z) => {
      const n1 = fbm(x * 0.0072 + 11.3 + seed * 0.17, z * 0.0072 - 4.7 - seed * 0.09, seed, 4);
      const n2 = fbm(x * 0.024 - 6 + seed * 0.5, z * 0.024 + 3, seed + 101, 3);
      let h = (n1 - 0.5) * 21 + (n2 - 0.5) * 3.4 + 3.0;
      const d = Math.hypot(x, z);
      const rim = smoothstep(150, 300, d);
      h += rim * rim * 34;
      return h;
    };
    this.rawHeight = raw;
    this.y0 = raw(0, 0);
    const baseBlend = (x, z) => {
      const d = Math.hypot(x, z);
      return this.y0 + (raw(x, z) - this.y0) * smoothstep(47, 90, d);
    };
    this.stageY = baseBlend(2, 80);
    this.lzY = this.stageY;
    this.heightAt = (x, z) => {
      const base = baseBlend(x, z);
      const ds = Math.hypot(x - 2, z - 80);
      const ts = 1 - smoothstep(18, 38, ds);
      return lerp(base, this.stageY, ts);
    };
    const lz = this.heightAt(0, 66);
    this.stageY = lz;
    this.lzY = lz;

    this.rng = mulberry32(seed * 7919 + 13);
    this.tex = buildTextures();
    const env = this.env;
    scene.background = new THREE.Color(env.fogColor);
    scene.fog = new THREE.Fog(env.fogColor, env.fogNear, env.fogFar);

    this.units = {
      box: new THREE.BoxGeometry(1, 1, 1),
      cyl: new THREE.CylinderGeometry(1, 1, 1, 14),
      cylLow: new THREE.CylinderGeometry(1, 1, 1, 8),
      sphere: new THREE.SphereGeometry(1, 12, 9),
      plane: new THREE.PlaneGeometry(1, 1),
      cone: new THREE.ConeGeometry(1, 1, 8, 1, false),
    };

    const std = (o) => new THREE.MeshStandardMaterial(o);
    this.mat = {
      concrete: std({ map: this.tex.concrete, color: 0xd6d2c6, roughness: 0.95 }),
      concreteDark: std({ map: this.tex.concrete, color: 0x8d8e87, roughness: 0.96 }),
      concreteLight: std({ map: this.tex.concrete, color: 0xf2eee2, roughness: 0.92 }),
      hesco: std({ map: this.tex.hesco, color: 0xffffff, roughness: 0.96 }),
      sandbag: std({ color: 0x9d8c6b, roughness: 1.0 }),
      sandbagDark: std({ color: 0x806f54, roughness: 1.0 }),
      wood: std({ color: 0x6c5137, roughness: 0.9 }),
      woodDark: std({ color: 0x493726, roughness: 0.92 }),
      metalDark: std({ color: 0x2b3134, roughness: 0.55, metalness: 0.5 }),
      metalMid: std({ color: 0x5b6569, roughness: 0.52, metalness: 0.5 }),
      metalGreen: std({ color: 0x4b5545, roughness: 0.62, metalness: 0.35 }),
      metalWhite: std({ color: 0xc6c7c0, roughness: 0.6, metalness: 0.25 }),
      corrRust: std({ map: this.tex.corrRust, roughness: 0.72, metalness: 0.25 }),
      corrBlue: std({ map: this.tex.corrBlue, roughness: 0.72, metalness: 0.25 }),
      corrOlive: std({ map: this.tex.corrOlive, roughness: 0.72, metalness: 0.25 }),
      corrDark: std({ map: this.tex.corrDark, roughness: 0.72, metalness: 0.28 }),
      roofDark: std({ map: this.tex.corrDark, color: 0x8a9095, roughness: 0.72, metalness: 0.3 }),
      roofGreen: std({ map: this.tex.corrOlive, color: 0xa9b09a, roughness: 0.8, metalness: 0.2 }),
      tarp: std({ color: 0x4f5a43, roughness: 0.95 }),
      canvas: std({ color: 0x7a735d, roughness: 0.98 }),
      rubber: std({ color: 0x121314, roughness: 0.95 }),
      dark: std({ color: 0x141718, roughness: 0.8 }),
      glass: std({ color: 0x16303c, roughness: 0.12, metalness: 0.4, transparent: true, opacity: 0.55 }),
      lamp: new THREE.MeshStandardMaterial({ color: 0xffe3b8, emissive: 0xffc98e, emissiveIntensity: 2.6, roughness: 0.4 }),
      lampRed: new THREE.MeshStandardMaterial({ color: 0xff4a3a, emissive: 0xff2618, emissiveIntensity: 3.0, roughness: 0.4 }),
      lampScreen: new THREE.MeshBasicMaterial({ map: this.tex.screenNormal, toneMapped: false }),
      screenArmed: new THREE.MeshBasicMaterial({ map: this.tex.screenArmed, toneMapped: false }),
      laptopScreen: new THREE.MeshBasicMaterial({ map: this.tex.laptopScreen, toneMapped: false }),
      flag: std({ color: 0x24282b, roughness: 0.9, side: THREE.DoubleSide }),
      pad: std({ map: this.tex.pad, color: new THREE.Color(env.padTint), roughness: 0.96, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      road: std({ map: env.roadType === 'dirt' ? this.tex.dirt : this.tex.asphalt, color: env.roadType === 'dirt' ? 0xc8bda8 : 0xc9c7c1, roughness: 1.0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
      helipad: std({ map: this.tex.helipad, color: new THREE.Color(env.helipadTint), roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    };
    this.mat.screenNormal = this.mat.lampScreen;

    this._buildSky();
    this._buildLights();
    this._buildTerrain();
    this._buildMountains();
    this._buildRoad();
    this._buildNature();
    this._buildPad();
    this._buildHelipad();

    const site = this.def.world || 'duskwatch';
    if (site === 'relay') this._buildRelay();
    else if (site === 'foundry') this._buildFoundry();
    else this._buildDuskwatch();

    this.root.updateMatrixWorld(true);
  }

  // ============ SKY & LIGHTING ============
  _buildSky() {
    const env = this.env;
    const geo = new THREE.SphereGeometry(720, 40, 24);
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: {
        topColor: { value: new THREE.Color(env.skyTop) },
        horizonColor: { value: new THREE.Color(env.skyHorizon) },
        bottomColor: { value: new THREE.Color(env.skyBottom) },
        sunColor: { value: new THREE.Color(env.sunColor) },
        sunDir: { value: new THREE.Vector3(...env.sunDir).normalize() },
        starAmt: { value: env.stars },
        sunDisc: { value: env.sunDisc },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const sky = new THREE.Mesh(geo, this.skyMat);
    sky.frustumCulled = false;
    sky.renderOrder = -20;
    this.root.add(sky);

    // faint cloud banks near the horizon for depth
    const cloudMat = new THREE.MeshBasicMaterial({ color: env.skyHorizon, transparent: true, opacity: 0.1, depthWrite: false, fog: false });
    const cloudGeo = new THREE.SphereGeometry(1, 10, 6);
    const cr = mulberry32(this.seed + 88);
    for (let i = 0; i < 16; i++) {
      const a = cr() * Math.PI * 2;
      const rad = 360 + cr() * 160;
      const y = 70 + cr() * 75;
      const m = new THREE.Mesh(cloudGeo, cloudMat);
      m.position.set(Math.cos(a) * rad, y, Math.sin(a) * rad);
      m.scale.set(50 + cr() * 80, 7 + cr() * 10, 22 + cr() * 30);
      m.rotation.y = -a;
      this.root.add(m);
    }
  }

  _buildLights() {
    const env = this.env;
    const hemi = new THREE.HemisphereLight(env.hemiSky, env.hemiGround, env.hemiIntensity);
    this.root.add(hemi);
    if (env.ambient > 0) this.root.add(new THREE.AmbientLight(0xffffff, env.ambient));
    const dir = new THREE.Vector3(...env.sunDir).normalize();
    const sun = new THREE.DirectionalLight(env.sunColor, env.sunIntensity);
    const target = new THREE.Vector3(0, this.y0, 14);
    sun.position.copy(dir).multiplyScalar(150).add(target);
    sun.target.position.copy(target);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -88;
    sun.shadow.camera.right = 88;
    sun.shadow.camera.top = 88;
    sun.shadow.camera.bottom = -88;
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 340;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.045;
    this.root.add(sun);
    this.root.add(sun.target);
    this.sun = sun;
    this.sunTarget = target;
  }

  _buildTerrain() {
    const env = this.env;
    const size = 540;
    const seg = 150;
    const geo = new THREE.PlaneGeometry(size, size, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cA = new THREE.Color(env.groundGrass);
    const cB = new THREE.Color(env.groundDry);
    const cRock = new THREE.Color(env.groundRock);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = this.heightAt(x, z);
      pos.setY(i, y);
      const slope = Math.hypot(this.heightAt(x + 2.2, z) - y, this.heightAt(x, z + 2.2) - y) / 2.2;
      const n = fbm(x * 0.024 + 3.1, z * 0.024 - 8.2, this.seed + 17, 3);
      c.copy(cA).lerp(cB, clamp(n * 1.65 - 0.3, 0, 1));
      const rockF = clamp(slope * 1.55 + smoothstep(11, 30, y - this.y0) * 0.7, 0, 0.9);
      c.lerp(cRock, rockF);
      const shade = 0.83 + 0.27 * vnoise(x * 0.055, z * 0.055, this.seed + 3);
      c.multiplyScalar(shade);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1.0, metalness: 0.0, flatShading: true });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.root.add(mesh);
    this.terrainMesh = mesh;
  }

  _buildMountains() {
    const env = this.env;
    const rnd = mulberry32(this.seed + 505);
    const cNear = new THREE.Color(env.mountainNear);
    const cFar = new THREE.Color(env.mountainFar);
    const cSnow = new THREE.Color(env.snow);
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: false });

    const peakGeo = (px, pz, rScale, hScale, bendX, bendZ, phase, baseR, depth, baseH, low, high, snowAmt) => {
      const g = new THREE.ConeGeometry(1, 1, 9, 4, false);
      g.translate(0, 0.5, 0);
      const pos = g.attributes.position;
      const col = new Float32Array(pos.count * 3);
      const c = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        let x = pos.getX(i);
        let y = pos.getY(i);
        let z = pos.getZ(i);
        const ang = Math.atan2(z, x);
        const wob = 1 + 0.2 * Math.sin(ang * 2 + phase) + 0.12 * Math.sin(ang * 3 + phase * 2.1) + 0.06 * Math.sin(ang * 5 - phase);
        x *= wob;
        z *= wob;
        const bend = Math.pow(y, 1.7);
        x += bendX * bend;
        z += bendZ * bend;
        y -= 0.085 * Math.sin(ang * 2 + phase * 1.7 + 0.6) * y * (1 - y) * 4;
        y = clamp(y, 0, 1);
        pos.setXYZ(i, (x * rScale + px) * baseR, y * hScale * baseH, (z * rScale + pz) * baseR * depth);
        c.copy(low).lerp(high, smoothstep(0.08, 0.7, y));
        if (snowAmt > 0) {
          const snowLine = 0.69 + 0.075 * Math.sin(ang * 3 + phase * 0.9) + 0.04 * Math.sin(ang * 5 + y * 6 + phase);
          const sT = smoothstep(snowLine - 0.06, snowLine + 0.06, y) * snowAmt;
          if (sT > 0) c.lerp(cSnow, sT);
        }
        c.multiplyScalar(0.92 + 0.1 * Math.sin(ang * 2.3 + phase + y * 2.4));
        col[i * 3] = c.r;
        col[i * 3 + 1] = c.g;
        col[i * 3 + 2] = c.b;
      }
      pos.needsUpdate = true;
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return g;
    };

    const layers = [
      { n: 17, rMin: 400, rMax: 482, bMin: 110, bMax: 170, hMin: 82, hMax: 132, snow: 0.72, far: true },
      { n: 14, rMin: 300, rMax: 350, bMin: 55, bMax: 95, hMin: 28, hMax: 52, snow: 0, far: false },
    ];
    for (const L of layers) {
      for (let i = 0; i < L.n; i++) {
        const a = (i / L.n) * Math.PI * 2 + (rnd() - 0.5) * 0.34;
        const rad = L.rMin + rnd() * (L.rMax - L.rMin);
        const baseR = L.bMin + rnd() * (L.bMax - L.bMin);
        const h = L.hMin + rnd() * (L.hMax - L.hMin);
        const depth = 0.72 + rnd() * 0.35;
        const phase = rnd() * Math.PI * 2;
        const low = L.far ? cNear.clone().lerp(cFar, 0.8) : cNear.clone().multiplyScalar(0.9);
        const high = L.far ? cFar.clone() : cNear.clone().multiplyScalar(1.07);
        const main = peakGeo(0, 0, 1, 1, (rnd() - 0.5) * 0.45, (rnd() - 0.5) * 0.3, phase, baseR, depth, h, low, high, L.snow);
        const side = rnd() < 0.5 ? -1 : 1;
        const sh = peakGeo(side * (0.5 + rnd() * 0.22), (rnd() - 0.5) * 0.25, 0.62 + rnd() * 0.16, 0.58 + rnd() * 0.22, (rnd() - 0.5) * 0.3, (rnd() - 0.5) * 0.2, phase + 1.9, baseR, depth, h, low, high, L.snow);
        const geo = mergeGeometries([main, sh]);
        main.dispose();
        sh.dispose();
        const m = new THREE.Mesh(geo, mat);
        m.position.set(Math.cos(a) * rad, this.y0 - 24, Math.sin(a) * rad);
        this.root.add(m);
      }
    }
  }

  _buildRoad() {
    const pts = [
      new THREE.Vector3(0, 0, 248), new THREE.Vector3(-9, 0, 208), new THREE.Vector3(8, 0, 164),
      new THREE.Vector3(4, 0, 126), new THREE.Vector3(2, 0, 92), new THREE.Vector3(1, 0, 68),
      new THREE.Vector3(0, 0, 46), new THREE.Vector3(0, 0, 24.5),
    ];
    const curve = new THREE.CatmullRomCurve3(pts);
    const samples = curve.getPoints(96);
    this.roadSamples = samples;
    const positions = [];
    const uvs = [];
    const indices = [];
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i];
      const prev = samples[Math.max(0, i - 1)];
      const next = samples[Math.min(samples.length - 1, i + 1)];
      const tx = next.x - prev.x;
      const tz = next.z - prev.z;
      const len = Math.hypot(tx, tz) || 1;
      const nx = -tz / len;
      const nz = tx / len;
      const half = 4.1 + Math.sin(i * 0.37) * 0.35 + vnoise(p.x * 0.1, p.z * 0.1, this.seed) * 0.55;
      const lx = p.x + nx * half;
      const lz = p.z + nz * half;
      const rx = p.x - nx * half;
      const rz = p.z - nz * half;
      positions.push(lx, this.heightAt(lx, lz) + 0.045, lz, rx, this.heightAt(rx, rz) + 0.045, rz);
      uvs.push(i * 0.35, 0, i * 0.35, 1);
      if (i < samples.length - 1) {
        const a = i * 2;
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, this.mat.road);
    mesh.receiveShadow = true;
    this.root.add(mesh);
  }

  _buildNature() {
    const env = this.env;
    const rnd = mulberry32(this.seed + 404);
    const clearings = (this.def.clearings || []).map((c) => ({ x: c[0], z: c[1], r: c[2] }));
    const nearRoad = (x, z, r) => {
      for (let i = 0; i < this.roadSamples.length; i += 2) {
        const p = this.roadSamples[i];
        const dx = p.x - x;
        const dz = p.z - z;
        if (dx * dx + dz * dz < r * r) return true;
      }
      return false;
    };
    const blockedSpot = (x, z, radius) => {
      if (Math.hypot(x, z) < 45 + radius) return true;
      if (Math.hypot(x - 2, z - 80) < 18 + radius) return true;
      if (Math.hypot(x, z - 66) < 13 + radius) return true;
      if (nearRoad(x, z, 6.2 + radius)) return true;
      for (const c of clearings) if (Math.hypot(x - c.x, z - c.z) < c.r + radius) return true;
      return false;
    };

    // ---- trees ----
    const trees = [];
    for (let tries = 0; tries < 1500 && trees.length < 330; tries++) {
      const x = (rnd() * 2 - 1) * 238;
      const z = (rnd() * 2 - 1) * 238;
      if (blockedSpot(x, z, 1.5)) continue;
      const density = fbm(x * 0.018 + 7, z * 0.018 - 3, this.seed + 21, 3);
      if (density < 0.4 && rnd() > 0.28) continue;
      trees.push({ x, z, s: 0.78 + rnd() * 0.72, rot: rnd() * Math.PI * 2, shade: rnd() });
    }
    const trunkGeo = new THREE.CylinderGeometry(0.17, 0.32, 3.0, 6);
    trunkGeo.translate(0, 1.5, 0);
    const foliageGeo = mergeGeometries([
      new THREE.ConeGeometry(1.95, 3.3, 8).translate(0, 3.55, 0),
      new THREE.ConeGeometry(1.55, 2.8, 8).translate(0, 5.0, 0),
      new THREE.ConeGeometry(1.05, 2.25, 8).translate(0, 6.35, 0),
    ]);
    const trunkMat = new THREE.MeshStandardMaterial({ color: env.trunk, roughness: 1, flatShading: true });
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, flatShading: true });
    const trunkIM = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
    const foliageIM = new THREE.InstancedMesh(foliageGeo, foliageMat, trees.length);
    trunkIM.castShadow = true;
    foliageIM.castShadow = true;
    trunkIM.receiveShadow = true;
    foliageIM.receiveShadow = true;
    const dummy = new THREE.Object3D();
    const cA = new THREE.Color(env.treeA);
    const cB = new THREE.Color(env.treeB);
    const col = new THREE.Color();
    for (let i = 0; i < trees.length; i++) {
      const t = trees[i];
      const y = this.heightAt(t.x, t.z) - 0.12;
      dummy.position.set(t.x, y, t.z);
      dummy.rotation.set(0, t.rot, 0);
      dummy.scale.set(t.s, t.s, t.s);
      dummy.updateMatrix();
      trunkIM.setMatrixAt(i, dummy.matrix);
      foliageIM.setMatrixAt(i, dummy.matrix);
      col.copy(cA).lerp(cB, t.shade);
      foliageIM.setColorAt(i, col);
      const s = t.s;
      const trunkTop = y + 3.2 * s;
      this.colliders.push({ type: 'cyl', x: t.x, z: t.z, r: 0.36 * s, minY: y - 2, maxY: trunkTop });
      this.blockers.push({ type: 'cyl', x: t.x, z: t.z, r: 0.36 * s, minY: y - 2, maxY: trunkTop });
    }
    trunkIM.instanceMatrix.needsUpdate = true;
    foliageIM.instanceMatrix.needsUpdate = true;
    if (foliageIM.instanceColor) foliageIM.instanceColor.needsUpdate = true;
    this.root.add(trunkIM, foliageIM);
    this.treeCount = trees.length;

    // ---- rocks ----
    const rocks = [];
    for (let tries = 0; tries < 500 && rocks.length < 75; tries++) {
      const x = (rnd() * 2 - 1) * 220;
      const z = (rnd() * 2 - 1) * 220;
      if (blockedSpot(x, z, 1)) continue;
      const sx = 0.45 + rnd() * 1.35;
      const sy = 0.35 + rnd() * 0.85;
      const sz = 0.45 + rnd() * 1.35;
      rocks.push({ x, z, sx, sy, sz, rotX: rnd() * 0.5, rotY: rnd() * Math.PI * 2, rotZ: rnd() * 0.4, shade: rnd() });
    }
    const rockGeo = new THREE.IcosahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.98, flatShading: true });
    const rockIM = new THREE.InstancedMesh(rockGeo, rockMat, rocks.length);
    rockIM.castShadow = true;
    rockIM.receiveShadow = true;
    const rA = new THREE.Color(env.groundRock);
    const rB = new THREE.Color(env.groundDry).multiplyScalar(0.82);
    for (let i = 0; i < rocks.length; i++) {
      const r = rocks[i];
      const y = this.heightAt(r.x, r.z) + r.sy * 0.32;
      dummy.position.set(r.x, y, r.z);
      dummy.rotation.set(r.rotX, r.rotY, r.rotZ);
      dummy.scale.set(r.sx, r.sy, r.sz);
      dummy.updateMatrix();
      rockIM.setMatrixAt(i, dummy.matrix);
      col.copy(rA).lerp(rB, r.shade).multiplyScalar(0.8 + r.shade * 0.3);
      rockIM.setColorAt(i, col);
      const rr = Math.max(r.sx, r.sz) * 0.72;
      if (rr > 0.72) {
        const base = this.heightAt(r.x, r.z);
        const c = { type: 'cyl', x: r.x, z: r.z, r: rr, minY: base - 1, maxY: base + r.sy * 1.25 };
        this.colliders.push(c);
        this.blockers.push(c);
      }
    }
    rockIM.instanceMatrix.needsUpdate = true;
    if (rockIM.instanceColor) rockIM.instanceColor.needsUpdate = true;
    this.root.add(rockIM);

    // ---- low scrub / grass tufts ----
    const tufts = [];
    for (let tries = 0; tries < 1100 && tufts.length < 420; tries++) {
      const x = (rnd() * 2 - 1) * 150;
      const z = (rnd() * 2 - 1) * 150;
      if (Math.hypot(x, z) < 34) continue;
      if (Math.hypot(x - 2, z - 80) < 15) continue;
      if (Math.hypot(x, z - 66) < 11) continue;
      if (nearRoad(x, z, 4.6)) continue;
      tufts.push({ x, z, s: 0.6 + rnd() * 1.3, rot: rnd() * 6, shade: rnd() });
    }
    const tuftGeo = new THREE.ConeGeometry(0.34, 0.75, 4, 1);
    tuftGeo.translate(0, 0.3, 0);
    const tuftMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true });
    const tuftIM = new THREE.InstancedMesh(tuftGeo, tuftMat, tufts.length);
    tuftIM.receiveShadow = true;
    const tA = new THREE.Color(env.tuft).multiplyScalar(0.78);
    const tB = new THREE.Color(env.groundDry).multiplyScalar(0.72);
    for (let i = 0; i < tufts.length; i++) {
      const t = tufts[i];
      dummy.position.set(t.x, this.heightAt(t.x, t.z) - 0.03, t.z);
      dummy.rotation.set(0, t.rot, 0);
      dummy.scale.set(t.s, t.s * (0.8 + t.shade * 0.6), t.s);
      dummy.updateMatrix();
      tuftIM.setMatrixAt(i, dummy.matrix);
      col.copy(tA).lerp(tB, t.shade);
      tuftIM.setColorAt(i, col);
    }
    tuftIM.instanceMatrix.needsUpdate = true;
    if (tuftIM.instanceColor) tuftIM.instanceColor.needsUpdate = true;
    this.root.add(tuftIM);
  }

  _buildPad() {
    const p = Object.assign({}, DEFAULT_PAD, this.def.pad || {});
    const mesh = new THREE.Mesh(this.units.plane, this.mat.pad);
    mesh.rotation.x = -Math.PI / 2;
    mesh.scale.set(p.w, p.d, 1);
    mesh.position.set(p.x, this.y0 + 0.06, p.z);
    mesh.receiveShadow = true;
    this.root.add(mesh);
    // low concrete curb around the pad
    const curbs = [
      [p.w + 0.5, 0.18, 0.45, p.x, this.y0 + 0.05, p.z - p.d / 2],
      [p.w + 0.5, 0.18, 0.45, p.x, this.y0 + 0.05, p.z + p.d / 2],
      [0.45, 0.18, p.d + 0.5, p.x - p.w / 2, this.y0 + 0.05, p.z],
      [0.45, 0.18, p.d + 0.5, p.x + p.w / 2, this.y0 + 0.05, p.z],
    ];
    for (const c of curbs) {
      const m = new THREE.Mesh(this.units.box, this.mat.concreteDark);
      m.scale.set(c[0], c[1], c[2]);
      m.position.set(c[3], c[4], c[5]);
      m.receiveShadow = true;
      m.castShadow = true;
      this.root.add(m);
    }
  }

  _buildHelipad() {
    const y = this.heightAt(0, 66) + 0.085;
    const pad = new THREE.Mesh(new THREE.CircleGeometry(8.4, 48), this.mat.helipad);
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(0, y, 66);
    pad.receiveShadow = true;
    this.root.add(pad);
    this.helipadLights = [];
    const cA = new THREE.MeshBasicMaterial({ color: 0xffd27a, toneMapped: false });
    const cB = new THREE.MeshBasicMaterial({ color: 0x9ff0b5, toneMapped: false });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const m = new THREE.Mesh(this.units.box, i % 2 ? cA : cB);
      m.scale.set(0.2, 0.1, 0.2);
      m.position.set(Math.cos(a) * 8.0, y + 0.05, 66 + Math.sin(a) * 8.0);
      this.root.add(m);
      this.helipadLights.push(m);
    }
    // windsock
    const sockX = 9.6;
    const sockZ = 65;
    const base = this.heightAt(sockX, sockZ);
    this.visCyl(0.06, 4.6, sockX, base + 2.3, sockZ, this.mat.metalMid, { collide: false, blocks: false });
    const sock = new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.5, 8, 1, true), new THREE.MeshStandardMaterial({ color: 0xf08a3c, roughness: 0.85, side: THREE.DoubleSide }));
    sock.rotation.z = Math.PI / 2 + 0.18;
    sock.rotation.y = 0.4;
    sock.position.set(sockX + 0.8, base + 4.45, sockZ);
    sock.castShadow = true;
    this.root.add(sock);
  }

  // ============ COLLISION & RAYS ============
  addCollider(w, h, d, x, y, z, ry = 0) {
    let ex = w / 2;
    let ez = d / 2;
    if (ry) {
      const c = Math.abs(Math.cos(ry));
      const s = Math.abs(Math.sin(ry));
      ex = c * (w / 2) + s * (d / 2);
      ez = s * (w / 2) + c * (d / 2);
    }
    const box = { type: 'box', minX: x - ex, maxX: x + ex, minZ: z - ez, maxZ: z + ez, minY: y - h / 2, maxY: y + h / 2 };
    this.colliders.push(box);
    this.blockers.push(box);
    return box;
  }

  addBlocker(w, h, d, x, y, z, ry = 0) {
    let ex = w / 2;
    let ez = d / 2;
    if (ry) {
      const c = Math.abs(Math.cos(ry));
      const s = Math.abs(Math.sin(ry));
      ex = c * (w / 2) + s * (d / 2);
      ez = s * (w / 2) + c * (d / 2);
    }
    const box = { type: 'box', minX: x - ex, maxX: x + ex, minZ: z - ez, maxZ: z + ez, minY: y - h / 2, maxY: y + h / 2 };
    this.blockers.push(box);
    return box;
  }

  resolveCircle(x, z, r) {
    let px = x;
    let pz = z;
    for (let pass = 0; pass < 2; pass++) {
      for (const c of this.colliders) {
        if (c.type === 'box') {
          const cx = clamp(px, c.minX, c.maxX);
          const cz = clamp(pz, c.minZ, c.maxZ);
          let dx = px - cx;
          let dz = pz - cz;
          const d2 = dx * dx + dz * dz;
          if (d2 < r * r - 1e-6) {
            if (d2 > 1e-8) {
              const d = Math.sqrt(d2);
              const push = r - d + 0.001;
              px += (dx / d) * push;
              pz += (dz / d) * push;
            } else {
              // Center is inside the box: exit through the nearest face.
              const l = px - c.minX;
              const rt = c.maxX - px;
              const t = pz - c.minZ;
              const b = c.maxZ - pz;
              const m = Math.min(l, rt, t, b);
              if (m === l) px = c.minX - r;
              else if (m === rt) px = c.maxX + r;
              else if (m === t) pz = c.minZ - r;
              else pz = c.maxZ + r;
            }
          }
        } else {
          const dx = px - c.x;
          const dz = pz - c.z;
          const min = r + c.r;
          const d2 = dx * dx + dz * dz;
          if (d2 < min * min - 1e-6) {
            const d = Math.sqrt(d2) || 0.0001;
            const push = min - d + 0.001;
            px += (dx / d) * push;
            pz += (dz / d) * push;
          }
        }
      }
    }
    return { x: px, z: pz };
  }

  // Swept test from origin along full displacement vector `step`.
  segmentWorld(origin, step) {
    let best = Infinity;
    let kind = '';
    const ox = origin.x;
    const oy = origin.y;
    const oz = origin.z;
    const dx = step.x;
    const dy = step.y;
    const dz = step.z;
    const reach = Math.hypot(dx, dz) + 2.5;
    const reach2 = reach * reach;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return null;

    for (const b of this.blockers) {
      if (b.type === 'box') {
        const nx = clamp(ox, b.minX, b.maxX);
        const nz = clamp(oz, b.minZ, b.maxZ);
        const qx = ox - nx;
        const qz = oz - nz;
        if (qx * qx + qz * qz > reach2) continue;
        const t = segBox(origin, step, b);
        if (t < best) {
          best = t;
          kind = 'surface';
        }
      } else {
        const qx = ox - b.x;
        const qz = oz - b.z;
        const rr = reach + b.r;
        if (qx * qx + qz * qz > rr * rr) continue;
        const t = segCylY(origin, step, b.x, b.z, b.r, b.minY, b.maxY);
        if (t < best) {
          best = t;
          kind = 'wood';
        }
      }
    }

    // terrain sampling
    const n = Math.max(2, Math.min(32, Math.ceil(len / 1.0)));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      if (t >= best) break;
      const px = ox + dx * t;
      const py = oy + dy * t;
      const pz = oz + dz * t;
      if (py <= this.heightAt(px, pz)) {
        best = t;
        kind = 'ground';
        break;
      }
    }
    if (best <= 1) {
      return { t: best, kind, point: new THREE.Vector3(ox + dx * best, oy + dy * best, oz + dz * best) };
    }
    return null;
  }

  hasLOS(from, to) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const step = new THREE.Vector3(dx, dy, dz);
    const hit = this.segmentWorld(from, step);
    return !hit || hit.t > 0.975;
  }

  // ============ SIMPLE VISUAL HELPERS ============
  visBox(w, h, d, x, y, z, mat, opt = {}) {
    const m = new THREE.Mesh(this.units.box, mat);
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    if (opt.ry) m.rotation.y = opt.ry;
    if (opt.rx) m.rotation.x = opt.rx;
    if (opt.rz) m.rotation.z = opt.rz;
    m.castShadow = opt.cast !== false;
    m.receiveShadow = opt.recv !== false;
    this.root.add(m);
    return m;
  }

  visCyl(r, h, x, y, z, mat, opt = {}) {
    const m = new THREE.Mesh(this.units.cyl, mat);
    m.scale.set(r, h, r);
    m.position.set(x, y, z);
    if (opt.rx) m.rotation.x = opt.rx;
    if (opt.rz) m.rotation.z = opt.rz;
    if (opt.ry) m.rotation.y = opt.ry;
    m.castShadow = opt.cast !== false;
    m.receiveShadow = opt.recv !== false;
    this.root.add(m);
    return m;
  }

  // ============ BEACONS / FX ============
  makeBeacon(x, z, color = 0x6fe08f, height = 34) {
    const y = this.heightAt(x, z);
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const flareMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, toneMapped: false });
    const flare = new THREE.Mesh(this.units.box, flareMat);
    flare.scale.set(0.16, 0.7, 0.16);
    flare.position.y = 0.35;
    group.add(flare);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.smoke, color, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    glow.scale.set(3.2, 3.2, 1);
    glow.position.y = 0.6;
    group.add(glow);
    const puffs = [];
    for (let i = 0; i < 9; i++) {
      const mat = new THREE.SpriteMaterial({ map: this.tex.smoke, color: 0xd8d5ca, transparent: true, opacity: 0.25, depthWrite: false });
      const sp = new THREE.Sprite(mat);
      group.add(sp);
      puffs.push({ sprite: sp, mat, off: i / 9, sway: 0.5 + Math.random() });
    }
    this.root.add(group);
    this.beacons.push({ group, puffs, flare, glow, height, color });
    return group;
  }

  clearBeacons() {
    for (const b of this.beacons) {
      this.root.remove(b.group);
      b.puffs.forEach((p) => p.mat.dispose());
    }
    this.beacons = [];
  }

  detonateRelay() {
    if (this.relay && !this.relay.falling) this.relay.falling = true;
  }

  update(dt) {
    this.time += dt;
    const t = this.time;
    // beacons
    for (const b of this.beacons) {
      for (const p of b.puffs) {
        const ph = (t * 0.085 + p.off) % 1;
        const y = 0.5 + ph * b.height;
        p.sprite.position.set(Math.sin(ph * 7 + t * 0.7 + p.off * 9) * (0.3 + ph * 2.2) * p.sway, y, Math.cos(ph * 5 + t * 0.55 + p.off * 7) * (0.3 + ph * 1.6) * p.sway);
        const sc = 0.9 + ph * 5.6;
        p.sprite.scale.set(sc, sc, 1);
        p.mat.opacity = 0.34 * (1 - ph) * Math.min(1, ph * 9);
      }
      if (b.glow) b.glow.material.opacity = 0.65 + Math.sin(t * 6.2) * 0.18;
    }
    // falling relay tower
    if (this.relay && this.relay.falling && this.relay.fallT < 1) {
      this.relay.fallT = Math.min(1, this.relay.fallT + dt / 2.7);
      const e = this.relay.fallT * this.relay.fallT;
      this.relay.group.rotation.z = e * 1.04;
      this.relay.group.rotation.x = e * 0.2;
    }
    if (this.helipadLights && this.helipadLights.length) {
      const pulse = 0.65 + 0.35 * Math.sin(t * 2.4);
      for (let i = 0; i < this.helipadLights.length; i++) {
        this.helipadLights[i].scale.y = 0.1 + pulse * 0.08 * (i % 2 ? 1 : 0.6);
      }
    }
  }

  dispose() {
    const geos = new Set();
    const mats = new Set();
    const texs = new Set();
    this.root.traverse((o) => {
      if (o.geometry) geos.add(o.geometry);
      if (o.material) {
        const arr = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of arr) {
          mats.add(m);
          if (m.map) texs.add(m.map);
          if (m.emissiveMap) texs.add(m.emissiveMap);
        }
      }
    });
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    texs.forEach((tx) => tx.dispose());
    this.clearBeacons();
    this.scene.remove(this.root);
    this.scene.fog = null;
    this.scene.background = null;
  }
}

Object.assign(World.prototype, STRUCTURE_METHODS, SITE_METHODS);
