import * as THREE from 'three';
import { buildSoldier, lerpAngle } from './ai.js';
import { clamp } from './world/util.js';

function gauss() {
  return (Math.random() + Math.random() + Math.random() + Math.random() + Math.random() + Math.random() - 3) / 0.7071;
}

const _t = new THREE.Vector3();
const _eye = new THREE.Vector3();

export class Ally {
  constructor(game, x, z) {
    this.game = game;
    this.world = game.world;
    this.name = 'MAKO';
    this.model = buildSoldier('ally');
    this.root = this.model.root;
    this.fall = this.model.fall;
    game.scene.add(this.root);
    this.pos = new THREE.Vector3(x, 0, z);
    const rr = this.world.resolveCircle(x, z, 0.4);
    this.pos.x = rr.x;
    this.pos.z = rr.z;
    this.pos.y = this.world.heightAt(rr.x, rr.z);
    this.yaw = 0;
    this.alive = true;
    this.downed = false;
    this.downT = 0;
    this.follow = true;
    this.health = 260;
    this.maxHealth = 260;
    this.target = null;
    this.thinkT = 0.2;
    this.fireT = 0.9;
    this.aimT = 0;
    this.moving = false;
    this.speed = 0;
    this.walkPhase = 0;
    this.moveBlend = 0;
    this.flashT = 0;
    this.recoilKick = 0;
    this.aimPitch = 0;
    this._synced = false;
  }

  eyePos(out = _eye) {
    out.set(this.pos.x, this.pos.y + 1.56, this.pos.z);
    return out;
  }

  setFollow(v) {
    this.follow = v;
    this.thinkT = 0;
    return this.follow;
  }

  statusText() {
    if (this.downed) return `DOWN // ${Math.max(0, Math.ceil(this.downT))}S`;
    return this.follow ? 'FOLLOWING' : 'HOLDING';
  }

