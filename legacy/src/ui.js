import * as THREE from 'three';
import { clamp, lerp, fmtTime } from './world/util.js';

const $ = (id) => document.getElementById(id);

const KIND_COLORS = {
  objective: '#f0a33b',
  target: '#ff5f47',
  charge: '#ffbf5a',
  lz: '#7bc79a',
  intel: '#7fd2e8',
};

export class HudUI {
  constructor() {
    this.el = {
      hud: $('hud'),
      compass: $('compass-canvas'),
      bearing: $('compass-bearing'),
      objectiveIndex: $('objective-index'),
      objectiveText: $('objective-text'),
      objectiveDist: $('objective-dist'),
      objectiveExtra: $('objective-extra'),
      minimap: $('minimap-canvas'),
      mapGrid: $('map-grid'),
      healthFill: $('health-fill'),
      healthNum: $('health-num'),
      staminaFill: $('stamina-fill'),
      stanceNum: $('stance-num'),
      stancePill: $('stance-pill'),
      allyDot: $('ally-dot'),
      allyStatus: $('ally-status'),
      medCount: $('med-count'),
      fragCount: $('frag-count'),
      weaponName: $('weapon-name'),
      fireMode: $('fire-mode'),
      ammoMag: $('ammo-mag'),
      ammoReserve: $('ammo-reserve'),
      weaponCaliber: $('weapon-caliber'),
      reloadHint: $('reload-hint'),
      slots: Array.from(document.querySelectorAll('#weapon-slots .slot')),
      killfeed: $('killfeed'),
      radioBox: $('radio-box'),
      radioSpeaker: $('radio-speaker'),
      radioText: $('radio-text'),
      interact: $('interact-prompt'),
      interactText: $('interact-text'),
      interactProgress: $('interact-progress'),
      crosshair: $('crosshair'),
      hitmarker: $('hitmarker'),
      timerBox: $('mission-timer'),
      timerValue: $('timer-value'),
      timerLabel: document.querySelector('#mission-timer .timer-label'),
      eventBanner: $('event-banner'),
      eventText: $('event-text'),
      toast: $('toast'),
      reloadRing: $('reload-ring'),
      reloadFill: $('reload-fill'),
      scope: $('scope-overlay'),
      scopeRange: $('scope-range'),
      fxDamage: $('fx-damage'),
      fxLow: $('fx-lowhealth'),
    };
    this.ctxCompass = this.el.compass.getContext('2d');
    this.ctxMap = this.el.minimap.getContext('2d');
    this.objective = null;
    this.markers = [];
    this.markerGroup = null;
    this.scene = null;
    this.markerTex = new Map();
    this.radioQueue = [];
    this.radioCur = null;
    this.radioDelay = 0;
    this.bannerT = 0;
    this.toastT = 0;
    this.damageFlash = 0;
    this.time = 0;
    this.mapT = 0;
    this._bearing = '';
    this._promptKey = '';
    this._markerKey = '';
    this._hitT = 0;
    this._hudClass = '';
    this._lowActive = false;
    this._c = {};
  }

  attachScene(scene) {
    this.scene = scene;
    this.markerGroup = new THREE.Group();
    this.markerGroup.name = 'hud-markers';
    scene.add(this.markerGroup);
    this.markers = [];
  }

  clearMarkers() {
    if (this.markerGroup) {
      for (const m of this.markers) {
        this.markerGroup.remove(m.sprite);
        m.sprite.material.dispose();
      }
    }
    this.markers = [];
  }

