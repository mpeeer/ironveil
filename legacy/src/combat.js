import * as THREE from 'three';
import { clamp, lerp, segSphere, segCylY } from './world/util.js';

const _step = new THREE.Vector3();
const _pt = new THREE.Vector3();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _n = new THREE.Vector3();

export class CombatSystem {
  constructor(game) {
    this.game = game;
    this.scene = null;
    this.world = null;
    this.fx = null;
    this.projectiles = [];
    this.grenades = [];
    this.mats = {};
    this.grenadeGeo = new THREE.SphereGeometry(0.075, 10, 8);
    this.grenadeMat = new THREE.MeshStandardMaterial({ color: 0x34423a, roughness: 0.65, metalness: 0.4 });
  }

  attach(scene, world, fx) {
    this.scene = scene;
    this.world = world;
    this.fx = fx;
    this.projectiles = [];
    this.grenades = [];
  }

  _tracerMat(color) {
    if (!this.mats[color]) {
      this.mats[color] = new THREE.LineBasicMaterial({
        color, transparent: true, opacity: 0.86, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false,
      });
    }
    return this.mats[color];
  }

  firePlayerShot(origin, dir, def, wState, player) {
    this.game.stats.shotsFired++;
    const q = player.camera.quaternion;
    _v.set(1, 0, 0).applyQuaternion(q);
    _v2.set(0, 1, 0).applyQuaternion(q);
    const offset = _n.copy(_v).multiplyScalar(0.15).addScaledVector(_v2, -0.1).clone();
    this.spawnProjectile({
      origin: origin.clone(), dir: dir.clone(), speed: def.bulletSpeed, damage: def.damage, owner: 'player', shooter: player, def,
      color: 0xffe3a0, life: 2.4, headMult: def.headMult, rangeStart: def.rangeStart, rangeEnd: def.rangeEnd,
      minDamageMult: def.minDamageMult, gravity: 9.0, trail: def.kind === 'pistol' ? 6 : def.kind === 'dmr' ? 16 : 11, visualOffset: offset,
    });
  }

  spawnProjectile(o) {
    if (!this.scene) return;
    this.projectiles.push({
      pos: o.origin.clone(), vel: o.dir.clone().multiplyScalar(o.speed), dir: o.dir.clone(), speed: o.speed, damage: o.damage,
      owner: o.owner, shooter: o.shooter, def: o.def || null, life: o.life ?? 2.4, traveled: 0, gravity: o.gravity ?? 9.0,
      color: o.color, trail: o.trail ?? 10, headMult: o.headMult ?? 2.2, rangeStart: o.rangeStart ?? 0, rangeEnd: o.rangeEnd ?? 100,
      minDamageMult: o.minDamageMult ?? 1, whizzed: false, tracer: null, dead: false,
      visualOffset: o.visualOffset || null, fromPos: o.shooter && o.shooter.pos ? o.shooter.pos.clone() : o.origin.clone(),
    });
  }

  throwGrenade(pos, vel) {
    if (!this.scene) return;
    const mesh = new THREE.Mesh(this.grenadeGeo, this.grenadeMat);
    mesh.position.copy(pos);
    mesh.castShadow = true;
    this.scene.add(mesh);
    this.grenades.push({ mesh, pos: pos.clone(), vel: vel.clone(), fuse: 3.0 });
  }

  alertEnemiesBySound(origin, radius) {
    const g = this.game;
    for (const e of g.enemies) {
      if (!e.alive) continue;
      const dx = e.pos.x - origin.x;
      const dz = e.pos.z - origin.z;
      if (dx * dx + dz * dz < radius * radius) e.alertFromSound(g.player.pos);
    }
  }

