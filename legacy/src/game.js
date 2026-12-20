import * as THREE from 'three';
import { MISSIONS } from './missionDefs.js';
import { World } from './world.js';
import { Player } from './player.js';
import { Enemy } from './ai.js';
import { Ally } from './ally.js';
import { CombatSystem } from './combat.js';
import { Effects } from './effects.js';
import { HudUI } from './ui.js';
import { WeaponView } from './weapons.js';
import { AudioSystem } from './audio.js';
import { createMissionRunner } from './missionRunners.js';
import { MENU_METHODS } from './menus.js';
import { clamp, segSphere, segCylY } from './world/util.js';

const DIFFICULTY = {
  recruit: { enemyDamage: 0.7, enemyAccuracy: 0.72, enemyDetection: 0.85 },
  regular: { enemyDamage: 1.0, enemyAccuracy: 1.0, enemyDetection: 1.0 },
  veteran: { enemyDamage: 1.35, enemyAccuracy: 1.28, enemyDetection: 1.18 },
};

export class Game {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.params = new URLSearchParams(window.location.search);
    this.debugMode = this.params.has('debug');

    this.loadSave();
    this.audio = new AudioSystem();
    this.audio.volume = this.settings.volume;
    this.ui = new HudUI();
    this.weaponView = new WeaponView();
    this.combat = new CombatSystem(this);
    this.segFns = { segSphere, segCylY };

    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.autoClear = false;

    this.scene = null;
    this.camera = null;
    this.world = null;
    this.fx = null;
    this.player = null;
    this.ally = null;
    this.enemies = [];
    this.runner = null;
    this.stats = { kills: 0, headshots: 0, shotsFired: 0, shotsHit: 0, allyKills: 0, time: 0 };
    this.state = 'menu';
    this.screen = 'menu';
    this.currentIndex = 0;
    this.briefIndex = null;
    this.lastResult = null;
    this.settingsReturn = 'menu';
    this.hadLock = false;
    this.shake = 0;
    this.menuT = 0.8;
    this.last = performance.now();
    this.time = 0;
    this._tick = this._tick.bind(this);