  reset() {
    this.clearMarkers();
    this.objective = null;
    this.radioQueue = [];
    this.radioCur = null;
    this.radioDelay = 0;
    this.bannerT = 0;
    this.toastT = 0;
    this.damageFlash = 0;
    this._promptKey = '';
    this._markerKey = '';
    this._hudClass = '';
    this.el.radioBox.classList.add('hidden');
    this.el.eventBanner.classList.add('hidden');
    this.el.toast.classList.add('hidden');
    this.el.timerBox.classList.add('hidden');
    this.el.interact.classList.add('hidden');
    this.el.reloadRing.classList.add('hidden');
    this.el.scope.classList.add('hidden');
    this.el.killfeed.innerHTML = '';
    this.el.hitmarker.className = '';
    this.el.fxDamage.style.opacity = '0';
    this.el.fxLow.classList.remove('active');
    this.el.hud.classList.remove('ads', 'sprinting', 'reloading');
    this.el.objectiveText.textContent = '—';
    this._lowActive = false;
  }

  // =============== OBJECTIVE & MARKERS ===============
  _kindColor(kind) {
    return KIND_COLORS[kind] || KIND_COLORS.objective;
  }

  _markerTexture(kind, label) {
    const key = `${kind}|${label}`;
    if (this.markerTex.has(key)) return this.markerTex.get(key);
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d');
    const col = this._kindColor(kind);
    g.translate(64, 64);
    g.beginPath();
    g.moveTo(0, -48);
    g.lineTo(46, 0);
    g.lineTo(0, 48);
    g.lineTo(-46, 0);
    g.closePath();
    g.fillStyle = 'rgba(6, 10, 11, 0.84)';
    g.fill();
    g.lineWidth = 4.5;
    g.strokeStyle = col;
    g.stroke();
    g.lineWidth = 1.5;
    g.strokeStyle = 'rgba(255,255,255,0.22)';
    g.beginPath();
    g.moveTo(0, -38);
    g.lineTo(36, 0);
    g.lineTo(0, 38);
    g.lineTo(-36, 0);
    g.closePath();
    g.stroke();
    g.fillStyle = '#f7f3e7';
    const size = label.length >= 3 ? 27 : label.length === 2 ? 40 : 52;
    g.font = `700 ${size}px "Barlow Condensed", "Arial Narrow", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(label, 0, label.length >= 3 ? 4 : 3);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    this.markerTex.set(key, tex);
    return tex;
  }

  _buildMarkers(markers) {
    this.clearMarkers();
    if (!this.markerGroup) return;
    for (const m of markers) {
      const mat = new THREE.SpriteMaterial({
        map: this._markerTexture(m.kind || 'objective', m.label || 'OBJ'),
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        sizeAttenuation: true,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(m.x, m.y, m.z);
      sprite.renderOrder = 80;
      const baseScale = m.kind === 'lz' ? 7.4 : m.kind === 'target' ? 6.4 : m.kind === 'intel' ? 5.8 : 5.4;
      sprite.scale.set(baseScale, baseScale, 1);
      this.markerGroup.add(sprite);
      this.markers.push({ ...m, sprite, baseScale });
    }
  }

  setObjective(obj) {
    this.objective = { ...obj };
    this.el.objectiveText.textContent = obj.text;
    this.el.objectiveIndex.textContent = `${String(obj.index + 1).padStart(2, '0')} / ${String(obj.total).padStart(2, '0')}`;
    this.el.objectiveExtra.textContent = obj.extra || '';
    this._buildMarkers(obj.markers || []);
  }

  setObjectiveExtra(text) {
    if (this.objective) this.objective.extra = text;
    this.el.objectiveExtra.textContent = text || '';
  }

  setTimer(label, secs, urgent = false) {
    if (label === null) {
      this.el.timerBox.classList.add('hidden');
      return;
    }
    this.el.timerBox.classList.remove('hidden');
    this.el.timerLabel.textContent = label;
    this.el.timerValue.textContent = fmtTime(secs);
    this.el.timerBox.classList.toggle('urgent', !!urgent);
  }

  // =============== COMMS ===============
  radio(speaker, text, duration = 5.2) {
    const style = speaker === 'MAKO' ? 'mako' : speaker === 'OVERWATCH' ? 'overwatch' : 'enemy';
    this.radioQueue.push({ speaker, text, duration, style });
    if (!this.radioCur && this.radioDelay <= 0) this._nextRadio();
  }

  _nextRadio() {
    if (!this.radioQueue.length) {
      this.radioCur = null;
      this.el.radioBox.classList.add('hidden');
      return;
    }
    const m = this.radioQueue.shift();
    this.radioCur = { ...m, t: m.duration };
    const box = this.el.radioBox;
    box.classList.remove('hidden', 'overwatch', 'mako', 'enemy');
    box.classList.add(m.style);
    this.el.radioSpeaker.textContent = m.speaker;
    this.el.radioText.textContent = m.text;
    box.style.animation = 'none';
    void box.offsetWidth;
    box.style.animation = '';
  }

  banner(text, duration = 2.4) {
    this.el.eventText.textContent = text;
    const b = this.el.eventBanner;
    b.classList.remove('hidden');
    b.style.animation = 'none';
    void b.offsetWidth;
    b.style.animation = '';
    this.bannerT = duration;
  }

  toast(text, duration = 2.2) {
    this.el.toast.textContent = text;
    this.el.toast.classList.remove('hidden');
    this.toastT = duration;
  }

  flashMode(mode) {
    this.toast(`FIRE MODE // ${mode}`);
  }