  _updateTracer(p) {
    if (!p.tracer) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      p.tracer = new THREE.Line(geo, this._tracerMat(p.color));
      p.tracer.frustumCulled = false;
      p.tracer.renderOrder = 6;
      this.scene.add(p.tracer);
    }
    const arr = p.tracer.geometry.attributes.position.array;
    const off = p.visualOffset;
    const ox = off ? off.x : 0;
    const oy = off ? off.y : -0.04;
    const oz = off ? off.z : 0;
    const headX = p.pos.x + ox;
    const headY = p.pos.y + oy;
    const headZ = p.pos.z + oz;
    const tl = Math.min(p.traveled, p.trail);
    arr[0] = headX - p.dir.x * tl;
    arr[1] = headY - p.dir.y * tl;
    arr[2] = headZ - p.dir.z * tl;
    arr[3] = headX;
    arr[4] = headY;
    arr[5] = headZ;
    p.tracer.geometry.attributes.position.needsUpdate = true;
  }

  _killProjectile(p) {
    p.dead = true;
    if (p.tracer) {
      this.scene.remove(p.tracer);
      p.tracer.geometry.dispose();
      p.tracer = null;
    }
  }

  update(dt) {
    const game = this.game;
    if (!this.scene) return;
    const world = this.world;
    const fx = this.fx;
    const player = game.player;
    const ally = game.ally;

    // ---------------- bullets ----------------
    for (const p of this.projectiles) {
      if (p.dead) continue;
      _step.copy(p.vel).multiplyScalar(dt);
      const hitW = world.segmentWorld(p.pos, _step);
      const worldT = hitW ? hitW.t : Infinity;

      if (p.owner === 'player' || p.owner === 'ally') {
        let bestT = Infinity;
        let bestE = null;
        let bestHead = false;
        const reach = p.speed * dt + 2.0;
        for (const e of game.enemies) {
          if (!e.alive) continue;
          const dx = e.pos.x - p.pos.x;
          const dz = e.pos.z - p.pos.z;
          if (dx * dx + dz * dz > reach * reach) continue;
          const h = e.hitTest(p.pos, _step);
          if (h && h.t < bestT) {
            bestT = h.t;
            bestE = e;
            bestHead = h.head;
          }
        }
        if (bestE && bestT <= worldT + 0.0001) {
          _pt.copy(p.pos).addScaledVector(_step, bestT);
          let dmg = p.damage;
          if (p.def) {
            const dist = p.traveled + p.speed * dt * bestT;
            const k = clamp((dist - p.rangeStart) / Math.max(1, p.rangeEnd - p.rangeStart), 0, 1);
            dmg *= lerp(1, p.minDamageMult, k);
          }
          if (bestHead) dmg *= p.headMult;
          const info = {
            headshot: bestHead,
            weapon: p.owner === 'player' && p.def ? p.def.name : 'MAKO // DMR',
            fromPlayer: p.owner === 'player', ally: p.owner === 'ally', explosive: false,
            sourcePos: p.fromPos,
          };
          fx.blood(_pt);
          const res = bestE.takeDamage(dmg, info);
          game.onEnemyHit(res, bestE, { ...info, killed: res.killed, countAccuracy: p.owner === 'player' });
          this._killProjectile(p);
          continue;
        }
        if (hitW) {
          fx.impact(hitW.point, hitW.kind);
          this._killProjectile(p);
          continue;
        }
        p.pos.addScaledVector(p.vel, dt);
        p.traveled += p.speed * dt;
        p.vel.y -= p.gravity * dt;
        p.life -= dt;
        if (p.life <= 0 || p.pos.y < -40) {
          this._killProjectile(p);
          continue;
        }
        this._updateTracer(p);
      } else {
        // hostile fire
        let tP = Infinity;
        let tA = Infinity;
        if (player.alive) {
          const tc = segCylY(p.pos, _step, player.pos.x, player.pos.z, 0.36, player.pos.y + 0.05, player.pos.y + player.eyeHeight + 0.05);
          const th = segSphere(p.pos, _step, player.pos.x, player.pos.y + player.eyeHeight, player.pos.z, 0.2);
          tP = Math.min(tc, th);
        }
        if (ally && ally.alive && !ally.downed) {
          const h = ally.hitTest(p.pos, _step);
          if (h) tA = h.t;
        }
        if (tP <= tA && tP <= worldT + 0.0001) {
          _pt.copy(p.pos).addScaledVector(_step, tP);
          fx.blood(_pt);
          player.takeDamage(p.damage, p.fromPos, 'bullet');
          this._killProjectile(p);
          continue;
        }
        if (tA < tP && tA <= worldT + 0.0001) {
          _pt.copy(p.pos).addScaledVector(_step, tA);
          fx.blood(_pt);
          ally.takeDamage(p.damage, p.fromPos);
          this._killProjectile(p);
          continue;
        }
        if (hitW) {
          fx.impact(hitW.point, hitW.kind);
          this._killProjectile(p);
          continue;
        }
        // near-miss crack
        if (!p.whizzed && player.alive && p.traveled > 8) {
          _v.set(player.pos.x - p.pos.x, player.pos.y + player.eyeHeight - p.pos.y, player.pos.z - p.pos.z);
          const sl = _step.lengthSq() || 1;
          const tt = clamp(_v.dot(_step) / sl, 0, 1);
          _v2.copy(_v).addScaledVector(_step, -tt);
          if (_v2.lengthSq() < 2.0 * 2.0) {
            p.whizzed = true;
            const sp = game.audioSpace(p.pos);
            game.audio.whiz(sp.pan, 0.13);
          }
        }
        p.pos.addScaledVector(p.vel, dt);
        p.traveled += p.speed * dt;
        p.vel.y -= p.gravity * dt;
        p.life -= dt;
        if (p.life <= 0 || p.pos.y < -40) {
          this._killProjectile(p);
          continue;
        }
        this._updateTracer(p);
      }
    }
    if (this.projectiles.length) this.projectiles = this.projectiles.filter((p) => !p.dead);
    if (game.state !== 'playing') return;

    // ---------------- grenades ----------------
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.fuse -= dt;
      g.vel.y -= 14 * dt;
      const nx = g.pos.x + g.vel.x * dt;
      const nz = g.pos.z + g.vel.z * dt;
      const r = world.resolveCircle(nx, nz, 0.09);
      if (Math.abs(r.x - nx) > 0.0005) g.vel.x *= -0.42;
      if (Math.abs(r.z - nz) > 0.0005) g.vel.z *= -0.42;
      g.pos.x = r.x;
      g.pos.z = r.z;
      g.pos.y += g.vel.y * dt;
      const floor = world.heightAt(g.pos.x, g.pos.z) + 0.08;
      if (g.pos.y < floor) {
        g.pos.y = floor;
        if (g.vel.y < 0) g.vel.y *= -0.3;
        g.vel.x *= 0.7;
        g.vel.z *= 0.7;
        if (Math.abs(g.vel.y) < 0.55) g.vel.y = 0;
      }
      g.mesh.position.copy(g.pos);
      g.mesh.rotation.x += g.vel.z * dt * 2.2;
      g.mesh.rotation.z -= g.vel.x * dt * 2.2;
      if (g.fuse <= 0) {
        this._explodeGrenade(g);
        this.scene.remove(g.mesh);
        this.grenades.splice(i, 1);
        if (game.state !== 'playing') return;
      }
    }
  }

  _explodeGrenade(g) {
    const game = this.game;
    const world = this.world;
    const fx = this.fx;
    const center = g.pos.clone();
    center.y = Math.max(center.y, world.heightAt(center.x, center.z) + 0.35);
    fx.explosion(center, 1.05);
    const dP = Math.hypot(game.player.pos.x - center.x, game.player.pos.z - center.z);
    game.audio.explosion(dP);
    game.addShake(clamp(1.1 - dP / 45, 0.08, 1.1));
    let anyHit = false;
    let anyKill = false;
    const R = 9.6;
    for (const e of game.enemies) {
      if (!e.alive) continue;
      _v.set(e.pos.x, e.pos.y + 0.95, e.pos.z);
      const d = _v.distanceTo(center);
      if (d >= R) continue;
      if (d > 1.6 && !world.hasLOS(center, _v)) continue;
      const dmg = 215 * Math.pow(clamp(1 - d / R, 0.08, 1), 0.82);
      const info = { headshot: false, weapon: 'FRAG GRENADE', fromPlayer: true, ally: false, explosive: true, sourcePos: center };
      const res = e.takeDamage(dmg, info);
      anyHit = true;
      if (res.killed) anyKill = true;
    }
    if (anyHit) {
      game.ui.flashHit(anyKill, false);
      game.audio.hitmarker(anyKill, false);
    }
    // self damage
    const p = game.player;
    if (p.alive && dP < 8.6) {
      p.getEyePosition(_v2);
      if (dP < 3.6 || world.hasLOS(center, _v2)) {
        const dmg = 86 * clamp(1 - dP / 9.2, 0.08, 1);
        p.takeDamage(dmg, center, 'explosion');
      }
    }
    const ally = game.ally;
    if (ally && ally.alive && !ally.downed) {
      const dA = Math.hypot(ally.pos.x - center.x, ally.pos.z - center.z);
      if (dA < R) {
        _v2.set(ally.pos.x, ally.pos.y + 1.1, ally.pos.z);
        if (dA < 2.2 || world.hasLOS(center, _v2)) ally.takeDamage(110 * clamp(1 - dA / (R + 1), 0.1, 1), center);
      }
    }
    this.alertEnemiesBySound(center, 120);
  }

  clear() {
    for (const p of this.projectiles) {
      if (p.tracer) {
        this.scene.remove(p.tracer);
        p.tracer.geometry.dispose();
      }
    }
    for (const g of this.grenades) if (this.scene) this.scene.remove(g.mesh);
    this.projectiles = [];
    this.grenades = [];
  }
}
