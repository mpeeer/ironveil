import * as THREE from 'three';
import { WEAPONS } from './weapons.js';
import { clamp, lerp } from './world/util.js';

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _tmp = new THREE.Vector3();
const _eye = new THREE.Vector3();

function gauss() {
  // Approximate normal distribution (sum of 6 uniforms, centered).
  return (Math.random() + Math.random() + Math.random() + Math.random() + Math.random() + Math.random() - 3) / 0.7071;
}
const smooth = (t) => t * t * (3 - 2 * t);

export class Player {
  constructor(game) {
    this.game = game;
    this.camera = game.camera;
    this.view = game.weaponView;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.vertVel = 0;
    this.onGround = true;
    this.keys = new Set();
    this.mouse = { left: false, right: false };
    this.yaw = 0;
    this.pitch = 0;
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this.kick = 0;
    this.stance = 'stand';
    this.eyeHeight = 1.66;
    this.stamina = 100;
    this.health = 100;
    this.maxHealth = 100;
    this.medkits = 2;
    this.grenades = 3;
    this.adsT = 0;
    this.sprintT = 0;
    this.bobPhase = 0;
    this.bobAmp = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.swayTX = 0;
    this.swayTY = 0;
    this.moveStrafe = 0;
    this.localStrafe = 0;
    this.weapons = WEAPONS.map((def) => ({ def, mag: def.magSize, reserve: def.reserveMax, mode: def.defaultMode }));
    this.current = 0;
    this.pending = null;
    this.switching = false;
    this.switchTime = 0;
    this.switchLower = 0;
    this.reloading = false;
    this.reloadTimer = 0;
    this.reloadTotal = 1;
    this.reloadProgress = 0;
    this.fireCooldown = 0;
    this.emptyClicked = false;
    this.firedThisPress = false;
    this.bloom = 0;
    this.grenadeCooldown = 0;
    this.alive = true;
    this.sprinting = false;
    this.moving = false;
    this.stepTimer = 0.3;
    this.time = 0;
  }

  active() {
    return this.weapons[this.current];
  }

