import * as THREE from 'three';

const _v = new THREE.Vector3();

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.geo = new THREE.IcosahedronGeometry(0.5, 0);
    this.sphereGeo = new THREE.SphereGeometry(1, 12, 8);
    this.ringGeo = new THREE.RingGeometry(0.82, 1.0, 40);
    this.parts = [];
    this.flashes = [];
    this.rings = [];
    this.lights = [];
    this.pool = [];
  }

  _particle(color, blending = false) {
    let p = this.pool.pop();
    if (!p) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, depthWrite: false, blending: blending ? THREE.AdditiveBlending : THREE.NormalBlending });
      const mesh = new THREE.Mesh(this.geo, mat);
      mesh.frustumCulled = true;
      p = { mesh, mat, active: false };
    } else {
      p.mat.color.setHex(color);
      p.mat.blending = blending ? THREE.AdditiveBlending : THREE.NormalBlending;
      p.mat.opacity = 1;
    }
    p.active = true;
    p.mesh.visible = true;
    this.scene.add(p.mesh);
    this.parts.push(p);
    return p;
  }

  emit(pos, vel, opts = {}) {
    if (this.parts.length > 190) return;
    const {
      color = 0xcbbd9e, size = 0.08, endScale = 1.6, life = 0.5, gravity = 9, drag = 0.8,
      opacity = 0.85, additive = false, grow = true, floor = true,
    } = opts;
    const p = this._particle(color, additive);
    p.pos = p.pos || new THREE.Vector3();
    p.vel = p.vel || new THREE.Vector3();
    p.pos.copy(pos);
    p.vel.copy(vel);
    p.size = size;
    p.endScale = endScale;
    p.life = life;
    p.maxLife = life;
    p.gravity = gravity;
    p.drag = drag;
    p.opacity = opacity;
    p.grow = grow;
    p.floor = floor;
    p.mesh.position.copy(pos);
    p.mesh.scale.setScalar(size);
    p.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    p.spin = p.spin || new THREE.Vector3();
    p.spin.set((Math.random() - 0.5) * 5, (Math.random() - 0.5) * 5, (Math.random() - 0.5) * 5);
  }

  impact(point, kind = 'surface') {
    if (!point) return;
    if (kind === 'wood') {
      for (let i = 0; i < 6; i++) {
        _v.set((Math.random() - 0.5) * 3.5, Math.random() * 2.2, (Math.random() - 0.5) * 3.5);
        this.emit(point, _v, { color: i % 2 ? 0x8b6a45 : 0x5c4630, size: 0.045 + Math.random() * 0.05, endScale: 0.6, life: 0.38 + Math.random() * 0.25, gravity: 10, drag: 0.7 });
      }
      return;
    }
    const dust = kind === 'ground' ? 0xbfae8e : 0xc9c5b8;
    const n = kind === 'ground' ? 5 : 7;
    for (let i = 0; i < n; i++) {
      _v.set((Math.random() - 0.5) * 2.6, 0.4 + Math.random() * 1.8, (Math.random() - 0.5) * 2.6);
      this.emit(point, _v, { color: dust, size: 0.06 + Math.random() * 0.09, endScale: 2.1, life: 0.35 + Math.random() * 0.35, gravity: 1.2, drag: 2.2, opacity: 0.55, grow: true });
    }
    if (kind === 'surface') {
      for (let i = 0; i < 3; i++) {
        _v.set((Math.random() - 0.5) * 5, Math.random() * 2.5, (Math.random() - 0.5) * 5);
        this.emit(point, _v, { color: 0xffd07a, size: 0.03, endScale: 0.4, life: 0.16 + Math.random() * 0.12, gravity: 8, drag: 0.6, additive: true, opacity: 0.9 });
      }
    }
  }

  blood(point) {
    if (!point) return;
    for (let i = 0; i < 4; i++) {
      _v.set((Math.random() - 0.5) * 1.8, 0.3 + Math.random() * 1.4, (Math.random() - 0.5) * 1.8);
      this.emit(point, _v, { color: i % 2 ? 0x7e221b : 0x5a1813, size: 0.04 + Math.random() * 0.05, endScale: 1.5, life: 0.3 + Math.random() * 0.2, gravity: 7, drag: 1.6, opacity: 0.75, grow: true });
    }
  }

  explosion(pos, scale = 1) {
    // flash sphere
    const flashMat = new THREE.MeshBasicMaterial({ color: 0xffd48a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const flash = new THREE.Mesh(this.sphereGeo, flashMat);
    flash.position.copy(pos);
    flash.scale.setScalar(0.8 * scale);
    this.scene.add(flash);
    this.flashes.push({ mesh: flash, mat: flashMat, life: 0.3, maxLife: 0.3, s0: 0.9 * scale, s1: 6.0 * scale });

    // ground ring
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffc47a, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, pos.y - 0.3 * scale, pos.z);
    ring.scale.setScalar(1.5 * scale);
    this.scene.add(ring);
    this.rings.push({ mesh: ring, mat: ringMat, life: 0.65, maxLife: 0.65, s0: 1.4 * scale, s1: 16 * scale });

    // light
    const light = new THREE.PointLight(0xffa050, 220 * scale, 55 * scale, 1.7);
    light.position.copy(pos);
    this.scene.add(light);
    this.lights.push({ light, life: 0.55, maxLife: 0.55, intensity: 260 * scale });

    // sparks
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const up = 2 + Math.random() * 16;
      const sp = 5 + Math.random() * 15;
      _v.set(Math.cos(a) * sp * scale, up * scale, Math.sin(a) * sp * scale);
      this.emit(pos, _v, { color: i % 3 === 0 ? 0xfff0c0 : 0xff9b3f, size: (0.06 + Math.random() * 0.1) * scale, endScale: 0.35, life: 0.5 + Math.random() * 0.7, gravity: 9, drag: 0.7, additive: true, opacity: 0.95, floor: false });
    }
    // smoke columns
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 4.5 * scale;
      const px = pos.x + Math.cos(a) * r;
      const py = pos.y + (Math.random() - 0.5) * 4 * scale;
      const pz = pos.z + Math.sin(a) * r;
      _v.set(Math.cos(a) * (1 + Math.random() * 4) * scale, (1.5 + Math.random() * 5) * scale, Math.sin(a) * (1 + Math.random() * 4) * scale);
      const col = i % 3 === 0 ? 0x2c2a28 : i % 3 === 1 ? 0x4a443d : 0x73695c;
      this.emit(_v.set(px, py, pz), _v.clone().set(Math.cos(a) * (1 + Math.random() * 3) * scale, (2 + Math.random() * 5) * scale, Math.sin(a) * (1 + Math.random() * 3) * scale), { color: col, size: (0.9 + Math.random() * 1.0) * scale, endScale: 4.2, life: 1.5 + Math.random() * 1.8, gravity: -0.9, drag: 1.5, opacity: 0.5, grow: true, floor: false });
    }
    // debris chunks
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      _v.set(Math.cos(a) * (3 + Math.random() * 10) * scale, (5 + Math.random() * 11) * scale, Math.sin(a) * (3 + Math.random() * 10) * scale);
      this.emit(pos, _v, { color: i % 2 ? 0x3b3d3f : 0x6a5a48, size: (0.09 + Math.random() * 0.16) * scale, endScale: 0.8, life: 1.1 + Math.random() * 1.0, gravity: 12, drag: 0.3, opacity: 1, grow: false });
    }
  }

  update(dt) {
    // particles
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.mesh.visible = false;
        this.scene.remove(p.mesh);
        this.parts.splice(i, 1);
        this.pool.push(p);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      const dr = Math.exp(-p.drag * dt);
      p.vel.x *= dr;
      p.vel.y *= dr;
      p.vel.z *= dr;
      p.pos.addScaledVector(p.vel, dt);
      if (p.floor) {
        const floorY = this.floorYAt ? this.floorYAt(p.pos.x, p.pos.z) : -9999;
        if (p.pos.y < floorY + 0.03) {
          p.pos.y = floorY + 0.03;
          p.vel.y *= -0.25;
          p.vel.x *= 0.55;
          p.vel.z *= 0.55;
        }
      }
      p.mesh.position.copy(p.pos);
      p.mesh.rotation.x += p.spin.x * dt;
      p.mesh.rotation.y += p.spin.y * dt;
      p.mesh.rotation.z += p.spin.z * dt;
      const t = 1 - p.life / p.maxLife;
      const s = p.grow ? p.size * (1 + (p.endScale - 1) * Math.sqrt(t)) : p.size;
      p.mesh.scale.setScalar(s);
      p.mat.opacity = p.opacity * Math.min(1, (p.life / p.maxLife) * 1.8);
    }
    // flashes
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.life -= dt;
      const t = 1 - Math.max(0, f.life) / f.maxLife;
      f.mesh.scale.setScalar(f.s0 + (f.s1 - f.s0) * Math.sqrt(t));
      f.mat.opacity = 0.95 * (1 - t) * (1 - t);
      if (f.life <= 0) {
        this.scene.remove(f.mesh);
        f.mat.dispose();
        this.flashes.splice(i, 1);
      }
    }
    // rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      const t = 1 - Math.max(0, r.life) / r.maxLife;
      r.mesh.scale.setScalar(r.s0 + (r.s1 - r.s0) * Math.sqrt(t));
      r.mat.opacity = 0.8 * (1 - t);
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        r.mat.dispose();
        this.rings.splice(i, 1);
      }
    }
    // explosion lights
    for (let i = this.lights.length - 1; i >= 0; i--) {
      const l = this.lights[i];
      l.life -= dt;
      l.light.intensity = l.intensity * Math.max(0, l.life / l.maxLife);
      if (l.life <= 0) {
        this.scene.remove(l.light);
        l.light.dispose();
        this.lights.splice(i, 1);
      }
    }
  }

  dispose() {
    for (const p of this.parts) this.scene.remove(p.mesh);
    for (const p of this.pool) p.mat.dispose();
    for (const f of this.flashes) {
      this.scene.remove(f.mesh);
      f.mat.dispose();
    }
    for (const r of this.rings) {
      this.scene.remove(r.mesh);
      r.mat.dispose();
    }
    for (const l of this.lights) {
      this.scene.remove(l.light);
      l.light.dispose();
    }
  }
}
