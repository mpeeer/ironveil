import * as THREE from 'three';

// Site builders mixed into World.prototype. Each lays out one mission location.
function addCrate(W, x, z, size = 0.95, mat = null, yOff = 0, ry = 0) {
  const Y = W.y0;
  W.solidBox(size, size, size, x, Y + yOff + size / 2, z, mat || W.mat.wood, { ry });
}

function addGenerator(W, x, z, ry = 0) {
  const Y = W.y0;
  W.solidBox(2.2, 1.35, 1.15, x, Y + 0.68, z, W.mat.metalDark, { ry });
  W.visBox(2.0, 0.12, 0.95, x, Y + 1.4, z, W.mat.metalGreen, { ry });
  for (let i = 0; i < 5; i++) W.visBox(0.08, 0.65, 0.04, x - 0.7 + i * 0.28, Y + 0.72, z + 0.6, W.mat.dark, { cast: false, ry });
  W.visBox(0.2, 0.12, 0.06, x + 0.85, Y + 1.15, z + 0.62, W.mat.lamp, { cast: false });
  W.visCyl(0.07, 1.4, x - 0.75, Y + 2.0, z - 0.25, W.mat.metalMid);
}

function addCommandDesk(W, x, z, opts = {}) {
  const Y = W.y0;
  const m = W.mat;
  // table
  W.visBox(2.25, 0.08, 0.9, x, Y + 0.88, z, m.woodDark);
  for (const sx of [-0.95, 0.95]) {
    for (const sz of [-0.33, 0.33]) {
      W.visBox(0.08, 0.86, 0.08, x + sx, Y + 0.43, z + sz, m.metalDark);
    }
  }
  W.visBox(1.0, 0.55, 0.07, x - 0.45, Y + 0.55, z + 0.36, m.wood);
  W.addCollider(2.25, 0.92, 0.9, x, Y + 0.46, z);
  // laptop
  const lx = x + 0.25;
  const lz = z - 0.04;
  W.visBox(0.52, 0.026, 0.33, lx, Y + 0.935, lz, m.dark, { cast: false });
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 8; c++) W.visBox(0.045, 0.012, 0.036, lx - 0.19 + c * 0.055, Y + 0.953, lz + 0.03 + r * 0.05, m.metalMid, { cast: false });
  }
  const screen = W.visBox(0.52, 0.33, 0.025, lx, Y + 1.11, lz - 0.2, m.laptopScreen, { cast: false, rx: -0.2 });
  screen.material = m.laptopScreen;
  // papers, mug, radio
  W.visBox(0.34, 0.012, 0.44, x - 0.55, Y + 0.93, z + 0.12, m.concreteLight, { cast: false, ry: 0.2 });
  W.visCyl(0.06, 0.13, x - 0.85, Y + 0.985, z - 0.18, m.metalGreen);
  W.visBox(0.34, 0.22, 0.22, x - 0.05, Y + 1.03, z - 0.25, m.metalDark, { ry: 0.15 });
  W.visCyl(0.012, 0.6, x + 0.08, Y + 1.4, z - 0.27, m.metalMid);
  W.visBox(0.1, 0.05, 0.03, x - 0.05, Y + 1.07, z - 0.135, m.lampScreen, { cast: false });
  W.layout.cpIntel = { x: lx, y: Y + 1.05, z: lz };
}

function addInteriorLight(W, x, z, intensity = 9) {
  W.addPointLight(x, W.y0 + 2.45, z, 0xffd2a2, intensity, 11);
}

