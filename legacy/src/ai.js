import * as THREE from 'three';
import { clamp } from './world/util.js';
import { segSphere, segCylY } from './world/util.js';

const SBOX = new THREE.BoxGeometry(1, 1, 1);
const SCYL = new THREE.CylinderGeometry(1, 1, 1, 8);
const SSPH = new THREE.SphereGeometry(1, 10, 8);
const SCONE = new THREE.ConeGeometry(1, 1, 6, 1, true);

const M = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: o.r ?? 0.9, metalness: o.m ?? 0.05 });
const SM = {
  enemyUniform: M(0x4c5442),
  enemyDark: M(0x353c31),
  enemyGear: M(0x262c2b, { r: 0.8, m: 0.1 }),
  allyUniform: M(0x3d4c5b),
  allyDark: M(0x2c3944),
  allyGear: M(0x232c32, { r: 0.8, m: 0.15 }),
  allyAccent: M(0x3a95a0, { r: 0.7 }),
  eliteCoat: M(0x25272c),
  eliteDark: M(0x1b1d21),
  eliteAccent: M(0x9c2c28, { r: 0.75 }),
  skin: M(0xb08466, { r: 0.85 }),
  skin2: M(0x8c634c, { r: 0.85 }),
  boot: M(0x151718, { r: 0.95 }),
  glove: M(0x1d2021, { r: 0.9 }),
  helmetEnemy: M(0x3b4438, { r: 0.8 }),
  helmetAlly: M(0x394a59, { r: 0.8 }),
  gun: M(0x24282b, { r: 0.45, m: 0.65 }),
  gunDark: M(0x141618, { r: 0.6, m: 0.3 }),
  lens: M(0x0c1214, { r: 0.2, m: 0.4 }),
  flash: new THREE.MeshBasicMaterial({ color: 0xffb24d, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
};

function part(parent, geo, mat, sx, sy, sz, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

// Model is built facing +Z. Root rotates around Y; `fall` handles aim pitch and death tilt.
export function buildSoldier(kind = 'enemy', elite = false) {
  const ally = kind === 'ally';
  const uniform = ally ? SM.allyUniform : elite ? SM.eliteCoat : SM.enemyUniform;
  const uniformDark = ally ? SM.allyDark : elite ? SM.eliteDark : SM.enemyDark;
  const gear = ally ? SM.allyGear : SM.enemyGear;
  const accent = ally ? SM.allyAccent : elite ? SM.eliteAccent : SM.helmetEnemy;
  const helm = ally ? SM.helmetAlly : SM.helmetEnemy;
  const skin = ally ? SM.skin2 : SM.skin;
  const root = new THREE.Group();
  const fall = new THREE.Group();
  root.add(fall);

  const legL = new THREE.Group();
  legL.position.set(-0.14, 0.9, 0);
  part(legL, SBOX, uniformDark, 0.18, 0.88, 0.21, 0, -0.44, 0);
  part(legL, SBOX, SM.boot, 0.2, 0.16, 0.31, 0, -0.84, 0.045);
  part(legL, SBOX, gear, 0.2, 0.18, 0.24, 0, -0.3, 0.02);
  fall.add(legL);
  const legR = legL.clone();
  legR.position.x = 0.14;
  fall.add(legR);

  // torso + plate carrier + pack
  part(fall, SBOX, uniform, 0.5, 0.64, 0.28, 0, 1.21, 0);
  part(fall, SBOX, gear, 0.57, 0.42, 0.34, 0, 1.24, 0);
  part(fall, SBOX, gear, 0.13, 0.15, 0.08, -0.18, 1.09, 0.19);
  part(fall, SBOX, gear, 0.13, 0.15, 0.08, 0, 1.09, 0.19);
  part(fall, SBOX, gear, 0.13, 0.15, 0.08, 0.18, 1.09, 0.19);
  part(fall, SBOX, gear, 0.34, 0.38, 0.18, 0, 1.26, -0.24);
  if (ally || elite) part(fall, SCYL, SM.gunDark, 0.012, 0.78, 0.012, 0.14, 1.66, -0.28);
  if (ally) part(fall, SBOX, SM.allyAccent, 0.16, 0.1, 0.19, -0.34, 1.36, 0.05);
  if (elite) {
    part(fall, SBOX, SM.eliteAccent, 0.17, 0.055, 0.22, -0.3, 1.5, 0);
    part(fall, SBOX, SM.eliteAccent, 0.17, 0.055, 0.22, 0.3, 1.5, 0);
  }

  // arms (static firing pose)
  part(fall, SBOX, uniform, 0.15, 0.4, 0.16, -0.33, 1.33, 0.08, -0.5, 0, 0.14);
  part(fall, SBOX, uniform, 0.14, 0.4, 0.15, -0.25, 1.2, 0.27, -1.12, 0, 0.55);
  part(fall, SBOX, SM.glove, 0.12, 0.13, 0.14, -0.07, 1.23, 0.46);
  part(fall, SBOX, uniform, 0.15, 0.4, 0.16, 0.33, 1.33, 0.05, -0.38, 0, -0.14);
  part(fall, SBOX, uniform, 0.14, 0.38, 0.15, 0.25, 1.19, 0.19, -1.0, 0, -0.36);
  part(fall, SBOX, SM.glove, 0.12, 0.13, 0.14, 0.19, 1.16, 0.31);

  // neck + head
  part(fall, SBOX, skin, 0.14, 0.13, 0.14, 0, 1.55, 0);
  part(fall, SSPH, skin, 0.145, 0.17, 0.15, 0, 1.68, 0.01);
  if (elite) {
    part(fall, SSPH, SM.eliteAccent, 0.175, 0.075, 0.18, 0, 1.82, 0.0, 0, 0, 0.12);
    part(fall, SBOX, SM.lens, 0.2, 0.05, 0.06, 0, 1.7, 0.135);
  } else {
    part(fall, SSPH, helm, 0.172, 0.135, 0.178, 0, 1.76, 0);
    part(fall, SBOX, helm, 0.3, 0.045, 0.3, 0, 1.7, 0.015);
    part(fall, SBOX, SM.lens, 0.19, 0.05, 0.06, 0, 1.68, 0.135);
    if (ally) part(fall, SBOX, SM.allyAccent, 0.06, 0.035, 0.26, 0, 1.84, 0);
  }

  // rifle group, pointing +Z
  const gun = new THREE.Group();
  gun.position.set(0.17, 1.28, 0.16);
  fall.add(gun);
  part(gun, SBOX, SM.gun, 0.058, 0.085, 0.5, 0, 0.0, 0.12);
  part(gun, SBOX, SM.gunDark, 0.052, 0.065, 0.24, 0, 0.01, 0.4);
  part(gun, SCYL, SM.gunDark, 0.017, 0.3, 0.017, 0, 0.012, 0.64, Math.PI / 2);
  part(gun, SBOX, SM.gunDark, 0.052, 0.11, 0.2, 0, -0.025, -0.2);
  part(gun, SBOX, SM.gun, 0.042, 0.17, 0.075, 0, -0.12, 0.05, 0.15);
  part(gun, SBOX, SM.gunDark, 0.04, 0.1, 0.05, 0, -0.1, -0.11, -0.25);
  part(gun, SBOX, SM.gun, 0.03, 0.04, 0.1, 0, 0.085, 0.08);

  const muzzleLocal = new THREE.Vector3(0.17, 1.3, 0.92);
  const muzzleFlash = part(fall, SCONE, SM.flash, 0.075, 0.26, 0.075, 0.17, 1.3, 0.97, Math.PI / 2);
  muzzleFlash.castShadow = false;
  muzzleFlash.visible = false;

  return { root, fall, legL, legR, muzzleFlash, muzzleLocal, gun };
}

export function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  return a + d * t;
}
function gauss() {
  return (Math.random() + Math.random() + Math.random() + Math.random() + Math.random() + Math.random() - 3) / 0.7071;
}

const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _tp = new THREE.Vector3();
const _eye = new THREE.Vector3();

export class Enemy {
  constructor(game, def = {}) {
    this.game = game;
    this.world = game.world;
    this.elite = !!def.elite;
    this.stationary = !!def.stationary;
    this.displayName = def.name || (this.elite ? 'COLONEL VOLKOV' : 'BLACK MERIDIAN RIFLEMAN');
    this.pos = new THREE.Vector3(def.x, 0, def.z);
    this.pos.y = this.world.heightAt(def.x, def.z);
    this.home = this.pos.clone();
    this.homeYaw = def.facing ?? 0;
    this.yaw = this.homeYaw;
    this.patrol = (def.patrol || []).map((p) => ({ x: p[0], z: p[1] }));
    this.patrolIdx = 0;
    this.pauseT = 0.6 + Math.random() * 2.2;
    this.model = buildSoldier('enemy', this.elite);
    this.root = this.model.root;
    this.fall = this.model.fall;
    game.scene.add(this.root);
    this.health = this.elite ? 250 : 100;
    this.maxHealth = this.health;
    this.alive = true;
    this.alerted = !!def.alert;
    this.targetIsAlly = false;
    this.lastKnown = new THREE.Vector3(def.x, 0, def.z);
    this.sees = false;
    this.hasTarget = false;
    this.targetDist = 999;
    this.targetY = this.pos.y + 1.2;
    this.lostT = 0;
    this.thinkT = Math.random() * 0.22;
    this.fireT = 0.45 + Math.random() * 0.5;
    this.burst = 0;
    this.aimT = this.alerted ? 0.4 : 0;
    this.moveSpeed = 0;
    this.moveBlend = 0;
    this.walkPhase = Math.random() * 6;
    this.strafeT = 0;
    this.strafeSign = 1;
    this.strafeOn = false;
    this.avoidT = 0;
    this.avoidSign = 1;
    this.stuckT = 0;
    this.aimPitch = 0;
    this.recoilKick = 0;
    this.flashT = 0;
    this.reveal = 0;
    this.deadT = 0;
    this.fallT = 0;
    this.fallSide = Math.random() < 0.5 ? 1 : -1;
    this.spreadBase = this.elite ? 0.021 : 0.027;
    this.damage = this.elite ? 16 : 12.5;
    this.sync();
  }

  eyePos(out = _eye) {
    out.set(this.pos.x, this.pos.y + 1.58, this.pos.z);
    return out;
  }

  sync() {
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    this.fall.rotation.x = -this.aimPitch * 0.7 - this.recoilKick * 0.035;
  }

  alert(targetPos, propagate = true) {
    if (!this.alive) return;
    const first = !this.alerted;
    this.alerted = true;
    this.lastKnown.set(targetPos.x, 0, targetPos.z);
    if (first) {
      this.aimT = 0.2;
      this.fireT = 0.4 + Math.random() * 0.55;
      this.burst = 0;
    }
    if (propagate && first) this.game.alertNear(this.pos, 24, targetPos, this);
  }

  alertFromSound(targetPos) {
    if (!this.alive) return;
    const first = !this.alerted;
    this.alerted = true;
    this.lastKnown.set(targetPos.x, 0, targetPos.z);
    if (first) {
      this.aimT = 0.1;
      this.fireT = 0.55 + Math.random() * 0.6;
      this.burst = 0;
    }
  }

  _think() {
    const game = this.game;
    const player = game.player;
    const ally = game.ally;
    const diff = game.getDifficulty();
    if (!player.alive) {
      this.sees = false;
      this.hasTarget = false;
      return;
    }
    const dxP = player.pos.x - this.pos.x;
    const dzP = player.pos.z - this.pos.z;
    const distP = Math.hypot(dxP, dzP);
    const allyOk = ally && ally.alive && !ally.downed;
    const distA = allyOk ? Math.hypot(ally.pos.x - this.pos.x, ally.pos.z - this.pos.z) : Infinity;
    let pickAlly = false;
    if (allyOk) {
      if (this.targetIsAlly) pickAlly = distA < 52;
      else pickAlly = distA < 15 && (distA < distP * 0.72 || Math.random() < 0.2);
    }
    this.targetIsAlly = pickAlly;
    const tx = pickAlly ? ally.pos.x : player.pos.x;
    const tz = pickAlly ? ally.pos.z : player.pos.z;
    const ty = pickAlly ? ally.pos.y + 1.15 : (player.getEyePosition(_tp), _tp.y - player.eyeHeight * 0.36);
    this.targetX = tx;
    this.targetZ = tz;
    this.targetY = ty;
    const dx = tx - this.pos.x;
    const dz = tz - this.pos.z;
    const dist = Math.hypot(dx, dz);
    this.targetDist = dist;
    const eye = this.eyePos(_eye);
    _tp.set(tx, ty, tz);
    const los = this.world.hasLOS(eye, _tp);
    const speedP = Math.hypot(player.vel.x, player.vel.z);

    if (!this.alerted) {
      let detect = 58 * diff.enemyDetection;
      if (pickAlly) detect = 54 * diff.enemyDetection;
      else {
        if (player.stance === 'crouch') detect *= 0.76;
        else if (player.stance === 'prone') detect *= 0.55;
        if (speedP > 5.5) detect *= 1.18;
        else if (speedP < 0.5) detect *= 0.9;
      }
      const facing = dist > 0.01 ? (Math.sin(this.yaw) * dx + Math.cos(this.yaw) * dz) / dist : 1;
      const inFov = dist < 8 || facing > 0.38;
      this.sees = false;
      this.hasTarget = false;
      if (los && dist < detect && inFov) {
        this.alert(pickAlly ? ally.pos : player.pos, true);
        this.sees = true;
        this.hasTarget = true;
        this.lostT = 0;
        this.aimT = 0.15;
      }
      return;
    }

    const range = this.targetIsAlly ? 100 : 150;
    this.sees = los && dist < range;
    this.hasTarget = this.sees;
    if (this.sees) {
      this.lastKnown.set(tx, 0, tz);
      this.lostT = 0;
      this.aimT = Math.min(1, this.aimT + (this.moveSpeed > 1.5 ? 0.1 : 0.24));
    } else {
      this.lostT += 0.24;
      this.aimT = Math.max(0, this.aimT - 0.3);
      if (this.lostT > 1.2) this.burst = 0;
    }
  }

  _moveToward(mx, mz, speed, dt, faceMove = true) {
    let dx = mx - this.pos.x;
    let dz = mz - this.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.05) return;
    dx /= dist;
    dz /= dist;
    if (this.avoidT > 0) {
      this.avoidT -= dt;
      const px = -dz * this.avoidSign;
      const pz = dx * this.avoidSign;
      dx = dx * 0.35 + px;
      dz = dz * 0.35 + pz;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
    }
    const nx = this.pos.x + dx * speed * dt;
    const nz = this.pos.z + dz * speed * dt;
    const r = this.world.resolveCircle(nx, nz, 0.36);
    const moved = Math.hypot(r.x - this.pos.x, r.z - this.pos.z);
    this.pos.x = clamp(r.x, -140, 140);
    this.pos.z = clamp(r.z, -140, 140);
    this.pos.y = this.world.heightAt(this.pos.x, this.pos.z);
    this.moveSpeed = Math.max(this.moveSpeed, speed);
    this.walkPhase += dt * speed * 2.2;
    if (moved < speed * dt * 0.35) {
      this.stuckT += dt;
      if (this.stuckT > 0.22) {
        this.stuckT = 0;
        this.avoidT = 0.9 + Math.random() * 0.5;
        this.avoidSign = Math.random() < 0.5 ? 1 : -1;
      }
    } else {
      this.stuckT = Math.max(0, this.stuckT - dt * 0.5);
    }
    if (faceMove) this.yaw = lerpAngle(this.yaw, Math.atan2(dx, dz), 1 - Math.exp(-8 * dt));
  }

  _shoot() {
    const game = this.game;
    const diff = game.getDifficulty();
    const player = game.player;
    const ally = game.ally;
    let tx, ty, tz, tarMoving;
    if (this.targetIsAlly && ally && ally.alive && !ally.downed) {
      tx = ally.pos.x; ty = ally.pos.y + 1.15; tz = ally.pos.z; tarMoving = ally.moving;
    } else if (player.alive) {
      player.getEyePosition(_tp);
      tx = player.pos.x; ty = _tp.y - player.eyeHeight * 0.38; tz = player.pos.z; tarMoving = player.moving;
    } else return;
    _o.set(
      this.pos.x + Math.sin(this.yaw) * 0.86 + Math.cos(this.yaw) * 0.17,
      this.pos.y + 1.32,
      this.pos.z + Math.cos(this.yaw) * 0.86 - Math.sin(this.yaw) * 0.17
    );
    _d.set(tx - _o.x, ty - _o.y, tz - _o.z);
    _d.normalize();
    let spread = (this.spreadBase * (1.78 - 0.92 * this.aimT)) / diff.enemyAccuracy;
    if (this.moveBlend > 0.35) spread *= 1.28;
    if (tarMoving) spread *= 1.22;
    if (!this.targetIsAlly) {
      if (player.stance === 'crouch') spread *= 1.08;
      else if (player.stance === 'prone') spread *= 1.28;
      if (player.sprinting) spread *= 1.2;
    }
    _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    _up.set(0, 1, 0);
    const g1 = gauss() * spread;
    const g2 = gauss() * spread * 0.8;
    _d.addScaledVector(_right, g1).addScaledVector(_up, g2).normalize();
    game.spawnProjectile({
      origin: _o.clone(), dir: _d.clone(), speed: 430,
      damage: this.damage * diff.enemyDamage, owner: 'enemy', shooter: this, color: 0xff7d3a,
    });
    this.flashT = 0.06;
    this.model.muzzleFlash.visible = true;
    this.recoilKick = 1;
    this.reveal = Math.max(this.reveal, 7);
    const sp = game.audioSpace(_o);
    game.audio.gunshot(this.elite ? 'dmr' : 'rifle', { isPlayer: false, distance: sp.distance, pan: sp.pan });
  }

  takeDamage(amount, info = {}) {
    if (!this.alive) return { killed: false, dead: true };
    this.health -= amount;
    if (!this.alerted) {
      const p = info.sourcePos || this.game.player.pos;
      this.alert(p, true);
    } else if (info.sourcePos) {
      this.lastKnown.set(info.sourcePos.x, 0, info.sourcePos.z);
    }
    if (this.health <= 0) {
      this.die(info);
      return { killed: true, dead: true };
    }
    // flinch
    this.recoilKick = Math.max(this.recoilKick, 0.6);
    return { killed: false, dead: false };
  }

  die(info = {}) {
    this.alive = false;
    this.alerted = false;
    this.sees = false;
    this.burst = 0;
    this.reveal = 0;
    this.deadT = 0;
    this.fallT = 0;
    this.model.muzzleFlash.visible = false;
    this.game.onEnemyKilled(this, info);
  }

  hitTest(origin, step) {
    const tHead = segSphere(origin, step, this.pos.x, this.pos.y + 1.69, this.pos.z, 0.23);
    const tBody = segCylY(origin, step, this.pos.x, this.pos.z, 0.37, this.pos.y + 0.15, this.pos.y + 1.47);
    let best = Infinity;
    let head = false;
    if (tBody < best) { best = tBody; head = false; }
    if (tHead < best) { best = tHead; head = true; }
    return best <= 1 ? { t: best, head } : null;
  }

  update(dt) {
    if (!this.alive) {
      this.deadT += dt;
      if (this.fallT < 1) {
        this.fallT = Math.min(1, this.deadT / 0.55);
        const e = this.fallT * this.fallT;
        this.root.position.copy(this.pos);
        this.fall.rotation.x = -e * 1.48;
        this.fall.rotation.z = e * this.fallSide * 0.22;
      }
      return;
    }
    this.moveSpeed = 0;
    this.thinkT -= dt;
    if (this.thinkT <= 0) {
      this.thinkT = 0.2 + Math.random() * 0.06;
      this._think();
    }
    const game = this.game;
    const player = game.player;

    if (!this.alerted) {
      if (this.patrol.length > 1 && !this.stationary) {
        const wp = this.patrol[this.patrolIdx];
        const dx = wp.x - this.pos.x;
        const dz = wp.z - this.pos.z;
        if (Math.hypot(dx, dz) < 1.2) {
          this.patrolIdx = (this.patrolIdx + 1) % this.patrol.length;
          this.pauseT = 1.2 + Math.random() * 2.6;
        } else if (this.pauseT > 0) {
          this.pauseT -= dt;
          this.yaw = lerpAngle(this.yaw, Math.atan2(dx, dz), 1 - Math.exp(-3 * dt));
        } else {
          this._moveToward(wp.x, wp.z, 1.3, dt, true);
        }
      } else {
        // drift back to post if displaced
        const dh = Math.hypot(this.home.x - this.pos.x, this.home.z - this.pos.z);
        if (dh > 1.5 && this.stationary) this._moveToward(this.home.x, this.home.z, 2.2, dt, true);
        else this.yaw = lerpAngle(this.yaw, this.homeYaw, 1 - Math.exp(-2.6 * dt));
      }
    } else {
      if (this.sees && this.hasTarget) {
        const desired = Math.atan2(this.targetX - this.pos.x, this.targetZ - this.pos.z);
        this.yaw = lerpAngle(this.yaw, desired, 1 - Math.exp(-9 * dt));
        if (!this.stationary) {
          if (this.lostT === 0 && this.targetDist > 23 && this.targetDist < 130) {
            this._moveToward(this.targetX, this.targetZ, this.targetDist > 55 ? 4.0 : 3.3, dt, false);
          } else if (this.targetDist < 6.5) {
            this._moveToward(this.pos.x - (this.targetX - this.pos.x), this.pos.z - (this.targetZ - this.pos.z), 1.9, dt, false);
          } else {
            if (this.strafeT <= 0) {
              this.strafeT = 1.1 + Math.random() * 1.8;
              this.strafeSign = Math.random() < 0.5 ? 1 : -1;
              this.strafeOn = Math.random() < 0.6;
            }
            this.strafeT -= dt;
            if (this.strafeOn) {
              const px = Math.cos(this.yaw) * this.strafeSign;
              const pz = -Math.sin(this.yaw) * this.strafeSign;
              this._moveToward(this.pos.x + px * 5, this.pos.z + pz * 5, 1.65, dt, false);
            }
          }
        }
      } else if (!this.stationary) {
        if (this.lostT > 0.9 && this.lostT < 10) {
          const dl = Math.hypot(this.lastKnown.x - this.pos.x, this.lastKnown.z - this.pos.z);
          if (dl > 3.5) this._moveToward(this.lastKnown.x, this.lastKnown.z, 2.9, dt, true);
        } else if (this.lostT >= 10) {
          const dh = Math.hypot(this.home.x - this.pos.x, this.home.z - this.pos.z);
          if (dh > 2.0) this._moveToward(this.home.x, this.home.z, 2.3, dt, true);
          else if (this.lostT > 24) {
            this.alerted = false;
            this.targetIsAlly = false;
            this.aimT = 0;
            if (this.patrol.length > 1) this.pauseT = 0.5;
          }
        }
      }
    }

    // burst fire
    this.fireT -= dt;
    if (this.alerted && this.sees && this.hasTarget && this.targetDist < 120) {
      if (this.burst > 0) {
        if (this.fireT <= 0) {
          this._shoot();
          this.burst--;
          this.fireT = this.burst > 0 ? 0.115 : (this.elite ? 1.0 : 1.25) + Math.random() * 0.95;
        }
      } else if (this.fireT <= 0) {
        this.burst = this.elite ? 4 : 2 + (Math.random() < 0.55 ? 1 : 0);
        this.fireT = 0;
      }
    }

    // reveal on tac-map
    const dp = Math.hypot(player.pos.x - this.pos.x, player.pos.z - this.pos.z);
    if (this.sees && this.targetDist < 95) this.reveal = Math.max(this.reveal, 5);
    if (this.alerted) this.reveal = Math.max(this.reveal, 2.2);
    if (dp < 17 && player.alive) this.reveal = Math.max(this.reveal, 5);
    this.reveal = Math.max(0, this.reveal - dt);

    // animation
    const moving = this.moveSpeed > 0.15;
    this.moveBlend += ((moving ? 1 : 0) - this.moveBlend) * (1 - Math.exp(-9 * dt));
    const swing = Math.sin(this.walkPhase) * 0.62 * this.moveBlend;
    this.model.legL.rotation.x = swing;
    this.model.legR.rotation.x = -swing;
    let tp = 0;
    if (this.sees && this.hasTarget) {
      const dy = this.targetY - (this.pos.y + 1.3);
      tp = clamp(Math.atan2(dy, Math.max(1, this.targetDist)), -0.55, 0.55);
    }
    this.aimPitch += (tp - this.aimPitch) * (1 - Math.exp(-7 * dt));
    this.recoilKick *= Math.exp(-11 * dt);
    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0) this.model.muzzleFlash.visible = false;
    }
    this.sync();
  }
}