  // =============== PROMPTS & FEEDBACK ===============
  setInteractPrompt(text, progress = 0) {
    const key = text || '';
    if (key !== this._promptKey) {
      this._promptKey = key;
      if (!text) this.el.interact.classList.add('hidden');
      else {
        this.el.interact.classList.remove('hidden');
        this.el.interactText.textContent = text;
      }
    }
    if (text) this.el.interactProgress.style.width = `${clamp(progress, 0, 1) * 100}%`;
  }

  flashHit(kill = false, head = false) {
    const hm = this.el.hitmarker;
    hm.classList.remove('show', 'kill', 'head');
    void hm.offsetWidth;
    hm.classList.add('show');
    if (kill) hm.classList.add('kill');
    if (head) hm.classList.add('head');
    this._hitT = 0.26;
  }

  addKill(html, big = false) {
    const div = document.createElement('div');
    div.className = 'kf-item' + (big ? ' kf-big' : '');
    div.innerHTML = html;
    this.el.killfeed.appendChild(div);
    while (this.el.killfeed.children.length > 5) this.el.killfeed.removeChild(this.el.killfeed.firstChild);
    setTimeout(() => {
      div.classList.add('fade');
      setTimeout(() => div.remove(), 550);
    }, 4800);
  }

  damageArc(angle) {
    const d = document.createElement('div');
    d.className = 'dmg-arc';
    d.style.transform = `rotate(${angle}rad)`;
    this.el.hud.appendChild(d);
    setTimeout(() => d.remove(), 1150);
  }

  flashDamage(intensity = 1) {
    this.damageFlash = Math.max(this.damageFlash, intensity);
  }

