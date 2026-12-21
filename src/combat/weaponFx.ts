import * as THREE from 'three';
import type { BuiltWeapon } from './weaponModels';

interface Casing {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  life: number;
  active: boolean;
}

interface Puff {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  active: boolean;
}

function makeSmokeTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, 'rgba(236,230,216,0.85)');
  grad.addColorStop(0.45, 'rgba(214,208,194,0.42)');
  grad.addColorStop(1, 'rgba(200,196,186,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Lightweight screen-space effects for the first-person weapon: brass casings and muzzle smoke. */
export class WeaponFx {
  private readonly holder: THREE.Object3D;
  private readonly casings: Casing[] = [];
  private readonly puffs: Puff[] = [];
  private casingCursor = 0;
  private puffCursor = 0;
  private readonly brass: THREE.MeshStandardMaterial;
  private readonly tmp = new THREE.Vector3();

  constructor(holder: THREE.Object3D) {
    this.holder = holder;
    this.brass = new THREE.MeshStandardMaterial({
      color: 0xc39a55,
      roughness: 0.32,
      metalness: 0.78,
      fog: false,
      emissive: 0x2a1c08,
      emissiveIntensity: 0.4,
    });
    const casingGeo = new THREE.CylinderGeometry(0.0042, 0.0042, 0.021, 6);
    for (let i = 0; i < 12; i++) {
      const mesh = new THREE.Mesh(casingGeo, this.brass);
      mesh.visible = false;
      mesh.frustumCulled = false;
      holder.add(mesh);
      this.casings.push({ mesh, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0, active: false });
    }
    const smokeTex = makeSmokeTexture();
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.SpriteMaterial({
        map: smokeTex,
        color: 0xd8d1bf,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        depthTest: false,
        fog: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 8;
      holder.add(sprite);
      this.puffs.push({ sprite, mat, vel: new THREE.Vector3(), life: 0, maxLife: 0.4, active: false });
    }
  }

  /** Throws one brass casing from the weapon's ejection port. */
  eject(built: BuiltWeapon): void {
    const c = this.casings[this.casingCursor];
    this.casingCursor = (this.casingCursor + 1) % this.casings.length;
    this.tmp.copy(built.eject);
    built.group.localToWorld(this.tmp);
    this.holder.worldToLocal(this.tmp);
    c.mesh.position.copy(this.tmp);
    c.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    c.vel.set(0.95 + Math.random() * 0.55, 0.6 + Math.random() * 0.5, 0.14 + Math.random() * 0.16);
    c.spin.set((Math.random() - 0.5) * 28, 14 + Math.random() * 16, (Math.random() - 0.5) * 20);
    c.life = 0.6;
    c.active = true;
    c.mesh.visible = true;
  }

  /** Adds a small drifting smoke puff at the muzzle. */
  smoke(built: BuiltWeapon): void {
    const p = this.puffs[this.puffCursor];
    this.puffCursor = (this.puffCursor + 1) % this.puffs.length;
    this.tmp.copy(built.muzzle);
    built.group.localToWorld(this.tmp);
    this.holder.worldToLocal(this.tmp);
    p.sprite.position.copy(this.tmp);
    p.vel.set((Math.random() - 0.5) * 0.1, 0.12 + Math.random() * 0.12, -0.4 - Math.random() * 0.35);
    p.maxLife = 0.34 + Math.random() * 0.12;
    p.life = p.maxLife;
    p.active = true;
    p.sprite.visible = true;
    p.sprite.scale.setScalar(0.035);
    p.mat.rotation = Math.random() * Math.PI * 2;
    p.mat.opacity = 0.3;
  }

  update(dt: number): void {
    for (const c of this.casings) {
      if (!c.active) continue;
      c.life -= dt;
      if (c.life <= 0) {
        c.active = false;
        c.mesh.visible = false;
        continue;
      }
      c.vel.y -= 7.2 * dt;
      c.mesh.position.addScaledVector(c.vel, dt);
      c.mesh.rotation.x += c.spin.x * dt;
      c.mesh.rotation.y += c.spin.y * dt;
      c.mesh.rotation.z += c.spin.z * dt;
    }
    for (const p of this.puffs) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      const age = 1 - p.life / p.maxLife;
      p.sprite.position.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(Math.exp(-2.4 * dt));
      const scale = 0.035 + age * 0.15;
      p.sprite.scale.setScalar(scale);
      p.mat.opacity = 0.3 * Math.pow(1 - age, 1.5) * Math.min(1, age * 9 + 0.3);
    }
  }

  reset(): void {
    for (const c of this.casings) {
      c.active = false;
      c.mesh.visible = false;
    }
    for (const p of this.puffs) {
      p.active = false;
      p.sprite.visible = false;
    }
  }
}