    this.bindUI();
    this.loadMenuWorld();
    this.updateMenu();
    this.showScreen('menu');
    this.bindInput();
    window.addEventListener('resize', () => this.onResize());
    this.weaponView.setAspect(window.innerWidth / window.innerHeight);
    window.__IRONVEIL__ = this;
    requestAnimationFrame(this._tick);
  }

  onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h);
    if (this.camera) {
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    this.weaponView.setAspect(w / h);
  }

  cleanupScene() {
    if (this.combat) this.combat.clear();
    if (this.player) this.player.clearInput();
    if (this.world) this.world.dispose();
    if (this.fx) this.fx.dispose();
    this.enemies = [];
    this.ally = null;
    this.runner = null;
  }

  loadMenuWorld() {
    this.cleanupScene();
    const next = this.nextMissionIndex();
    const idx = next === null ? MISSIONS.length - 1 : next;
    const def = MISSIONS[idx];
    this.currentIndex = idx;
    this.scene = new THREE.Scene();
    this.world = new World(this.scene, def);
    this.fx = new Effects(this.scene);
    this.fx.floorYAt = this.world.heightAt;
    this.camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.05, 1000);
    this.renderer.toneMappingExposure = def.env === 'dusk' ? 1.2 : def.env === 'overcast' ? 1.06 : 1.03;
    this.ui.attachScene(this.scene);
    this.ui.reset();
    this.combat.attach(this.scene, this.world, this.fx);
    this.menuT = 0.9;
    this.state = 'menu';
  }

  loadMission(index) {
    this.cleanupScene();
    const def = MISSIONS[index];
    this.currentIndex = index;
    this.scene = new THREE.Scene();
    this.world = new World(this.scene, def);
    this.fx = new Effects(this.scene);
    this.fx.floorYAt = this.world.heightAt;
    this.camera = new THREE.PerspectiveCamera(this.settings.fov, window.innerWidth / window.innerHeight, 0.05, 1000);
    this.camera.rotation.order = 'YXZ';
    this.renderer.toneMappingExposure = def.env === 'dusk' ? 1.2 : def.env === 'overcast' ? 1.06 : 1.03;
    this.weaponView.setAspect(window.innerWidth / window.innerHeight);
    this.ui.attachScene(this.scene);
    this.ui.reset();
    this.enemies = [];
    this.combat.attach(this.scene, this.world, this.fx);

    if (!this.player) this.player = new Player(this);
    this.player.camera = this.camera;
    this.player.view = this.weaponView;
    this.player.game = this;
    const spawnXY = def.insert || def.plan.insert;
    this.player.spawn(spawnXY, def.yaw || 0);

    const yaw = def.yaw || 0;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    this.ally = new Ally(this, spawnXY[0] - fx * 3.2 + rx * 1.9, spawnXY[1] - fz * 3.2 + rz * 1.9);

    this.stats = { kills: 0, headshots: 0, shotsFired: 0, shotsHit: 0, allyKills: 0, time: 0 };
    this.shake = 0;
    this.hadLock = false;
    this.state = 'playing';
    this.runner = createMissionRunner(this, def);
    this.runner.start();
  }

  startMission(index) {
    this.audio.init();
    this.audio.resume();
    this.audio.setVolume(this.settings.volume);
    this.loadMission(index);
    this.dom.hud.classList.remove('hidden');
    this.dom.lockPrompt.classList.add('hidden');
    this.showScreen(null);
    this.last = performance.now();
    this.requestLock();
    if (!this.debugMode) {
      window.setTimeout(() => {
        if (this.state === 'playing' && document.pointerLockElement !== this.canvas) this.dom.lockPrompt.classList.remove('hidden');
      }, 380);
    }
  }

  requestLock() {
    if (this.debugMode || this.state !== 'playing') return;
    try {
      const p = this.canvas.requestPointerLock();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          if (this.state === 'playing') this.dom.lockPrompt.classList.remove('hidden');
        });
      }
    } catch (e) {
      if (this.state === 'playing') this.dom.lockPrompt.classList.remove('hidden');
    }
  }

  pauseGame() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.player.clearInput();
    if (this.runner) this.runner.onInteractUp();
    this.hadLock = false;
    this.dom.lockPrompt.classList.add('hidden');
    this.dom.pauseObjective.textContent = this.ui.objective ? this.ui.objective.text : MISSIONS[this.currentIndex].title;
    this.audio.suspend();
    if (document.pointerLockElement) document.exitPointerLock();
    this.showScreen('pause');
  }

  resumeGame() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.showScreen(null);
    this.audio.resume();
    this.last = performance.now();
    this.requestLock();
    if (!this.debugMode) {
      window.setTimeout(() => {
        if (this.state === 'playing' && document.pointerLockElement !== this.canvas) this.dom.lockPrompt.classList.remove('hidden');
      }, 300);
    }
  }

  bindInput() {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') {
        if (this.state === 'playing') {
          if (document.pointerLockElement) document.exitPointerLock();
          else this.pauseGame();
          return;
        }
        if (this.screen === 'settings') {
          e.preventDefault();
          this.showScreen(this.settingsReturn === 'pause' ? 'pause' : 'menu');
          if (this.settingsReturn !== 'pause') this.updateMenu();
          return;
        }
        if (this.screen === 'pause' && this.state === 'paused') {
          e.preventDefault();
          this.resumeGame();
          return;
        }
        if (this.screen === 'campaign' || this.screen === 'manual') {
          this.showScreen('menu');
          this.updateMenu();
          return;
        }
        if (this.screen === 'briefing') {
          this.renderCampaign();
          this.showScreen('campaign');
          return;
        }
        return;
      }
      if (this.state !== 'playing') return;
      const block = ['Space', 'Tab', 'KeyC', 'KeyZ', 'KeyR', 'KeyB', 'KeyG', 'KeyH', 'KeyQ', 'Digit1', 'Digit2', 'Digit3', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyF', 'ShiftLeft', 'ShiftRight', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
      if (block.includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      if (e.code === 'KeyE') {
        if (this.runner) this.runner.onInteractDown();
        return;
      }
      if (e.code === 'KeyF') {
        if (this.ally && this.ally.alive) {
          const follow = this.ally.setFollow(!this.ally.follow);
          this.audio.command();
          this.ui.toast(follow ? 'MAKO // FOLLOWING YOUR LEAD' : 'MAKO // HOLDING POSITION');
        }
        return;
      }
      if (this.player) this.player.keyDown(e.code);
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'KeyE' && this.runner) this.runner.onInteractUp();
      if (this.player) this.player.keyUp(e.code);
    });

    window.addEventListener('mousedown', (e) => {
      if (this.state !== 'playing') return;
      if (e.target && e.target.closest && e.target.closest('#lock-prompt')) {
        if (!e.target.closest('#btn-lock')) this.requestLock();
        return;
      }
      if (document.pointerLockElement === this.canvas || this.debugMode) {
        if (e.button === 0 || e.button === 2) {
          this.player.setMouse(e.button, true);
          e.preventDefault();
        }
      } else if (e.target === this.canvas) {
        this.requestLock();
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (this.player) this.player.setMouse(e.button, false);
    });
    window.addEventListener('mousemove', (e) => {
      if (this.state === 'playing' && this.player && document.pointerLockElement === this.canvas) {
        this.player.onMouseMove(e.movementX || 0, e.movementY || 0);
      }
    });
    window.addEventListener('wheel', (e) => {
      if (this.state === 'playing' && (document.pointerLockElement === this.canvas || this.debugMode)) {
        this.player.cycleWeapon(e.deltaY > 0 ? 1 : -1);
        e.preventDefault();
      }
    }, { passive: false });
    window.addEventListener('contextmenu', (e) => e.preventDefault());

    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement === this.canvas) {
        this.hadLock = true;
        this.dom.lockPrompt.classList.add('hidden');
      } else {
        const was = this.hadLock;
        this.hadLock = false;
        if (this.state === 'playing' && !this.debugMode) {
          if (was) this.pauseGame();
          else this.dom.lockPrompt.classList.remove('hidden');
        }
      }
    });
    document.addEventListener('pointerlockerror', () => {
      if (this.state === 'playing' && !this.debugMode) this.dom.lockPrompt.classList.remove('hidden');
    });
    window.addEventListener('blur', () => {
      if (this.state === 'playing' && document.pointerLockElement !== this.canvas && !this.debugMode) this.pauseGame();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'playing') this.pauseGame();
    });
  }

  // ============ COMBAT CALLBACKS ============
  getDifficulty() {
    return DIFFICULTY[this.settings.difficulty] || DIFFICULTY.regular;
  }

  inputLocked() {
    return this.state !== 'playing';
  }

  audioSpace(pos) {
    if (!this.player) return { distance: 0, pan: 0 };
    const p = this.player;
    const dx = pos.x - p.pos.x;
    const dz = pos.z - p.pos.z;
    const dist = Math.hypot(dx, dz, pos.y - (p.pos.y + 1.5));
    const yaw = p.yaw;
    const r = dx * Math.cos(yaw) - dz * Math.sin(yaw);
    const pan = dist > 0.01 ? clamp(r / Math.max(dist, 1), -1, 1) * 0.85 : 0;
    return { distance: dist, pan };
  }

  spawnEnemy(def) {
    const e = new Enemy(this, def);
    this.enemies.push(e);
    return e;
  }

  alertNear(pos, radius, targetPos, source) {
    for (const e of this.enemies) {
      if (e === source || !e.alive || e.alerted) continue;
      const dx = e.pos.x - pos.x;
      const dz = e.pos.z - pos.z;
      if (dx * dx + dz * dz < radius * radius) e.alert(targetPos, false);
    }
  }

  firePlayerShot(origin, dir, def, wState, player) {
    this.combat.firePlayerShot(origin, dir, def, wState, player);
  }

  spawnProjectile(opts) {
    this.combat.spawnProjectile(opts);
  }

  throwGrenade(pos, vel) {
    this.combat.throwGrenade(pos, vel);
  }

  alertEnemiesBySound(origin, radius) {
    this.combat.alertEnemiesBySound(origin, radius);
  }

  addShake(v) {
    this.shake = Math.min(1.5, Math.max(this.shake, v));
  }

  onEnemyHit(result, enemy, info) {
    if (info.countAccuracy) this.stats.shotsHit++;
    if (info.fromPlayer) {
      this.ui.flashHit(!!info.killed, !!info.headshot);
      this.audio.hitmarker(!!info.killed, !!info.headshot);
    }
  }

  onEnemyKilled(enemy, info) {
    const fromPlayer = !!info.fromPlayer;
    const byAlly = !!info.ally;
    if (fromPlayer) {
      this.stats.kills++;
      if (info.headshot) this.stats.headshots++;
    } else if (byAlly) {
      this.stats.allyKills++;
    }
    const who = fromPlayer ? 'HUNTER' : byAlly ? 'MAKO' : 'EXPLOSIVE';
    const tag = info.headshot ? ' // HEADSHOT' : info.explosive ? ' // FRAG' : '';
    this.ui.addKill(`<span class="kf-head">${enemy.displayName}</span> — ${info.weapon || 'UNKNOWN'}${tag} <span style="opacity:.55">[${who}]</span>`, enemy.elite);
  }

  onPlayerDamaged(sourcePos, amount) {
    this.ui.flashDamage(Math.min(1, 0.42 + amount / 45));
    this.addShake(0.3);
    if (sourcePos && this.player) {
      const dx = sourcePos.x - this.player.pos.x;
      const dz = sourcePos.z - this.player.pos.z;
      const yaw = this.player.yaw;
      const r = dx * Math.cos(yaw) - dz * Math.sin(yaw);
      const f = -dx * Math.sin(yaw) - dz * Math.cos(yaw);
      this.ui.damageArc(Math.atan2(r, f));
    }
  }

  onPlayerHealed() {
    // reserved for future feedback
  }

  onPlayerDeath() {
    if (this.state !== 'playing') return;
    this.openKia();
  }

  // ============ LOOP ============
  _separateEnemies() {
    const list = this.enemies;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (!b.alive) continue;
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > 1e-6 && d2 < 0.68 * 0.68) {
          const d = Math.sqrt(d2);
          const push = (0.68 - d) * 0.5;
          a.pos.x -= (dx / d) * push;
          a.pos.z -= (dz / d) * push;
          b.pos.x += (dx / d) * push;
          b.pos.z += (dz / d) * push;
        }
      }
    }
    for (const e of list) {
      if (!e.alive) continue;
      const r = this.world.resolveCircle(e.pos.x, e.pos.z, 0.36);
      e.pos.x = r.x;
      e.pos.z = r.z;
      e.pos.y = this.world.heightAt(e.pos.x, e.pos.z);
      e.root.position.copy(e.pos);
    }
  }

  _applyShake(dt) {
    if (this.shake > 0.001) {
      const s = this.shake;
      this.camera.position.x += (Math.random() - 0.5) * s * 0.14;
      this.camera.position.y += (Math.random() - 0.5) * s * 0.12;
      this.camera.rotation.z += (Math.random() - 0.5) * s * 0.035;
      this.camera.rotation.x += (Math.random() - 0.5) * s * 0.02;
      this.shake *= Math.exp(-7 * dt);
      if (this.shake < 0.002) this.shake = 0;
    }
  }

  _tick(now) {
    requestAnimationFrame(this._tick);
    const dt = Math.min(0.05, Math.max(0.0001, (now - this.last) / 1000));
    this.last = now;
    this.time += dt;

    if (this.state === 'playing' && this.player && this.player.alive) {
      this.stats.time += dt;
      this.player.update(dt);
      if (this.player.alive) {
        this.ally.update(dt);
        for (const e of this.enemies) e.update(dt);
        this._separateEnemies();
        this.combat.update(dt);
        if (this.state === 'playing') {
          this.world.update(dt);
          this.fx.update(dt);
          this.runner.update(dt);
        }
        if (this.state === 'playing') {
          this.ui.update(dt, this);
          this._applyShake(dt);
        }
      }
    } else if (this.state === 'menu') {
      this.menuT += dt;
      if (this.world) {
        this.world.update(dt);
        this.fx.update(dt);
        if (this.camera) {
          const a = 0.95 + this.menuT * 0.032;
          const rad = 56 + Math.sin(this.menuT * 0.07) * 3.5;
          const camY = this.world.y0 + 12.5 + Math.sin(this.menuT * 0.1) * 1.1;
          this.camera.position.set(Math.cos(a) * rad, camY, Math.sin(a) * rad * 0.92 + 8);
          this.camera.lookAt(-1, this.world.y0 + 3.2, 2);
        }
      }
    } else {
      // debrief / KIA: let smoke and the fallen tower settle behind the overlay
      if (this.world) this.world.update(dt * 0.6);
      if (this.fx) this.fx.update(dt * 0.6);
    }

    this.render();
  }

  render() {
    this.renderer.clear();
    if (this.scene && this.camera) this.renderer.render(this.scene, this.camera);
    if (this.state === 'playing' && this.player && this.player.alive) {
      this.weaponView.render(this.renderer);
    }
  }
}

Object.assign(Game.prototype, MENU_METHODS);