  spawn(spawnPos, yaw = 0) {
    const w = this.game.world;
    this.pos.set(spawnPos[0], 0, spawnPos[1]);
    const fixed = w.resolveCircle(this.pos.x, this.pos.z, 0.38);
    this.pos.x = fixed.x;
    this.pos.z = fixed.z;
    this.pos.y = w.heightAt(this.pos.x, this.pos.z);
    this.vel.set(0, 0, 0);
    this.vertVel = 0;
    this.onGround = true;
    this.yaw = yaw;
    this.pitch = 0;
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this.kick = 0;
    this.stance = 'stand';
    this.eyeHeight = 1.66;
    this.stamina = 100;
    this.health = this.maxHealth;
    this.medkits = 2;
    this.grenades = 3;
    this.adsT = 0;
    this.sprintT = 0;
    this.bobPhase = 0;
    this.bobAmp = 0;
    this.swayX = this.swayY = this.swayTX = this.swayTY = 0;
    this.moveStrafe = this.localStrafe = 0;
    for (const wstate of this.weapons) {
      wstate.mag = wstate.def.magSize;
      wstate.reserve = wstate.def.reserveMax;
      wstate.mode = wstate.def.defaultMode;
    }
    this.current = 0;
    this.pending = null;
    this.switching = false;
    this.switchLower = 0;
    this.reloading = false;
    this.reloadProgress = 0;
    this.fireCooldown = 0;
    this.emptyClicked = false;
    this.firedThisPress = false;
    this.bloom = 0;
    this.grenadeCooldown = 0;
    this.alive = true;
    this.sprinting = false;
    this.moving = false;
    this.time = 0;
    this.clearInput();
    this.view.setWeapon(0);
    this.camera.fov = this.game.settings.fov;
    this.camera.rotation.order = 'YXZ';
    this.camera.position.set(this.pos.x, this.pos.y + this.eyeHeight, this.pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    this.camera.updateProjectionMatrix();
  }

  clearInput() {
    this.keys.clear();
    this.mouse.left = false;
    this.mouse.right = false;
    this.firedThisPress = false;
  }

  setStance(s) {
    if (!this.alive) return;
    this.stance = s;
    this.game.audio.footstep(s === 'prone' ? 0.2 : 0.35, s === 'prone');
  }

  keyDown(code) {
    if (!this.alive) return;
    if (code === 'Space' || code === 'Tab') {
      // handled via keys; prevent page scroll in main
    }
    this.keys.add(code);
    if (code === 'KeyC') this.setStance(this.stance === 'crouch' ? 'stand' : 'crouch');
    else if (code === 'KeyZ') this.setStance(this.stance === 'prone' ? 'stand' : 'prone');
    else if (code === 'KeyB') this.toggleFireMode();
    else if (code === 'KeyR') this.startReload();
    else if (code === 'Digit1') this.selectWeapon(0);
    else if (code === 'Digit2') this.selectWeapon(1);
    else if (code === 'Digit3') this.selectWeapon(2);
    else if (code === 'KeyQ') this.cycleWeapon(1);
    else if (code === 'KeyG') this.throwGrenade();
    else if (code === 'KeyH') this.useMedkit();
  }

  keyUp(code) {
    this.keys.delete(code);
  }

  setMouse(button, down) {
    if (button === 0) {
      this.mouse.left = down;
      if (down) {
        this.firedThisPress = false;
        this.emptyClicked = false;
      }
    } else if (button === 2) {
      this.mouse.right = down;
    }
  }

  onMouseMove(dx, dy) {
    const s = this.game.settings.sensitivity * 0.0020;
    const inv = this.game.settings.invertY ? -1 : 1;
    this.yaw -= dx * s;
    this.pitch -= dy * s * inv;
    this.pitch = clamp(this.pitch, -1.42, 1.42);
    const adsMul = lerp(1, 0.55, this.adsT);
    this.swayTX = clamp(this.swayTX - dx * 0.018 * adsMul, -1.4, 1.4);
    this.swayTY = clamp(this.swayTY - dy * 0.018 * adsMul, -1.4, 1.4);
  }

  toggleFireMode() {
    const w = this.active();
    if (!w.def.auto) {
      this.game.audio.ui();
      this.game.ui.flashMode(w.def.defaultMode);
      return;
    }
    w.mode = w.mode === 'AUTO' ? 'SEMI' : 'AUTO';
    this.game.audio.beep(760, 0.035, 0.045);
    this.game.ui.flashMode(w.mode);
  }

  selectWeapon(i) {
    if (i === this.current && !this.switching) return;
    if (this.switching) return;
    this.pending = i;
    this.switching = true;
    this.switchTime = 0;
    this.reloading = false;
    this.reloadProgress = 0;
    this.game.audio.noise(0.05, { vol: 0.08, filter: 'highpass', freq: 1600 });
  }

  cycleWeapon(dir = 1) {
    if (this.switching) return;
    const next = (this.current + dir + this.weapons.length) % this.weapons.length;
    this.selectWeapon(next);
  }

  startReload() {
    if (this.reloading || this.switching || !this.alive) return;
    const w = this.active();
    if (w.mag >= w.def.magSize || w.reserve <= 0) {
      this.game.audio.emptyClick();
      return;
    }
    this.reloading = true;
    this.reloadTotal = w.def.reloadTime;
    this.reloadTimer = w.def.reloadTime;
    this.reloadProgress = 0;
    this.game.audio.reload(w.def.reloadTime);
  }

  _finishReload() {
    const w = this.active();
    const need = w.def.magSize - w.mag;
    const take = Math.min(need, w.reserve);
    w.mag += take;
    w.reserve -= take;
    this.reloading = false;
    this.reloadProgress = 0;
  }

  useMedkit() {
    if (!this.alive || this.medkits <= 0 || this.health >= this.maxHealth - 0.5) return;
    this.medkits--;
    this.health = Math.min(this.maxHealth, this.health + 55);
    this.game.audio.pickup();
    this.game.ui.toast('MEDKIT APPLIED // +55 HEALTH');
    this.game.onPlayerHealed();
  }

  throwGrenade() {
    if (!this.alive || this.grenades <= 0 || this.grenadeCooldown > 0) return;
    this.grenades--;
    this.grenadeCooldown = 0.9;
    this.camera.getWorldDirection(_dir);
    _right.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    _tmp.copy(this.camera.position).addScaledVector(_dir, 0.45).addScaledVector(_right, 0.22);
    const v = _dir.clone().multiplyScalar(17.5);
    v.y += 3.1;
    v.addScaledVector(this.vel, 0.5);
    this.game.throwGrenade(_tmp.clone(), v);
    this.game.audio.noise(0.09, { vol: 0.12, filter: 'bandpass', freq: 700, q: 0.9 });
  }

  takeDamage(amount, sourcePos = null, kind = 'bullet') {
    if (!this.alive) return;
    this.health = Math.max(0, this.health - amount);
    this.game.audio.hurt();
    this.game.onPlayerDamaged(sourcePos, amount, this.health);
    if (this.health <= 0) {
      this.alive = false;
      this.game.onPlayerDeath(kind);
    }
  }

  getEyePosition(out = _eye) {
    out.set(this.pos.x, this.pos.y + this.eyeHeight, this.pos.z);
    return out;
  }

  getAimDir(out = _dir) {
    out.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
    return out;
  }

  update(dt) {
    if (!this.alive) return;
    const game = this.game;
    const world = game.world;
    const settings = game.settings;
    this.time += dt;

    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.grenadeCooldown = Math.max(0, this.grenadeCooldown - dt);
    this.bloom = Math.max(0, this.bloom - dt * 0.055);
    this.recoilPitch *= Math.exp(-7.2 * dt);
    this.recoilYaw *= Math.exp(-6.2 * dt);
    this.kick *= Math.exp(-13 * dt);
    this.swayTX *= Math.exp(-8.5 * dt);
    this.swayTY *= Math.exp(-8.5 * dt);
    const swDamp = 1 - Math.exp(-15 * dt);
    this.swayX += (this.swayTX - this.swayX) * swDamp;
    this.swayY += (this.swayTY - this.swayY) * swDamp;

    // weapon switching
    if (this.switching) {
      this.switchTime += dt;
      const pr = clamp(this.switchTime / 0.38, 0, 1);
      this.switchLower = Math.sin(Math.PI * pr);
      if (pr >= 0.5 && this.pending !== null) {
        this.current = this.pending;
        this.pending = null;
        this.view.setWeapon(this.current);
        this.game.audio.noise(0.04, { vol: 0.07, filter: 'highpass', freq: 2000 });
      }
      if (pr >= 1) {
        this.switching = false;
        this.switchLower = 0;
      }
    }

    const active = this.active();
    const def = active.def;

    // reload
    if (this.reloading) {
      this.reloadTimer -= dt;
      this.reloadProgress = clamp(1 - this.reloadTimer / this.reloadTotal, 0, 1);
      if (this.reloadTimer <= 0) this._finishReload();
    }

    // eye height per stance
    const targetEye = this.stance === 'prone' ? 0.6 : this.stance === 'crouch' ? 1.06 : 1.66;
    this.eyeHeight += (targetEye - this.eyeHeight) * (1 - Math.exp(-10 * dt));

    // movement input
    const fwdAxis = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    const rightAxis = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    const inputLen = Math.hypot(fwdAxis, rightAxis);
    const nf = inputLen > 1 ? fwdAxis / inputLen : fwdAxis;
    const nr = inputLen > 1 ? rightAxis / inputLen : rightAxis;
    _fwd.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const shift = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const wantsAds = this.mouse.right && !this.reloading && !this.switching;
    this.sprinting = !!(shift && fwdAxis > 0 && this.stance === 'stand' && this.stamina > 1 && !wantsAds && this.onGround && !this.reloading && !this.switching);
    let speed = this.stance === 'prone' ? 1.15 : this.stance === 'crouch' ? 2.35 : this.sprinting ? 7.0 : 4.55;
    if (wantsAds) speed *= 0.62;
    if (this.reloading) speed *= 0.92;
    const wishX = _fwd.x * nf + _right.x * nr;
    const wishZ = _fwd.z * nf + _right.z * nr;
    const accel = this.onGround ? 13 : 2.5;
    const damp = 1 - Math.exp(-accel * dt);
    this.vel.x += (wishX * speed - this.vel.x) * damp;
    this.vel.z += (wishZ * speed - this.vel.z) * damp;

    // horizontal move + collision
    const nx = this.pos.x + this.vel.x * dt;
    const nz = this.pos.z + this.vel.z * dt;
    const resolved = world.resolveCircle(nx, nz, 0.38);
    this.pos.x = clamp(resolved.x, -138, 138);
    this.pos.z = clamp(resolved.z, -138, 138);

    // jump + vertical
    const ground = world.heightAt(this.pos.x, this.pos.z);
    if (this.onGround && this.keys.has('Space') && this.stance === 'stand' && !this.switching) {
      this.vertVel = 4.3;
      this.onGround = false;
      game.audio.footstep(0.7);
    }
    if (this.onGround) {
      this.pos.y = ground;
      this.vertVel = 0;
    } else {
      this.vertVel -= 13 * dt;
      this.pos.y += this.vertVel * dt;
      if (this.pos.y <= ground) {
        this.pos.y = ground;
        this.onGround = true;
        this.vertVel = 0;
        game.audio.footstep(0.75);
        game.addShake(0.12);
      }
    }

    const currentSpeed = Math.hypot(this.vel.x, this.vel.z);
    const moving = currentSpeed > 0.35 && (Math.abs(fwdAxis) + Math.abs(rightAxis) > 0);
    this.moving = moving;

    // stamina
    if (this.sprinting) this.stamina = Math.max(0, this.stamina - 16 * dt);
    else if (this.stamina < 100) this.stamina = Math.min(100, this.stamina + (moving ? 9.5 : 14) * dt);

    // footsteps
    this.stepTimer -= dt * (moving && this.onGround ? (this.sprinting ? 1.55 : this.stance === 'crouch' ? 0.72 : this.stance === 'prone' ? 0.45 : 1.0) : 0);
    if (this.stepTimer <= 0) {
      this.stepTimer = 0.46;
      if (moving && this.onGround) {
        const inten = this.sprinting ? 1.0 : this.stance === 'crouch' ? 0.3 : this.stance === 'prone' ? 0.12 : 0.58;
        game.audio.footstep(inten, this.stance === 'prone');
      }
    }

    // bob
    const bobTarget = this.onGround && moving ? (this.sprinting ? 1.25 : this.stance === 'stand' ? 0.78 : 0.45) : 0;
    this.bobAmp += (bobTarget - this.bobAmp) * (1 - Math.exp(-10 * dt));
    if (this.onGround && moving) this.bobPhase += dt * (this.sprinting ? 12.4 : this.stance === 'prone' ? 4.6 : 8.2);
    this.localStrafe += (nr - this.localStrafe) * (1 - Math.exp(-8 * dt));

    // ADS + sprint pose
    const adsTarget = wantsAds && !this.sprinting ? 1 : 0;
    this.adsT += (adsTarget - this.adsT) * (1 - Math.exp(-(adsTarget ? 14 : 12) * dt));
    this.adsT = clamp(this.adsT, 0, 1);
    const sprTarget = this.sprinting ? 1 : 0;
    this.sprintT += (sprTarget - this.sprintT) * (1 - Math.exp(-(sprTarget ? 9 : 7) * dt));

    // camera pose
    const eased = smooth(this.adsT);
    const bobY = this.onGround ? Math.abs(Math.sin(this.bobPhase)) * 0.032 * this.bobAmp * (1 - eased * 0.7) : 0;
    const bobX = onGroundSafe(this.onGround) ? Math.cos(this.bobPhase) * 0.017 * this.bobAmp * (1 - eased * 0.75) : 0;
    this.camera.position.set(this.pos.x, this.pos.y + this.eyeHeight + bobY, this.pos.z);
    this.camera.position.x += _right.x * bobX;
    this.camera.position.z += _right.z * bobX;
    const roll = settings.hudMotion ? -this.localStrafe * 0.017 * (1 - eased * 0.6) : 0;
    this.camera.rotation.set(this.pitch + this.recoilPitch, this.yaw + this.recoilYaw, roll, 'YXZ');

    // FOV
    const zoom = lerp(1, def.adsZoom, eased);
    let targetFov = settings.fov * zoom + this.sprintT * 3.5 * (1 - eased);
    targetFov = clamp(targetFov, 20, 112);
    if (Math.abs(this.camera.fov - targetFov) > 0.01) {
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-14 * dt));
      this.camera.updateProjectionMatrix();
    }