  _pickTarget() {
    const game = this.game;
    let best = null;
    let bestD = 118;
    const eye = this.eyePos(_eye);
    for (const e of game.enemies) {
      if (!e.alive) continue;
      const dx = e.pos.x - this.pos.x;
      const dz = e.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d >= bestD) continue;
      _t.set(e.pos.x, e.pos.y + 1.15, e.pos.z);
      if (this.world.hasLOS(eye, _t)) {
        best = e;
        bestD = d;
      }
    }
    return best;
  }

  _shoot() {
    const game = this.game;
    const t = this.target;
    if (!t || !t.alive) return;
    const sx = Math.sin(this.yaw);
    const cz = Math.cos(this.yaw);
    const origin = new THREE.Vector3(this.pos.x + sx * 0.9 + cz * 0.17, this.pos.y + 1.32, this.pos.z + cz * 0.9 - sx * 0.17);
    const dir = new THREE.Vector3(t.pos.x - origin.x, t.pos.y + 1.15 - origin.y, t.pos.z - origin.z).normalize();
    const spread = 0.036 - 0.023 * this.aimT;
    dir.x += cz * gauss() * spread;
    dir.z += -sx * gauss() * spread;
    dir.y += gauss() * spread * 0.75;
    dir.normalize();
    game.spawnProjectile({ origin, dir: dir.clone(), speed: 620, damage: 32, owner: 'ally', shooter: this, color: 0x8fe3ff });
    this.flashT = 0.055;
    this.model.muzzleFlash.visible = true;
    this.recoilKick = 1;
    const sp = game.audioSpace(origin);
    game.audio.gunshot('rifle', { isPlayer: false, distance: sp.distance, pan: sp.pan });
    // gunfire draws nearby hostiles toward Mako's position
    for (const e of game.enemies) {
      if (!e.alive || e.alerted) continue;
      if (Math.hypot(e.pos.x - this.pos.x, e.pos.z - this.pos.z) < 52) e.alertFromSound(this.pos);
    }
  }

  takeDamage(amount, sourcePos = null) {
    if (this.downed || !this.alive) return;
    this.health -= amount;
    if (this.health <= 0) {
      this.health = 0;
      this.downed = true;
      this.downT = 9.5;
      this.target = null;
      this.game.ui.toast('MAKO IS DOWN // REVIVING');
      this.game.audio.hurt();
    }
  }

  hitTest(origin, step) {
    if (this.downed || !this.alive) return null;
    const { segSphere, segCylY } = this.game.segFns;
    const tHead = segSphere(origin, step, this.pos.x, this.pos.y + 1.69, this.pos.z, 0.23);
    const tBody = segCylY(origin, step, this.pos.x, this.pos.z, 0.37, this.pos.y + 0.15, this.pos.y + 1.47);
    let best = Infinity;
    let head = false;
    if (tBody < best) { best = tBody; head = false; }
    if (tHead < best) { best = tHead; head = true; }
    return best <= 1 ? { t: best, head } : null;
  }

  update(dt) {
    if (!this.alive) return;
    const game = this.game;
    const player = game.player;
    const world = this.world;

    if (this.downed) {
      this.downT -= dt;
      const k = 1 - Math.exp(-6 * dt);
      this.fall.rotation.x += (-0.9 - this.fall.rotation.x) * k;
      this.fall.rotation.z += (0.3 - this.fall.rotation.z) * k;
      this.root.position.set(this.pos.x, this.pos.y - 0.25, this.pos.z);
      this.root.rotation.y = this.yaw;
      this.moving = false;
      if (this.downT <= 0) {
        this.downed = false;
        this.health = this.maxHealth * 0.7;
        this.fall.rotation.set(0, 0, 0);
        game.ui.toast('MAKO IS BACK ON HER FEET');
        game.audio.command();
      }
      return;
    }

    this.thinkT -= dt;
    if (this.thinkT <= 0) {
      this.thinkT = 0.24;
      this.target = this._pickTarget();
      if (this.target) this.aimT = Math.min(1, this.aimT + 0.24);
      else this.aimT = Math.max(0, this.aimT - 0.3);
    }

    let moving = false;
    let speedNow = 0;
    let desiredYaw = this.yaw;

    if (this.follow && player.alive) {
      const fx = -Math.sin(player.yaw);
      const fz = -Math.cos(player.yaw);
      const rx = Math.cos(player.yaw);
      const rz = -Math.sin(player.yaw);
      const tx = player.pos.x - fx * 3.2 + rx * 1.9;
      const tz = player.pos.z - fz * 3.2 + rz * 1.9;
      let dx = tx - this.pos.x;
      let dz = tz - this.pos.z;
      let d = Math.hypot(dx, dz);
      if (!this._synced) {
        this._synced = true;
        const r0 = world.resolveCircle(tx, tz, 0.4);
        if (Math.hypot(r0.x - tx, r0.z - tz) < 1.2) {
          this.pos.x = r0.x;
          this.pos.z = r0.z;
          this.pos.y = world.heightAt(r0.x, r0.z);
          d = 0;
        }
      } else if (d > 48) {
        // catch up if separated by a long distance
        const r0 = world.resolveCircle(tx, tz, 0.4);
        this.pos.x = r0.x;
        this.pos.z = r0.z;
        this.pos.y = world.heightAt(r0.x, r0.z);
        d = 0;
      } else if (d > 1.75) {
        let sp = Math.min(5.6, 2.3 + d * 0.8);
        if (player.sprinting) sp = Math.min(6.9, sp + 1.7);
        dx /= d;
        dz /= d;
        const nx = this.pos.x + dx * sp * dt;
        const nz = this.pos.z + dz * sp * dt;
        const r = world.resolveCircle(nx, nz, 0.36);
        const moved = Math.hypot(r.x - this.pos.x, r.z - this.pos.z);
        this.pos.x = clamp(r.x, -140, 140);
        this.pos.z = clamp(r.z, -140, 140);
        this.pos.y = world.heightAt(this.pos.x, this.pos.z);
        if (moved > 0.002) {
          moving = true;
          speedNow = sp;
          this.walkPhase += dt * sp * 2.2;
        }
        if (!this.target) desiredYaw = Math.atan2(dx, dz);
      }
    }

    if (this.target && this.target.alive) {
      desiredYaw = Math.atan2(this.target.pos.x - this.pos.x, this.target.pos.z - this.pos.z);
    }
    this.yaw = lerpAngle(this.yaw, desiredYaw, 1 - Math.exp(-8 * dt));

    this.fireT -= dt;
    if (this.target && this.target.alive && this.fireT <= 0) {
      _t.set(this.target.pos.x, this.target.pos.y + 1.15, this.target.pos.z);
      if (world.hasLOS(this.eyePos(_eye), _t)) {
        this._shoot();
        this.fireT = 0.5 + Math.random() * 0.55;
      } else {
        this.fireT = 0.25;
        this.target = null;
      }
    }

    this.moving = moving;
    this.moveBlend += ((moving ? 1 : 0) - this.moveBlend) * (1 - Math.exp(-9 * dt));
    const swing = Math.sin(this.walkPhase) * 0.6 * this.moveBlend;
    this.model.legL.rotation.x = swing;
    this.model.legR.rotation.x = -swing;
    let tp = 0;
    if (this.target && this.target.alive) {
      const dx = this.target.pos.x - this.pos.x;
      const dz = this.target.pos.z - this.pos.z;
      tp = clamp(Math.atan2(this.target.pos.y + 1.2 - (this.pos.y + 1.3), Math.max(1, Math.hypot(dx, dz))), -0.5, 0.5);
    }
    this.aimPitch += (tp - this.aimPitch) * (1 - Math.exp(-7 * dt));
    this.recoilKick *= Math.exp(-11 * dt);
    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0) this.model.muzzleFlash.visible = false;
    }
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    this.fall.rotation.x = -this.aimPitch * 0.7 - this.recoilKick * 0.035;
    this.fall.rotation.z = 0;
  }
}
