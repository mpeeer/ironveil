import * as THREE from 'three';

// Methods are mixed into World.prototype by world.js. They rely on `this`.
export const STRUCTURE_METHODS = {
  addPointLight(x, y, z, color = 0xffc58a, intensity = 24, distance = 26) {
    const l = new THREE.PointLight(color, intensity, distance, 1.8);
    l.position.set(x, y, z);
    this.root.add(l);
    return l;
  },

  solidBox(w, h, d, x, y, z, mat, opt = {}) {
    const m = this.visBox(w, h, d, x, y, z, mat, opt);
    if (opt.collide !== false) this.addCollider(w, h, d, x, y, z, opt.ry || 0);
    else if (opt.blocks) this.addBlocker(w, h, d, x, y, z, opt.ry || 0);
    return m;
  },

  solidCyl(r, h, x, y, z, mat, opt = {}) {
    const m = this.visCyl(r, h, x, y, z, mat, opt);
    if (opt.collide !== false) {
      const c = { type: 'cyl', x, z, r, minY: y - h / 2, maxY: y + h / 2 };
      this.colliders.push(c);
      this.blockers.push(c);
    }
    return m;
  },

  // Wall running along X at world Z. Openings: {cx, w, bottom, top}
  wallX(xMin, xMax, z, thick, h, mat, openings = [], baseY = this.y0) {
    const sorted = [...openings].sort((a, b) => a.cx - b.cx);
    const put = (a, b, btm, top, solid) => {
      if (b - a < 0.03 || top - btm < 0.03) return;
      const cx = (a + b) / 2;
      const cy = baseY + (btm + top) / 2;
      if (solid) this.solidBox(b - a, top - btm, thick, cx, cy, z, mat);
      else {
        this.visBox(b - a, top - btm, thick, cx, cy, z, mat);
        this.addBlocker(b - a, top - btm, thick, cx, cy, z);
      }
    };
    let cursor = xMin;
    for (const o of sorted) {
      const a = Math.max(xMin, o.cx - o.w / 2);
      const b = Math.min(xMax, o.cx + o.w / 2);
      put(cursor, a, 0, h, true);
      const bottom = o.bottom || 0;
      const top = Math.min(h, o.top);
      if (bottom > 0.02) put(a, b, 0, bottom, true);
      if (top < h - 0.02) put(a, b, top, h, false);
      cursor = b;
    }
    put(cursor, xMax, 0, h, true);
  },

  // Wall running along Z at world X. Openings: {cz, w, bottom, top}
  wallZ(zMin, zMax, x, thick, h, mat, openings = [], baseY = this.y0) {
    const sorted = [...openings].sort((a, b) => a.cz - b.cz);
    const put = (a, b, btm, top, solid) => {
      if (b - a < 0.03 || top - btm < 0.03) return;
      const cz = (a + b) / 2;
      const cy = baseY + (btm + top) / 2;
      if (solid) this.solidBox(thick, top - btm, b - a, x, cy, cz, mat);
      else {
        this.visBox(thick, top - btm, b - a, x, cy, cz, mat);
        this.addBlocker(thick, top - btm, b - a, x, cy, cz);
      }
    };
    let cursor = zMin;
    for (const o of sorted) {
      const a = Math.max(zMin, o.cz - o.w / 2);
      const b = Math.min(zMax, o.cz + o.w / 2);
      put(cursor, a, 0, h, true);
      const bottom = o.bottom || 0;
      const top = Math.min(h, o.top);
      if (bottom > 0.02) put(a, b, 0, bottom, true);
      if (top < h - 0.02) put(a, b, top, h, false);
      cursor = b;
    }
    put(cursor, zMax, 0, h, true);
  },

  buildHut(o) {
    const Y = this.y0;
    const { x, z, w, d, h, wall, roof, thick = 0.28, roofThick = 0.24, windows = [] } = o;
    const door = o.door === null ? null : Object.assign({ cx: 0, w: 2.2, top: 2.25 }, o.door || {});
    const frontZ = z + d / 2 - thick / 2;
    const backZ = z - d / 2 + thick / 2;
    const leftX = x - w / 2 + thick / 2;
    const rightX = x + w / 2 - thick / 2;
    const openings = [];
    if (door) openings.push({ cx: x + door.cx, w: door.w, bottom: 0, top: door.top });
    for (const win of windows) {
      openings.push({ cx: x + win.cx, w: win.w, bottom: win.bottom ?? 1.05, top: win.top ?? 2.05 });
    }
    this.wallX(x - w / 2, x + w / 2, frontZ, thick, h, wall, openings);
    this.wallX(x - w / 2, x + w / 2, backZ, thick, h, wall, []);
    this.wallZ(z - d / 2 + thick, z + d / 2 - thick, leftX, thick, h, wall, []);
    this.wallZ(z - d / 2 + thick, z + d / 2 - thick, rightX, thick, h, wall, []);
    // window panes + frames (cosmetic, transparent panes keep line of sight through the gap)
    for (const win of windows) {
      const wx = x + win.cx;
      const btm = win.bottom ?? 1.05;
      const top = win.top ?? 2.05;
      const ch = top - btm;
      this.visBox(win.w - 0.12, ch - 0.1, 0.03, wx, Y + (btm + top) / 2, frontZ + thick / 2 + 0.012, this.mat.glass, { cast: false });
      this.visBox(win.w + 0.12, 0.08, thick + 0.08, wx, Y + top + 0.04, frontZ, this.mat.woodDark, { cast: false });
      this.visBox(win.w + 0.18, 0.07, thick + 0.14, wx, Y + btm - 0.015, frontZ, this.mat.woodDark, { cast: false });
      this.visBox(0.07, ch + 0.08, thick + 0.06, wx - win.w / 2 - 0.035, Y + (btm + top) / 2, frontZ, this.mat.woodDark, { cast: false });
      this.visBox(0.07, ch + 0.08, thick + 0.06, wx + win.w / 2 + 0.035, Y + (btm + top) / 2, frontZ, this.mat.woodDark, { cast: false });
    }
    // roof
    const roofMat = roof || this.mat.roofDark;
    const rH = roofThick;
    const rY = Y + h + rH / 2;
    this.visBox(w + 0.62, rH, d + 0.62, x, rY, z, roofMat);
    this.addBlocker(w + 0.62, rH, d + 0.62, x, rY, z);
    // fascia strip
    this.visBox(w + 0.05, 0.14, d + 0.05, x, Y + h - 0.05, z, this.mat.woodDark, { cast: false });
    return {
      frontZ, backZ, leftX, rightX,
      interior: { minX: x - w / 2 + thick, maxX: x + w / 2 - thick, minZ: z - d / 2 + thick, maxZ: z + d / 2 - thick },
    };
  },

  buildContainer(x, z, ry, mat, stack = 0) {
    const Y = this.y0;
    const h = 2.55;
    const cy = Y + h / 2 + 0.06 + stack;
    this.solidBox(6.0, h, 2.5, x, cy, z, mat, { ry });
    const c = Math.cos(ry || 0);
    const s = Math.sin(ry || 0);
    const lx = 3.03;
    for (const lz of [-0.62, 0.62]) {
      const wx = x + lx * c + lz * s;
      const wz = z - lx * s + lz * c;
      this.visCyl(0.028, 2.25, wx, cy, wz, this.mat.metalDark, { cast: false });
      this.visBox(0.08, 0.1, 0.18, wx, cy + 0.9, wz, this.mat.metalDark, { cast: false, ry });
    }
    // corner posts
    for (const lx2 of [-2.98, 2.98]) {
      for (const lz2 of [-1.24, 1.24]) {
        const wx = x + lx2 * c + lz2 * s;
        const wz = z - lx2 * s + lz2 * c;
        this.visBox(0.14, h + 0.04, 0.14, wx, cy, wz, this.mat.metalDark, { cast: false, ry });
      }
    }
    this.visBox(6.04, 0.08, 2.54, x, cy + h / 2 - 0.02, z, this.mat.metalDark, { ry });
  },

  hescoRow(x1, z1, x2, z2) {
    const Y = this.y0;
    const dx = x2 - x1;
    const dz = z2 - z1;
    const horizontal = Math.abs(dx) >= Math.abs(dz);
    const len = horizontal ? Math.abs(dx) : Math.abs(dz);
    const n = Math.max(1, Math.round(len / 1.42));
    const step = len / n;
    for (let i = 0; i < n; i++) {
      if (horizontal) {
        const cx = Math.min(x1, x2) + step * (i + 0.5);
        this.solidBox(step - 0.045, 1.9, 1.38, cx, Y + 0.96, (z1 + z2) / 2, this.mat.hesco);
      } else {
        const cz = Math.min(z1, z2) + step * (i + 0.5);
        this.solidBox(1.38, 1.9, step - 0.045, (x1 + x2) / 2, Y + 0.96, cz, this.mat.hesco);
      }
    }
  },

  sandbagRow(x, z, count, axis = 'x') {
    const Y = this.y0;
    const bagW = 0.95;
    const bagH = 0.3;
    const bagD = 0.56;
    const layers = 3;
    const len = count * bagW;
    for (let layer = 0; layer < layers; layer++) {
      const n = layer === layers - 1 ? Math.max(1, count - 1) : count;
      const off = layer === layers - 1 ? bagW * 0.5 : (layer % 2) * bagW * 0.42;
      const total = n * bagW;
      for (let i = 0; i < n; i++) {
        const along = -total / 2 + bagW * (i + 0.5) + (layer === layers - 1 ? 0 : (layer % 2 ? -off * 0.5 : 0));
        const jx = (Math.sin(i * 12.9 + layer * 5.1) * 0.035);
        const jz = (Math.cos(i * 7.3 + layer * 3.7) * 0.035);
        const y = Y + 0.16 + layer * 0.29;
        if (axis === 'x') {
          this.visBox(bagW - 0.025, bagH, bagD, x + along + jx, y, z + jz, (i + layer) % 3 === 0 ? this.mat.sandbagDark : this.mat.sandbag, { rz: Math.sin(i * 3.3 + layer) * 0.035, ry: Math.sin(i * 2.1) * 0.05 });
        } else {
          this.visBox(bagD, bagH, bagW - 0.025, x + jz, y, z + along + jx, (i + layer) % 3 === 0 ? this.mat.sandbagDark : this.mat.sandbag, { rx: Math.sin(i * 3.3 + layer) * 0.035, ry: Math.sin(i * 2.1) * 0.05 });
        }
      }
    }
    const w = axis === 'x' ? len + 0.25 : 0.62;
    const d = axis === 'x' ? 0.62 : len + 0.25;
    this.addCollider(w, 0.95, d, x, Y + 0.475, z);
  },

  watchtower(x, z, opt = {}) {
    const Y = this.y0;
    const H = opt.height || 4.4;
    const half = 1.12;
    const mat = this.mat.wood;
    const roofMat = opt.roof || this.mat.roofDark;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        this.solidBox(0.2, H + 0.15, 0.2, x + sx * half, Y + (H + 0.15) / 2, z + sz * half, mat);
      }
    }
    // cross braces (cosmetic)
    const braceLen = Math.hypot(2.3, H - 1.4);
    const braceAng = Math.atan2(H - 1.4, 2.3);
    for (const zs of [-1, 1]) {
      this.visBox(braceLen, 0.09, 0.085, x, Y + (H + 0.4) / 2, z + zs * half, this.mat.woodDark, { rz: braceAng });
      this.visBox(braceLen, 0.09, 0.085, x, Y + (H + 0.4) / 2, z + zs * half, this.mat.woodDark, { rz: -braceAng });
    }
    for (const xs of [-1, 1]) {
      this.visBox(0.085, 0.09, braceLen, x + xs * half, Y + (H + 0.4) / 2, z, this.mat.woodDark, { rx: -braceAng });
      this.visBox(0.085, 0.09, braceLen, x + xs * half, Y + (H + 0.4) / 2, z, this.mat.woodDark, { rx: braceAng });
    }
    // platform + blocker
    this.visBox(3.5, 0.18, 3.5, x, Y + H, z, mat);
    this.addBlocker(3.5, 0.18, 3.5, x, Y + H, z);
    // rails
    for (const o of [-1.7, 1.7]) {
      this.visBox(3.4, 0.82, 0.09, x, Y + H + 0.5, z + o, mat);
      this.visBox(0.09, 0.82, 3.4, x + o, Y + H + 0.5, z, mat);
    }
    // roof posts + roof
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        this.visBox(0.12, 2.25, 0.12, x + sx * 1.52, Y + H + 1.2, z + sz * 1.52, this.mat.woodDark, { cast: false });
      }
    }
    this.visBox(4.0, 0.16, 4.0, x, Y + H + 2.38, z, roofMat);
    this.addBlocker(4.0, 0.16, 4.0, x, Y + H + 2.38, z);
    // sandbag stack on platform facing south (+z)
    this.visBox(1.8, 0.42, 0.28, x, Y + H + 0.3, z + 1.42, this.mat.sandbag);
    this.visBox(1.4, 0.3, 0.28, x, Y + H + 0.66, z + 1.42, this.mat.sandbagDark);
    // ladder rungs on south side (cosmetic)
    for (let i = 0; i < 10; i++) {
      this.visBox(0.62, 0.055, 0.055, x, Y + 0.5 + i * 0.4, z + 1.62 - i * 0.055, this.mat.metalMid, { cast: false });
    }
    this.visBox(0.06, H + 0.2, 0.06, x - 0.31, Y + H / 2, z + 1.39, this.mat.metalMid, { cast: false, rx: 0.12 });
    this.visBox(0.06, H + 0.2, 0.06, x + 0.31, Y + H / 2, z + 1.39, this.mat.metalMid, { cast: false, rx: 0.12 });
    // lamp under roof
    this.visBox(0.34, 0.1, 0.2, x, Y + H + 2.18, z - 0.3, this.mat.lamp, { cast: false });
    if (this.env.floodlights || opt.light) {
      this.addPointLight(x, Y + H + 2.0, z, 0xffc58a, opt.light ? 22 : 16, 21);
    }
  },

  lightPole(x, z, height = 5.6, intensity = 0) {
    const Y = this.y0;
    this.visCyl(0.075, height, x, Y + height / 2, z, this.mat.metalDark);
    this.visBox(0.75, 0.075, 0.1, x + 0.33, Y + height - 0.08, z, this.mat.metalDark);
    this.visBox(0.46, 0.12, 0.26, x + 0.63, Y + height - 0.16, z, this.mat.metalDark);
    this.visBox(0.36, 0.06, 0.19, x + 0.63, Y + height - 0.25, z, this.mat.lamp, { cast: false });
    if (intensity > 0) this.addPointLight(x + 0.63, Y + height - 0.5, z, 0xffc58a, intensity, 27);
  },

  flagpole(x, z, h = 8.5) {
    const Y = this.y0;
    this.visCyl(0.065, h, x, Y + h / 2, z, this.mat.metalWhite);
    const finial = new THREE.Mesh(this.units.sphere, this.mat.metalWhite);
    finial.scale.setScalar(0.11);
    finial.position.set(x, Y + h + 0.08, z);
    this.root.add(finial);
    this.visBox(2.3, 0.8, 0.035, x + 1.18, Y + h - 0.62, z, this.mat.flag, { cast: false });
    this.visBox(2.3, 0.13, 0.045, x + 1.18, Y + h - 0.28, z, this.mat.concreteDark, { cast: false });
    this.visBox(0.7, 0.7, 0.045, x + 1.18, Y + h - 0.62, z, this.mat.lampRed, { cast: false, rz: Math.PI / 4 });
  },

  truck(x, z, ry = 0, paint = null) {
    const Y = this.y0;
    const g = new THREE.Group();
    g.position.set(x, Y, z);
    g.rotation.y = ry;
    this.root.add(g);
    const add = (w, h, d, mat, lx, ly, lz, rx = 0, rz = 0) => {
      const m = new THREE.Mesh(this.units.box, mat);
      m.scale.set(w, h, d);
      m.position.set(lx, ly, lz);
      m.rotation.x = rx;
      m.rotation.z = rz;
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      return m;
    };
    const body = paint || this.mat.metalGreen;
    add(5.9, 0.26, 1.85, this.mat.metalDark, 0, 0.78, 0);
    add(1.85, 1.55, 2.25, body, 1.75, 1.62, 0);
    add(1.3, 0.72, 2.2, body, 2.7, 1.16, 0);
    add(0.28, 0.34, 2.32, this.mat.metalDark, 3.32, 0.76, 0);
    add(0.4, 0.34, 1.6, this.mat.metalDark, 3.2, 1.26, 0);
    add(0.06, 0.55, 1.9, this.mat.glass, 2.69, 1.82, 0);
    add(0.9, 0.5, 2.28, this.mat.glass, 1.6, 1.86, 0);
    add(3.25, 0.24, 2.42, body, -0.95, 1.18, 0);
    add(3.15, 1.5, 2.3, this.mat.canvas, -0.95, 2.04, 0);
    add(3.2, 0.18, 2.34, this.mat.metalDark, -0.95, 2.82, 0);
    for (const lx of [2.55, -1.72]) {
      for (const lz of [-1.08, 1.08]) {
        const wheel = new THREE.Mesh(this.units.cyl, this.mat.rubber);
        wheel.scale.set(0.5, 0.32, 0.5);
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(lx, 0.52, lz);
        wheel.castShadow = true;
        g.add(wheel);
        const hub = new THREE.Mesh(this.units.cyl, this.mat.metalMid);
        hub.scale.set(0.21, 0.35, 0.21);
        hub.rotation.x = Math.PI / 2;
        hub.position.set(lx, 0.52, lz * 1.03);
        g.add(hub);
      }
    }
    this.addCollider(6.6, 2.9, 2.65, x, Y + 1.45, z, ry);
  },

  buildConsole(x, z, facing = 0) {
    const Y = this.y0;
    const g = new THREE.Group();
    g.position.set(x, Y, z);
    g.rotation.y = facing;
    this.root.add(g);
    const add = (w, h, d, mat, lx, ly, lz, rx = 0) => {
      const m = new THREE.Mesh(this.units.box, mat);
      m.scale.set(w, h, d);
      m.position.set(lx, ly, lz);
      m.rotation.x = rx;
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      return m;
    };
    add(0.92, 0.9, 0.58, this.mat.metalGreen, 0, 0.45, 0);
    add(1.0, 0.09, 0.7, this.mat.metalDark, 0, 0.94, 0.02, 0.16);
    add(0.86, 0.46, 0.1, this.mat.metalDark, 0, 1.28, -0.08, -0.2);
    const screenMat = this.mat.lampScreen.clone();
    const screen = add(0.72, 0.36, 0.02, screenMat, 0, 1.285, -0.02, -0.2);
    // keyboard keys
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 5; c++) {
        add(0.11, 0.035, 0.08, (r + c) % 2 ? this.mat.metalMid : this.mat.dark, -0.3 + c * 0.15, 1.01 - r * 0.045, 0.13 + r * 0.12, 0.16);
      }
    }
    add(0.045, 0.95, 0.045, this.mat.metalMid, -0.36, 1.55, -0.2);
    add(0.08, 0.08, 0.08, this.mat.lampRed, 0.36, 1.46, -0.22);
    const ledMat = new THREE.MeshBasicMaterial({ color: 0xff5a3c, toneMapped: false });
    const led = new THREE.Mesh(this.units.sphere, ledMat);
    led.scale.setScalar(0.055);
    led.position.set(0.36, 1.46, -0.16);
    g.add(led);
    this.addCollider(1.02, 1.7, 0.72, x, Y + 0.85, z, facing);
    return { group: g, screen, screenMat, led, x, z, facing };
  },

  buildRelayTower(x, z, height = 13) {
    const Y = this.y0;
    const g = new THREE.Group();
    g.position.set(x, Y, z);
    this.root.add(g);
    const add = (w, h, d, mat, lx, ly, lz, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(this.units.box, mat);
      m.scale.set(w, h, d);
      m.position.set(lx, ly, lz);
      m.rotation.set(rx, ry, rz);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      return m;
    };
    const half = 1.25;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        add(0.18, height, 0.18, this.mat.metalDark, sx * half, height / 2, sz * half);
      }
    }
    const segs = 5;
    const sh = height / (segs + 0.6);
    for (let i = 0; i < segs; i++) {
      const y = 1.1 + i * sh;
      const diag = Math.hypot(half * 2, sh);
      const ang = Math.atan2(sh, half * 2);
      for (const s of [-1, 1]) {
        add(half * 2, 0.09, 0.09, this.mat.metalMid, 0, y, s * half);
        add(half * 2, 0.09, 0.09, this.mat.metalMid, 0, y + sh * 0.92, s * half);
        add(0.09, 0.09, half * 2, this.mat.metalMid, s * half, y, 0);
        add(0.09, 0.09, half * 2, this.mat.metalMid, s * half, y + sh * 0.92, 0);
        add(diag, 0.075, 0.075, this.mat.metalDark, 0, y + sh * 0.46, s * half, 0, 0, s * (i % 2 ? ang : -ang));
        add(0.075, 0.075, diag, this.mat.metalDark, s * half, y + sh * 0.46, 0, (i % 2 ? ang : -ang), 0, 0);
      }
    }
    // platform
    add(3.1, 0.16, 3.1, this.mat.metalDark, 0, height - 1.4, 0);
    for (const s of [-1, 1]) {
      add(3.1, 0.08, 0.08, this.mat.metalMid, 0, height - 0.85, s * 1.5);
      add(0.08, 0.08, 3.1, this.mat.metalMid, s * 1.5, height - 0.85, 0);
    }
    // antenna panels around the top
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const px = Math.sin(a) * 0.95;
      const pz = Math.cos(a) * 0.95;
      add(0.3, 1.9, 0.13, this.mat.metalWhite, px, height - 0.35, pz, 0, a, 0);
    }
    // mast + beacon
    const mast = new THREE.Mesh(this.units.cyl, this.mat.metalMid);
    mast.scale.set(0.07, 3.2, 0.07);
    mast.position.set(0, height + 1.6, 0);
    mast.castShadow = true;
    g.add(mast);
    const beacon = new THREE.Mesh(this.units.sphere, this.mat.lampRed);
    beacon.scale.setScalar(0.17);
    beacon.position.set(0, height + 3.25, 0);
    g.add(beacon);
    // dish
    const dishGeo = new THREE.SphereGeometry(2.05, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2.35);
    const dishMat = new THREE.MeshStandardMaterial({ color: 0xc6cac8, roughness: 0.6, metalness: 0.28, side: THREE.DoubleSide });
    const dish = new THREE.Mesh(dishGeo, dishMat);
    dish.position.set(2.3, height - 4.6, 0.5);
    dish.rotation.z = -1.12;
    dish.rotation.x = 0.35;
    dish.castShadow = true;
    g.add(dish);
    const feed = new THREE.Mesh(this.units.cyl, this.mat.metalDark);
    feed.scale.set(0.045, 1.9, 0.045);
    feed.position.set(3.05, height - 4.0, 0.85);
    feed.rotation.z = -1.12;
    feed.rotation.x = 0.35;
    g.add(feed);

    this.addCollider(3.05, 7.5, 3.05, x, Y + 3.75, z);
    this.addBlocker(3.05, height + 3.0, 3.05, x, Y + (height + 3.0) / 2, z);
    this.relay = { group: g, falling: false, fallT: 0, beacon, x, z, topY: Y + height + 3.3 };
    return this.relay;
  },

  fuelTank(x, z, r = 1.85, h = 5.0, mat = null) {
    const Y = this.y0;
    const m = mat || this.mat.metalGreen;
    this.solidCyl(r, h, x, Y + h / 2, z, m);
    const dome = new THREE.Mesh(this.units.sphere, m);
    dome.scale.set(r * 0.98, r * 0.42, r * 0.98);
    dome.position.set(x, Y + h, z);
    dome.castShadow = true;
    dome.receiveShadow = true;
    this.root.add(dome);
    for (const yy of [0.5, 0.76]) this.visCyl(r + 0.035, 0.14, x, Y + h * yy, z, this.mat.metalDark, { cast: false });
    this.visCyl(0.16, 0.5, x, Y + h + r * 0.4, z, this.mat.metalDark, { cast: false });
    // feed pipe
    this.visCyl(0.08, 2.6, x + r + 0.8, Y + 0.7, z, this.mat.metalMid, { rz: Math.PI / 2 });
  },
};