export const SITE_METHODS = {
  _buildDuskwatch() {
    const Y = this.y0;
    const m = this.mat;
    const L = this.layout;
    const wh = 2.25;
    const wt = 0.42;

    // perimeter with south vehicle gate (gap x = -4.6 .. 4.6)
    this.wallX(-28, -4.6, 22, wt, wh, m.concrete);
    this.wallX(4.6, 28, 22, wt, wh, m.concrete);
    this.wallZ(-22, 22, -28, wt, wh, m.concrete);
    this.wallZ(-22, 22, 28, wt, wh, m.concrete);
    this.wallX(-28, 28, -22, wt, wh, m.concrete);
    for (const sx of [-4.95, 4.95]) {
      this.solidBox(0.72, 2.95, 0.72, sx, Y + 1.47, 22, m.concreteDark);
      this.visBox(0.82, 0.16, 0.82, sx, Y + 2.98, 22, m.concreteLight);
      this.visBox(0.18, 0.1, 0.12, sx, Y + 2.6, 22.4, m.lampRed, { cast: false });
    }
    // raised boom gate (cosmetic)
    this.visCyl(0.06, 0.95, 5.55, Y + 0.48, 24.6, m.metalDark);
    this.visBox(3.6, 0.1, 0.1, 4.2, Y + 2.2, 24.6, m.concreteLight, { rz: 1.05 });

    // guard towers
    this.watchtower(-23.5, 18, { roof: m.roofDark });
    this.watchtower(23.5, -17.5, { roof: m.roofDark });

    // command post (enter from south)
    this.buildHut({
      x: -10, z: -8.5, w: 10, d: 7, h: 3.1, wall: m.concrete, roof: m.roofDark,
      door: { cx: 0.2, w: 2.25, top: 2.25 },
      windows: [{ cx: -3.1, w: 1.35 }, { cx: 3.3, w: 1.35 }],
    });
    addCommandDesk(this, -11.3, -10.1);
    addInteriorLight(this, -9.9, -8.6, 10);
    // cabinets along back wall
    this.solidBox(1.8, 2.1, 0.5, -6.6, Y + 1.05, -11.3, m.metalGreen);
    this.solidBox(1.1, 1.3, 0.55, -14.2, Y + 0.65, -11.2, m.metalDark);
    this.visBox(0.9, 0.12, 0.04, -6.6, Y + 1.7, -11.02, m.concreteDark, { cast: false });
    this.visBox(0.9, 0.12, 0.04, -6.6, Y + 1.3, -11.02, m.concreteDark, { cast: false });
    L.cpIntel = { x: -11.05, y: Y + 1.05, z: -10.14 };

    // barracks
    this.buildHut({
      x: 12, z: -9, w: 12, d: 7, h: 3.1, wall: m.concrete, roof: m.roofGreen,
      door: { cx: 0, w: 2.3, top: 2.25 },
      windows: [{ cx: -4.1, w: 1.35 }, { cx: 4.1, w: 1.35 }],
    });
    addInteriorLight(this, 12, -9, 7);
    // bunks inside barracks (crates as footlockers)
    this.solidBox(1.1, 0.6, 2.0, 8.6, Y + 0.3, -11.2, m.metalGreen);
    this.solidBox(1.1, 0.6, 2.0, 15.4, Y + 0.3, -11.2, m.metalGreen);

    // armory / supply hut
    this.buildHut({
      x: 14, z: 9, w: 7, d: 5, h: 2.8, wall: m.concreteDark, roof: m.roofDark,
      door: { cx: 0, w: 2.1, top: 2.2 },
      windows: [{ cx: 2.2, w: 1.05, bottom: 1.1, top: 2.0 }],
    });
    addCrate(this, 11.5, 8.2, 0.9, m.wood);
    addCrate(this, 11.6, 9.2, 0.75, m.metalGreen, 0.9);
    addCrate(this, 14.6, 10.5, 0.85, m.wood, 0, 0.3);
    addCrate(this, 14.6, 10.4, 0.7, m.oliveCrate || m.metalGreen, 0.85, -0.2);

    // containers (stacked pair on the west side)
    this.buildContainer(-20, 13.5, 0, m.corrBlue);
    this.buildContainer(-20, 13.5, 0, m.corrOlive, 2.6);
    this.buildContainer(20, 12.5, 0, m.corrRust);
    this.buildContainer(19.5, -12.5, Math.PI / 2, m.corrOlive);

    // generator pad
    addGenerator(this, -16.5, -15.5, 0);

    // HESCO inner gate barriers
    this.hescoRow(-15.5, 16.2, -6.4, 16.2);
    this.hescoRow(6.4, 16.2, 15.5, 16.2);
    this.hescoRow(-15.2, 16.2, -15.2, 12.4);

    // sandbag positions in the yard
    this.sandbagRow(-2.3, 9.2, 3, 'x');
    this.sandbagRow(8.6, 5.2, 4, 'z');
    this.sandbagRow(15.5, 1.6, 3, 'z');

    // truck parked by the west wall
    this.truck(-8.5, 18.0, 0.12, m.metalGreen);

    // flag & yard props
    this.flagpole(2.0, -1.2, 8.2);
    addCrate(this, -24.5, -17.5, 1.05, m.wood, 0, 0.2);
    addCrate(this, -23.2, -17.8, 0.85, m.metalGreen, 0, -0.1);
    addCrate(this, 25.2, -5.5, 1.0, m.wood, 0, 0.15);
    addCrate(this, 25.3, -4.2, 0.8, m.wood, 0, 0.4);

    // lamp posts
    this.lightPole(-7.6, 23.9, 5.7, 0);
    this.lightPole(7.6, 23.9, 5.7, 0);
    this.lightPole(24.8, 18.6, 5.4, 0);

    L.insert = [12, 82];
    L.gate = [0, 28];
    L.center = [0, 3];
    L.lz = [0, 66];
    L.cp = { x: -10, z: -8.5 };
  },

  _buildRelay() {
    const Y = this.y0;
    const m = this.mat;
    const L = this.layout;
    const wh = 2.0;
    const wt = 0.42;
    // perimeter wall, gate on south
    this.wallX(-27.5, -4.0, 21.5, wt, wh, m.concreteDark);
    this.wallX(4.0, 27.5, 21.5, wt, wh, m.concreteDark);
    this.wallZ(-21.5, 21.5, -27.5, wt, wh, m.concreteDark);
    this.wallZ(-21.5, 21.5, 27.5, wt, wh, m.concreteDark);
    this.wallX(-27.5, 27.5, -21.5, wt, wh, m.concreteDark);
    for (const sx of [-4.35, 4.35]) {
      this.solidBox(0.66, 2.7, 0.66, sx, Y + 1.35, 21.5, m.concrete);
      this.visBox(0.76, 0.14, 0.76, sx, Y + 2.74, 21.5, m.concreteLight);
    }
    // relay tower
    this.buildRelayTower(0, -6, 13);

    // station hut on the west side
    this.buildHut({
      x: -15, z: -12.5, w: 9, d: 6, h: 3.0, wall: m.concreteDark, roof: m.roofDark,
      door: { cx: 0.2, w: 2.2, top: 2.2 }, windows: [{ cx: -2.7, w: 1.15, top: 2.0 }, { cx: 2.85, w: 1.15, top: 2.0 }],
    });
    addCommandDesk(this, -15.0, -14.0);
    addInteriorLight(this, -15, -12.6, 9);
    this.solidBox(1.3, 2.25, 0.55, -11.3, Y + 1.12, -14.4, m.metalDark);

    // relay consoles (the three charge targets)
    const t1 = this.buildConsole(-11.5, 0.0, 0);
    const t2 = this.buildConsole(11.0, -1.0, 0);
    const t3 = this.buildConsole(4.5, 9.5, 0);
    L.terminals = [t1, t2, t3];

    // generator, containers
    addGenerator(this, -5.2, -15.2, 0);
    this.buildContainer(19.0, 8.0, Math.PI / 2, m.corrBlue);
    this.buildContainer(18.2, -15.2, 0, m.corrRust);

    // HESCO near gate
    this.hescoRow(-17, 16.5, -5.6, 16.5);
    this.hescoRow(5.6, 16.5, 16.5, 16.5);

    // sandbags in the yard
    this.sandbagRow(-10.5, 11.2, 4, 'x');
    this.sandbagRow(9.6, 4.8, 3, 'z');

    // crates & fuel drum
    addCrate(this, -20.6, 5.2, 1.05, m.wood, 0, 0.15);
    addCrate(this, -19.5, 5.4, 0.8, m.metalGreen, 0, 0.3);
    addCrate(this, 22.5, -5.0, 1.0, m.wood, 0, 0.1);
    addCrate(this, 12.5, -17.5, 0.9, m.metalGreen, 0, 0.2);
    this.visCyl(0.38, 0.95, -22.8, Y + 0.48, -2.5, m.corrRust);
    this.visCyl(0.38, 0.95, -23.6, Y + 0.48, -2.2, m.metalGreen);
    this.addCollider(1.8, 1.0, 0.9, -23.2, Y + 0.5, -2.35);

    // lamp posts (overcast mission: no lights at dawn brightness)
    const li = this.env.floodlights ? 18 : 0;
    this.lightPole(-6.8, 23.3, 5.8, li);
    this.lightPole(6.8, 23.3, 5.8, 0);
    this.flagpole(21.2, 15.8, 7.6);

    L.insert = [8, 88];
    L.gate = [0, 29];
    L.center = [0, 0];
    L.tower = [0, -6];
    L.exfil = [-28, 72];
    L.station = { x: -15, z: -12.5 };
  },

  _buildFoundry() {
    const Y = this.y0;
    const m = this.mat;
    const L = this.layout;
    const wh = 2.7;
    const wt = 0.5;

    // heavy perimeter walls with south gate gap
    this.wallX(-31.5, -5.6, 25.5, wt, wh, m.concreteDark);
    this.wallX(5.6, 31.5, 25.5, wt, wh, m.concreteDark);
    this.wallZ(-25.5, 25.5, -31.5, wt, wh, m.concreteDark);
    this.wallZ(-25.5, 25.5, 31.5, wt, wh, m.concreteDark);
    this.wallX(-31.5, 31.5, -25.5, wt, wh, m.concreteDark);
    for (const sx of [-6.0, 6.0]) {
      this.solidBox(0.95, 3.4, 0.95, sx, Y + 1.7, 25.5, m.concrete);
      this.visBox(1.1, 0.18, 1.1, sx, Y + 3.45, 25.5, m.concreteLight);
      this.visBox(0.2, 0.12, 0.14, sx, Y + 3.0, 26.05, m.lampRed, { cast: false });
    }
    // gate header beam (high enough to walk under)
    this.visBox(11.9, 0.55, 0.6, 0, Y + 4.2, 25.5, m.metalDark);
    this.addBlocker(11.9, 0.55, 0.6, 0, Y + 4.2, 25.5);
    this.visBox(4.4, 0.42, 0.08, 0, Y + 4.2, 25.84, m.lampScreen, { cast: false });

    // watchtowers
    this.watchtower(-27, 21, { roof: m.roofDark });
    this.watchtower(27, -20, { roof: m.roofDark });

    // command bunker
    this.buildHut({
      x: -10, z: -13, w: 16, d: 9, h: 3.6, wall: m.concreteDark, roof: m.concreteDark, roofThick: 0.55, thick: 0.45,
      door: { cx: 0, w: 2.4, top: 2.35 },
      windows: [{ cx: -5.0, w: 1.5, bottom: 1.25, top: 2.25 }, { cx: 5.0, w: 1.5, bottom: 1.25, top: 2.25 }],
    });
    addCommandDesk(this, -11.2, -15.0);
    addInteriorLight(this, -10, -12.6, 11);
    // bunker interior props
    this.solidBox(0.9, 2.2, 0.55, -3.1, Y + 1.1, -16.7, m.metalGreen);
    this.solidBox(1.2, 0.8, 0.6, -17.1, Y + 0.4, -14.8, m.metalDark);
    // roof comms mast + dish
    this.visCyl(0.08, 4.6, -16, Y + 3.9 + 2.3, -15.2, m.metalDark);
    this.visBox(1.5, 0.09, 0.09, -16.7, Y + 7.4, -15.2, m.metalMid);
    this.visBox(0.9, 0.09, 0.09, -16.45, Y + 8.0, -15.2, m.metalMid);
    this.visCyl(0.05, 2.0, -17.3, Y + 7.0, -15.2, m.metalDark);
    const dish = new THREE.Mesh(new THREE.SphereGeometry(1.15, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2.3), new THREE.MeshStandardMaterial({ color: 0xb9bfbe, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide }));
    dish.position.set(-14.3, Y + 7.0, -14.2);
    dish.rotation.z = -0.95;
    dish.rotation.x = 0.35;
    dish.castShadow = true;
    this.root.add(dish);

    // hangar / warehouse with a big south door
    this.buildHut({
      x: 13, z: -8, w: 20, d: 14, h: 6.4, thick: 0.42, roofThick: 0.32, wall: m.corrDark, roof: m.corrDark,
      door: { cx: 0, w: 8.4, top: 4.9 },
    });
    addInteriorLight(this, 13, -7.5, 16);
    // roof trusses inside
    for (const tz of [-3.2, -8, -12.8]) {
      this.visBox(19.2, 0.22, 0.22, 13, Y + 5.95, tz, m.metalDark, { cast: false });
    }
    for (const tx of [3.8, 22.2]) this.visBox(0.22, 0.22, 13.2, tx, Y + 5.95, -8, m.metalDark, { cast: false });
    // hangar contents
    addCrate(this, 6.3, -13.2, 1.4, m.wood);
    addCrate(this, 6.3, -13.2, 1.1, m.metalGreen, 1.4, 0.2);
    addCrate(this, 8.0, -13.5, 1.2, m.wood, 0, -0.15);
    addCrate(this, 20.4, -12.6, 1.5, m.wood);
    addCrate(this, 20.4, -12.6, 1.0, m.metalGreen, 1.5, 0.25);
    addCrate(this, 20.2, -10.4, 1.0, m.wood, 0, 0.1);
    // workbench along west interior wall
    this.solidBox(0.9, 0.95, 4.2, 4.35, Y + 0.48, -7.5, m.metalDark);
    this.visBox(0.6, 0.5, 2.8, 4.45, Y + 1.35, -8.2, m.metalGreen, { cast: false });
    // tool racks
    this.visBox(0.12, 2.3, 3.0, 3.7, Y + 2.4, -8.0, m.woodDark, { cast: false });

    // admin block
    this.buildHut({
      x: 20, z: 13.5, w: 9.5, d: 7, h: 3.2, wall: m.concrete, roof: m.roofDark,
      door: { cx: 0, w: 2.25, top: 2.25 }, windows: [{ cx: -3.0, w: 1.3 }, { cx: 3.0, w: 1.3 }],
    });
    this.solidBox(1.6, 2.0, 0.5, 22.2, Y + 1.0, 16.5, m.metalDark);
    addCrate(this, 17.3, 16.2, 0.85, m.wood);
    addInteriorLight(this, 20, 13.2, 6);

    // containers
    this.buildContainer(-22, 8.7, 0, m.corrRust);
    this.buildContainer(-22, 11.3, 0, m.corrBlue);
    this.buildContainer(-6.2, 12.6, 0, m.corrOlive);

    // fuel farm
    this.fuelTank(-25.2, -8.0, 1.85, 5.0, m.metalGreen);
    this.fuelTank(-25.2, -1.0, 1.85, 5.0, m.corrOlive);
    this.visCyl(0.08, 5.4, -21.8, Y + 0.55, -8.0, m.metalMid, { rz: Math.PI / 2 });
    this.visCyl(0.08, 5.4, -21.8, Y + 0.55, -1.0, m.metalMid, { rz: Math.PI / 2 });

    // HESCO screening just inside the gate
    this.hescoRow(-15.5, 18.0, -7.4, 18.0);
    this.hescoRow(7.4, 18.0, 15.5, 18.0);

    // yard sandbags
    this.sandbagRow(8.0, 7.4, 4, 'x');
    this.sandbagRow(-2.8, 4.5, 3, 'x');
    this.sandbagRow(10.0, 19.4, 3, 'z');

    // flag & utility props
    this.flagpole(3.0, 1.4, 8.8);
    addCrate(this, 24.5, -6.5, 1.15, m.wood, 0, 0.2);
    addCrate(this, 23.2, -6.6, 0.9, m.metalGreen, 0, -0.2);
    addCrate(this, -19.2, 19.2, 1.1, m.wood, 0, 0.3);
    addCrate(this, -20.2, 19.3, 0.85, m.metalGreen);
    addCrate(this, 27.4, 12.5, 1.0, m.wood, 0, 0.15);
    // cable spools
    this.visCyl(0.72, 0.55, 26.2, Y + 0.72, 5.2, m.wood, { rx: Math.PI / 2 });
    this.addCollider(1.45, 1.45, 0.6, 26.2, Y + 0.72, 5.2);

    // lamp posts at gate
    this.lightPole(-7.6, 23.9, 6.0, 17);
    this.lightPole(7.6, 23.9, 6.0, 17);
    this.lightPole(-20.8, 19.8, 5.5, 0);

    L.insert = [12, 90];
    L.gate = [0, 32];
    L.center = [0, 3];
    L.lz = [0, 66];
    L.bunker = { x: -10, z: -13 };
    L.hangar = { x: 13, z: -8 };
    L.commander = [-11.2, -16.3];
  },
};