    // firing
    const wantsFire = this.mouse.left;
    if (!wantsFire) {
      this.firedThisPress = false;
      this.emptyClicked = false;
    }
    if (wantsFire && !this.reloading && !this.switching && !this.sprinting && !game.inputLocked() && this.fireCooldown <= 0) {
      if (active.mag <= 0) {
        if (!this.emptyClicked) {
          game.audio.emptyClick();
          this.emptyClicked = true;
        }
        this.firedThisPress = true;
      } else if (active.mode === 'AUTO' || !this.firedThisPress) {
        this._fire(active, def, eased);
        this.firedThisPress = true;
      }
    }

    // viewmodel
    this.view.update(dt, {
      weaponIndex: this.current,
      adsT: this.adsT,
      sprintT: this.sprintT,
      bobPhase: this.bobPhase,
      bobAmp: this.bobAmp,
      swayX: this.swayX,
      swayY: this.swayY,
      reloading: this.reloading,
      reloadProgress: this.reloadProgress,
      switchLower: this.switchLower,
      moveStrafe: this.localStrafe,
    });
  }

  _fire(active, def, eased) {
    const game = this.game;
    active.mag--;
    this.fireCooldown = 60 / def.rpm;
    this.bloom = Math.min(0.035, this.bloom + 0.006 + def.spreadHip * 0.06);

    // spread
    let spread = lerp(def.spreadHip, def.spreadAds, eased);
    spread *= this.stance === 'prone' ? 0.55 : this.stance === 'crouch' ? 0.78 : 1;
    spread += this.bloom * (1 - eased * 0.72);
    const speed = Math.hypot(this.vel.x, this.vel.z);
    spread += (speed / 7) * (def.kind === 'pistol' ? 0.014 : 0.009) * (1 - eased * 0.45);
    if (!this.onGround) spread *= 1.9;

    _dir.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
    _right.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    _tmp.set(0, 1, 0).applyQuaternion(this.camera.quaternion);
    _dir.addScaledVector(_right, gauss() * spread).addScaledVector(_tmp, gauss() * spread).normalize();
    const origin = this.camera.position.clone();
    game.firePlayerShot(origin, _dir.clone(), def, active, this);

    // recoil
    const adsMul = lerp(1.15, 0.72, eased);
    const stanceMul = this.stance === 'prone' ? 0.62 : this.stance === 'crouch' ? 0.82 : 1;
    const kp = def.recoilPitch * adsMul * stanceMul * (0.85 + Math.random() * 0.3);
    const ky = def.recoilYaw * adsMul * stanceMul * (Math.random() * 2 - 1);
    this.pitch = clamp(this.pitch + kp * 0.22, -1.42, 1.42);
    this.recoilPitch += kp * 0.78;
    this.yaw += ky * 0.12;
    this.recoilYaw += ky * 0.88;
    this.kick = Math.min(1, this.kick + 0.45);

    this.view.fire(this.current);
    game.audio.gunshot(def.sound, { isPlayer: true });
    game.alertEnemiesBySound(this.pos, 84);
  }
}

function onGroundSafe(v) {
  return v;
}