  // =============== FRAME UPDATE ===============
  update(dt, game) {
    this.time += dt;
    if (this.damageFlash > 0) {
      this.damageFlash = Math.max(0, this.damageFlash - dt * 2.2);
      this.el.fxDamage.style.opacity = (this.damageFlash * 0.9).toFixed(2);
    }
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) this.el.eventBanner.classList.add('hidden');
    }
    if (this.toastT > 0) {
      this.toastT -= dt;
      if (this.toastT <= 0) this.el.toast.classList.add('hidden');
    }
    if (this.radioCur) {
      this.radioCur.t -= dt;
      if (this.radioCur.t <= 0) {
        this.radioCur = null;
        this.el.radioBox.classList.add('hidden');
        this.radioDelay = 0.3;
      }
    } else if (this.radioDelay > 0) {
      this.radioDelay -= dt;
      if (this.radioDelay <= 0 && this.radioQueue.length) this._nextRadio();
    } else if (this.radioQueue.length) {
      this._nextRadio();
    }
    for (let i = 0; i < this.markers.length; i++) {
      const m = this.markers[i];
      const s = m.baseScale * (1 + 0.06 * Math.sin(this.time * 4.2 + i * 1.9));
      m.sprite.scale.set(s, s, 1);
    }
    if (game) this.updateHUD(game, dt);
  }

  updateHUD(game, dt) {
    const p = game.player;
    if (!p) return;
    const ally = game.ally;
    const active = p.active();
    const def = active.def;

    // vitals
    const hp = Math.max(0, Math.ceil(p.health));
    if (this._c.hp !== hp) {
      this._c.hp = hp;
      this.el.healthNum.textContent = String(hp);
      this.el.healthFill.style.width = `${clamp(p.health / p.maxHealth, 0, 1) * 100}%`;
      this.el.healthFill.parentElement.classList.toggle('low', p.health <= 32);
    }
    const st = Math.round(p.stamina);
    if (this._c.st !== st) {
      this._c.st = st;
      this.el.staminaFill.style.width = `${st}%`;
      this.el.staminaFill.parentElement.classList.toggle('spent', st < 18);
    }
    if (this._c.stance !== p.stance) {
      this._c.stance = p.stance;
      this.el.stanceNum.textContent = p.stance === 'prone' ? 'PRONE' : p.stance === 'crouch' ? 'CROUCH' : 'STAND';
      this.el.stancePill.textContent = p.stance === 'prone' ? 'PRONE // LOW SILHOUETTE' : p.stance === 'crouch' ? 'CROUCHED // STEADIER AIM' : 'STANDING';
    }
    if (this._c.med !== p.medkits) { this._c.med = p.medkits; this.el.medCount.textContent = String(p.medkits); }
    if (this._c.frag !== p.grenades) { this._c.frag = p.grenades; this.el.fragCount.textContent = String(p.grenades); }
    if (ally) {
      const s = ally.statusText();
      if (this._c.ally !== s) {
        this._c.ally = s;
        this.el.allyStatus.textContent = s;
        const cls = ally.downed ? 'down' : ally.follow ? '' : 'hold';
        this.el.allyStatus.className = cls;
        this.el.allyDot.className = 'mate-dot ' + cls;
      }
    }
    const low = p.alive && p.health > 0 && p.health < 34;
    if (low !== this._lowActive) {
      this._lowActive = low;
      this.el.fxLow.classList.toggle('active', low);
    }

    // weapon
    if (this._c.weapon !== p.current) {
      this._c.weapon = p.current;
      this.el.weaponName.textContent = def.name;
      this.el.weaponCaliber.textContent = def.caliber;
      for (const s of this.el.slots) s.classList.toggle('active', s.dataset.slot === String(p.current));
    }
    if (this._c.mag !== active.mag) {
      this._c.mag = active.mag;
      this.el.ammoMag.textContent = String(active.mag).padStart(2, '0');
      this.el.ammoMag.classList.toggle('low', active.mag <= Math.max(1, Math.floor(def.magSize * 0.25)));
    }
    if (this._c.res !== active.reserve) { this._c.res = active.reserve; this.el.ammoReserve.textContent = String(active.reserve); }
    if (this._c.mode !== active.mode) { this._c.mode = active.mode; this.el.fireMode.textContent = active.mode; }
    const hint = p.reloading ? 'RELOADING' : active.mag === 0 ? (active.reserve > 0 ? '[R] RELOAD' : 'NO AMMO') : active.mag <= Math.floor(def.magSize * 0.25) ? '[R] RELOAD' : 'WEAPON READY';
    if (this._c.hint !== hint) {
      this._c.hint = hint;
      this.el.reloadHint.textContent = hint;
      this.el.reloadHint.classList.toggle('warn', hint === '[R] RELOAD' || hint === 'NO AMMO');
    }
    if (!p.reloading) this.el.reloadRing.classList.add('hidden');
    else {
      this.el.reloadRing.classList.remove('hidden');
      this.el.reloadFill.style.width = `${Math.round(p.reloadProgress * 100)}%`;
    }

    // posture classes & crosshair
    const aiming = p.adsT > 0.55;
    const cls = (aiming ? 'ads ' : '') + (p.sprintT > 0.55 ? 'sprinting ' : '') + (p.reloading ? 'reloading' : '');
    if (cls !== this._hudClass) {
      this._hudClass = cls;
      this.el.hud.classList.remove('ads', 'sprinting', 'reloading');
      if (aiming) this.el.hud.classList.add('ads');
      if (p.sprintT > 0.55) this.el.hud.classList.add('sprinting');
      if (p.reloading) this.el.hud.classList.add('reloading');
    }
    const eased = p.adsT * p.adsT * (3 - 2 * p.adsT);
    let spread = lerp(def.spreadHip, def.spreadAds, eased);
    spread *= p.stance === 'prone' ? 0.55 : p.stance === 'crouch' ? 0.78 : 1;
    spread += p.bloom * (1 - eased * 0.72);
    const speed = Math.hypot(p.vel.x, p.vel.z);
    spread += (speed / 7) * (def.kind === 'pistol' ? 0.014 : 0.009) * (1 - eased * 0.45);
    if (!p.onGround) spread *= 1.9;
    this.el.crosshair.style.setProperty('--gap', `${clamp(4 + spread * 640, 4, 72).toFixed(1)}px`);

    // scope overlay
    const scoped = def.scope && p.adsT > 0.56;
    const scopeHidden = this.el.scope.classList.contains('hidden');
    if (scoped === scopeHidden) {
      this.el.scope.classList.toggle('hidden', !scoped);
      if (scoped) this.el.scopeRange.textContent = 'ZERO 300 M';
    }

    // objective distance
    if (this.objective) {
      const dp = this.objective.distPos;
      const d = Math.hypot(p.pos.x - dp.x, p.pos.z - dp.z);
      const txt = d >= 1000 ? `${(d / 1000).toFixed(1)} KM` : `${Math.round(d)} M`;
      if (this._c.dist !== txt) {
        this._c.dist = txt;
        this.el.objectiveDist.textContent = txt;
      }
      const gx = String(Math.round((p.pos.x + 140) / 4) % 100).padStart(2, '0');
      const gz = String(Math.round((p.pos.z + 140) / 4) % 100).padStart(2, '0');
      const gt = `GRID ${gx}-${gz}`;
      if (this._c.grid !== gt) { this._c.grid = gt; this.el.mapGrid.textContent = gt; }
    }

    this._drawCompass(p.yaw);
    this.mapT -= dt;
    if (this.mapT <= 0) {
      this.mapT = 0.085;
      this._drawMinimap(game);
    }
  }

  _drawCompass(yaw) {
    const ctx = this.ctxCompass;
    const c = this.el.compass;
    const w = c.width;
    const h = c.height;
    ctx.clearRect(0, 0, w, h);
    const bearing = (((-yaw * 180) / Math.PI) % 360 + 360) % 360;
    const pxPerDeg = w / 140;
    const dirs = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    ctx.strokeStyle = 'rgba(233,230,218,0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 43.5);
    ctx.lineTo(w, 43.5);
    ctx.stroke();
    const start = Math.floor((bearing - 72) / 5) * 5;
    for (let deg = start; deg <= bearing + 72; deg += 5) {
      const x = w / 2 + (deg - bearing) * pxPerDeg;
      if (x < -12 || x > w + 12) continue;
      const d = ((deg % 360) + 360) % 360;
      const major = d % 45 === 0;
      const mid = d % 15 === 0;
      ctx.strokeStyle = major ? 'rgba(244,240,228,0.95)' : mid ? 'rgba(244,240,228,0.6)' : 'rgba(244,240,228,0.38)';
      ctx.lineWidth = major ? 1.8 : 1;
      ctx.beginPath();
      ctx.moveTo(x, 42);
      ctx.lineTo(x, 42 - (major ? 11 : mid ? 7 : 4));
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      if (major) {
        ctx.fillStyle = d === 0 ? '#f0a33b' : '#e9e6da';
        ctx.font = '600 15px "Barlow Condensed", sans-serif';
        ctx.fillText(dirs[d] || String(d), x, 28);
      } else if (mid) {
        ctx.fillStyle = 'rgba(200,200,188,0.65)';
        ctx.font = '8px "IBM Plex Mono", monospace';
        ctx.fillText(String(d).padStart(3, '0'), x, 28);
      }
    }
    ctx.fillStyle = '#f0a33b';
    ctx.beginPath();
    ctx.moveTo(w / 2, 44);
    ctx.lineTo(w / 2 - 6, 52);
    ctx.lineTo(w / 2 + 6, 52);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w / 2 - 4, 7);
    ctx.lineTo(w / 2 + 4, 7);
    ctx.closePath();
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(0.1, 'rgba(0,0,0,0)');
    grad.addColorStop(0.9, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
    const bText = String(Math.round(bearing) % 360).padStart(3, '0');
    if (bText !== this._bearing) {
      this._bearing = bText;
      this.el.bearing.textContent = bText;
    }
  }

  _drawMinimap(game) {
    const ctx = this.ctxMap;
    const c = this.el.minimap;
    const S = c.width;
    const p = game.player;
    const world = game.world;
    const R = 58;
    const scale = (S / 2 - 12) / R;
    const X = (x) => S / 2 + (x - p.pos.x) * scale;
    const Y = (z) => S / 2 + (z - p.pos.z) * scale;
    ctx.clearRect(0, 0, S, S);
    ctx.fillStyle = 'rgba(7,13,14,0.92)';
    ctx.fillRect(0, 0, S, S);
    // grid
    ctx.strokeStyle = 'rgba(120,160,150,0.13)';
    ctx.lineWidth = 1.5;
    for (let gx = Math.floor((p.pos.x - R) / 20) * 20; gx <= p.pos.x + R; gx += 20) {
      const x = X(gx);
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, S); ctx.stroke();
    }
    for (let gz = Math.floor((p.pos.z - R) / 20) * 20; gz <= p.pos.z + R; gz += 20) {
      const y = Y(gz);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y); ctx.stroke();
    }
    // range rings
    ctx.strokeStyle = 'rgba(140,180,170,0.16)';
    ctx.lineWidth = 1.5;
    for (const r of [25, 50]) { ctx.beginPath(); ctx.arc(S / 2, S / 2, r * scale, 0, Math.PI * 2); ctx.stroke(); }
    const plan = world.def.plan || {};
    // road
    ctx.strokeStyle = 'rgba(196,184,150,0.34)';
    ctx.lineWidth = 6;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    const rs = world.roadSamples;
    for (let i = 0; i < rs.length; i += 3) {
      const px = X(rs[i].x), py = Y(rs[i].z);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
    // structures
    for (const r of plan.rects || []) {
      const [x, z, w, d, type] = r;
      const rx = X(x - w / 2), ry = Y(z - d / 2);
      const rw = w * scale, rh = d * scale;
      if (type === 'pad') {
        ctx.fillStyle = 'rgba(190,185,170,0.07)';
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeStyle = 'rgba(200,195,180,0.22)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(rx, ry, rw, rh);
      } else {
        ctx.fillStyle = type === 'building' ? 'rgba(240,163,59,0.28)' : type === 'container' ? 'rgba(140,160,170,0.36)' : type === 'vehicle' ? 'rgba(160,170,150,0.36)' : 'rgba(180,180,170,0.3)';
        ctx.strokeStyle = 'rgba(240,235,220,0.58)';
        ctx.lineWidth = 1.5;
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeRect(rx, ry, rw, rh);
      }
    }
    ctx.strokeStyle = 'rgba(220,215,200,0.5)';
    ctx.lineWidth = 3;
    for (const wl of plan.walls || []) {
      ctx.beginPath(); ctx.moveTo(X(wl[0]), Y(wl[1])); ctx.lineTo(X(wl[2]), Y(wl[3])); ctx.stroke();
    }
    for (const ci of plan.circles || []) {
      const [x, z, r, type] = ci;
      const px = X(x), py = Y(z);
      ctx.beginPath();
      ctx.arc(px, py, Math.max(2.5, r * scale), 0, Math.PI * 2);
      if (type === 'lz') {
        ctx.strokeStyle = 'rgba(123,199,154,0.75)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      } else if (type === 'tower') {
        ctx.strokeStyle = 'rgba(220,215,200,0.65)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(px - 5, py - 5); ctx.lineTo(px + 5, py + 5);
        ctx.moveTo(px + 5, py - 5); ctx.lineTo(px - 5, py + 5);
        ctx.stroke();
      } else if (type === 'cover') {
        ctx.fillStyle = 'rgba(200,190,150,0.35)';
        ctx.fill();
      } else if (type === 'target') {
        ctx.strokeStyle = 'rgba(255,95,71,0.55)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
    // hostile blips (only revealed by sound, sight or proximity)
    for (const e of game.enemies) {
      if (!e.alive || e.reveal <= 0) continue;
      const ex = X(e.pos.x), ey = Y(e.pos.z);
      if (ex < 6 || ex > S - 6 || ey < 6 || ey > S - 6) continue;
      ctx.fillStyle = e.elite ? '#ffb347' : '#ff5a45';
      ctx.beginPath();
      ctx.arc(ex, ey, e.elite ? 6.5 : 4.8, 0, Math.PI * 2);
      ctx.fill();
      if (e.elite) {
        ctx.strokeStyle = '#ffd27a';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(ex, ey, 10, 0, Math.PI * 2); ctx.stroke();
      }
    }
    // ally blip
    if (game.ally && game.ally.alive) {
      const a = game.ally;
      ctx.fillStyle = a.downed ? '#e0523f' : '#8fd8ff';
      ctx.beginPath(); ctx.arc(X(a.pos.x), Y(a.pos.z), 4.8, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.65)'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    // bearing cone
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.rotate(-p.yaw);
    ctx.fillStyle = 'rgba(245,240,226,0.065)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 92, -Math.PI / 2 - 0.66, -Math.PI / 2 + 0.66);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // objective markers (clamped to map edge when far away)
    const cx = S / 2, cy = S / 2, maxR = S / 2 - 18;
    for (const m of this.markers) {
      let mx = X(m.x), my = Y(m.z);
      const dx = mx - cx, dy = my - cy;
      const dd = Math.hypot(dx, dy);
      const edge = dd > maxR;
      if (edge) { mx = cx + (dx / dd) * maxR; my = cy + (dy / dd) * maxR; }
      const col = this._kindColor(m.kind);
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(Math.PI / 4);
      const sz = edge ? 5 : 7.5;
      ctx.fillStyle = col;
      ctx.strokeStyle = 'rgba(5,8,9,0.9)';
      ctx.lineWidth = 2.5;
      ctx.fillRect(-sz, -sz, sz * 2, sz * 2);
      ctx.strokeRect(-sz, -sz, sz * 2, sz * 2);
      ctx.restore();
      if (!edge && m.label.length <= 2) {
        ctx.fillStyle = '#0c0d0a';
        ctx.font = 'bold 12px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(m.label, mx, my + 0.5);
      }
    }
    // player arrow
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.rotate(-p.yaw);
    ctx.fillStyle = '#f5f0e2';
    ctx.strokeStyle = 'rgba(5,8,9,0.85)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(9, 10);
    ctx.lineTo(0, 4.5);
    ctx.lineTo(-9, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    // frame + north tag
    ctx.strokeStyle = 'rgba(214,222,214,0.22)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, S - 2, S - 2);
    ctx.fillStyle = 'rgba(240,163,59,0.9)';
    ctx.font = 'bold 16px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('N', S / 2, 6);
  }
}
