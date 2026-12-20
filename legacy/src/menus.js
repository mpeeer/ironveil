import { MISSIONS } from './missionDefs.js';
import { fmtTime, clamp } from './world/util.js';

const $ = (id) => document.getElementById(id);
const DEFAULT_SETTINGS = { sensitivity: 1, fov: 85, volume: 0.7, difficulty: 'regular', invertY: false, hudMotion: true };
const SAVE_KEY = 'ironveil_save_v2';

export const MENU_METHODS = {
  // ============ PERSISTENCE ============
  loadSave() {
    let data = null;
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) data = JSON.parse(raw);
    } catch (e) {
      data = null;
    }
    const completed = Array.isArray(data?.completed) && data.completed.length === MISSIONS.length ? data.completed.map(Boolean) : MISSIONS.map(() => false);
    const records = data && typeof data.records === 'object' && data.records ? data.records : {};
    const settings = { ...DEFAULT_SETTINGS, ...(data && typeof data.settings === 'object' ? data.settings : {}) };
    if (!['recruit', 'regular', 'veteran'].includes(settings.difficulty)) settings.difficulty = 'regular';
    settings.sensitivity = clamp(Number(settings.sensitivity) || 1, 0.2, 3);
    settings.fov = clamp(Number(settings.fov) || 85, 65, 105);
    settings.volume = clamp(Number.isFinite(Number(settings.volume)) ? Number(settings.volume) : 0.7, 0, 1);
    settings.invertY = !!settings.invertY;
    settings.hudMotion = settings.hudMotion !== false;
    this.save = { completed, records, settings };
    this.settings = settings;
  },

  saveGame() {
    try {
      this.save.settings = this.settings;
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.save));
    } catch (e) {
      // Storage can be blocked in private windows; progress simply stays in memory.
    }
  },

  nextMissionIndex() {
    for (let i = 0; i < MISSIONS.length; i++) if (!this.save.completed[i]) return i;
    return null;
  },

  isUnlocked(i) {
    return i === 0 || !!this.save.completed[i - 1] || !!this.save.completed[i];
  },

  // ============ UI BINDING ============
  bindUI() {
    this.dom = {
      screens: Array.from(document.querySelectorAll('.screen')),
      hud: $('hud'),
      lockPrompt: $('lock-prompt'),
      btnLock: $('btn-lock'),
      btnContinue: $('btn-continue'),
      btnContinueLabel: $('btn-continue-label'),
      btnCampaign: $('btn-campaign'),
      btnManual: $('btn-manual'),
      btnSettings: $('btn-settings'),
      recMissions: $('rec-missions'),
      recKills: $('rec-kills'),
      recAccuracy: $('rec-accuracy'),
      recTime: $('rec-time'),
      menuNextCode: $('menu-next-code'),
      menuNextTitle: $('menu-next-title'),
      menuNextDesc: $('menu-next-desc'),
      missionList: $('mission-list'),
      campaignRecord: $('campaign-record'),
      btnResetCampaign: $('btn-reset-campaign'),
      briefOverline: $('brief-overline'),
      briefTitle: $('brief-title'),
      briefLocation: $('brief-location'),
      briefTime: $('brief-time'),
      briefDate: $('brief-date'),
      briefWeather: $('brief-weather'),
      briefSitrep: $('brief-sitrep'),
      briefObjectives: $('brief-objectives'),
      briefMap: $('brief-map'),
      btnBriefDeploy: $('btn-brief-deploy'),
      btnBriefBack: $('btn-brief-back'),
      setSens: $('set-sens'),
      setSensVal: $('set-sens-val'),
      setFov: $('set-fov'),
      setFovVal: $('set-fov-val'),
      setVolume: $('set-volume'),
      setVolumeVal: $('set-volume-val'),
      setDifficulty: Array.from(document.querySelectorAll('#set-difficulty button')),
      setInvert: $('set-invert'),
      setBob: $('set-bob'),
      btnSettingsBack: $('btn-settings-back'),
      pauseObjective: $('pause-objective'),
      btnPauseResume: $('btn-pause-resume'),
      btnPauseRestart: $('btn-pause-restart'),
      btnPauseSettings: $('btn-pause-settings'),
      btnPauseAbort: $('btn-pause-abort'),
      debriefOverline: $('debrief-overline'),
      debriefOpname: $('debrief-opname'),
      debriefKills: $('debrief-kills'),
      debriefHeadshots: $('debrief-headshots'),
      debriefAccuracy: $('debrief-accuracy'),
      debriefTime: $('debrief-time'),
      debriefScore: $('debrief-score'),
      debriefQuote: $('debrief-quote'),
      btnDebriefNext: $('btn-debrief-next'),
      btnDebriefNextLabel: $('btn-debrief-next-label'),
      btnDebriefReplay: $('btn-debrief-replay'),
      btnDebriefMenu: $('btn-debrief-menu'),
      kiaLine: $('kia-line'),
      kiaKills: $('kia-kills'),
      kiaTime: $('kia-time'),
      kiaTip: $('kia-tip'),
      btnKiaRetry: $('btn-kia-retry'),
      btnKiaMenu: $('btn-kia-menu'),
    };
    const d = this.dom;
    const click = (el, fn) => el && el.addEventListener('click', (e) => { this.audio.init(); this.audio.ui(); fn(e); });

    click(d.btnContinue, () => {
      const idx = this.nextMissionIndex();
      if (idx === null) this.openBriefing(MISSIONS.length - 1);
      else this.openBriefing(idx);
    });
    click(d.btnCampaign, () => { this.renderCampaign(); this.showScreen('campaign'); });
    click(d.btnManual, () => this.showScreen('manual'));
    click(d.btnSettings, () => this.openSettings('menu'));
    document.querySelectorAll('[data-back]').forEach((b) => {
      click(b, () => {
        const target = b.dataset.back;
        if (target === 'campaign') { this.renderCampaign(); this.showScreen('campaign'); }
        else { this.showScreen('menu'); this.updateMenu(); }
      });
    });
    d.missionList.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-index]');
      if (!b || b.disabled) return;
      this.audio.init();
      this.audio.ui();
      this.openBriefing(Number(b.dataset.index));
    });
    click(d.btnBriefDeploy, () => { if (this.briefIndex !== null) this.startMission(this.briefIndex); });
    click(d.btnBriefBack, () => { this.renderCampaign(); this.showScreen('campaign'); });
    click(d.btnResetCampaign, () => {
      if (!window.confirm('Reset all campaign progress and records on this browser?')) return;
      this.save.completed = MISSIONS.map(() => false);
      this.save.records = {};
      this.saveGame();
      this.renderCampaign();
      this.updateMenu();
    });

    // settings
    d.setSens.addEventListener('input', () => {
      this.settings.sensitivity = parseFloat(d.setSens.value);
      d.setSensVal.textContent = this.settings.sensitivity.toFixed(2);
      this.saveGame();
    });
    d.setFov.addEventListener('input', () => {
      this.settings.fov = parseFloat(d.setFov.value);
      d.setFovVal.textContent = `${Math.round(this.settings.fov)}°`;
      this.saveGame();
    });
    d.setVolume.addEventListener('input', () => {
      this.settings.volume = parseFloat(d.setVolume.value);
      d.setVolumeVal.textContent = `${Math.round(this.settings.volume * 100)}%`;
      this.audio.setVolume(this.settings.volume);
      this.saveGame();
    });
    d.setDifficulty.forEach((b) => b.addEventListener('click', () => {
      this.settings.difficulty = b.dataset.diff;
      this.syncSettingsUI();
      this.saveGame();
      this.audio.ui();
    }));
    const bindToggle = (el, key) => {
      el.addEventListener('click', () => {
        this.settings[key] = !this.settings[key];
        this.syncSettingsUI();
        this.saveGame();
        this.audio.ui();
      });
    };
    bindToggle(d.setInvert, 'invertY');
    bindToggle(d.setBob, 'hudMotion');
    click(d.btnSettingsBack, () => {
      this.saveGame();
      this.showScreen(this.settingsReturn === 'pause' ? 'pause' : 'menu');
      if (this.settingsReturn !== 'pause') this.updateMenu();
    });

    // pause
    click(d.btnPauseResume, () => this.resumeGame());
    click(d.btnPauseRestart, () => this.startMission(this.currentIndex));
    click(d.btnPauseSettings, () => this.openSettings('pause'));
    click(d.btnPauseAbort, () => this.goToMenu());

    // debrief / kia
    click(d.btnDebriefNext, () => {
      if (this.currentIndex + 1 < MISSIONS.length) this.openBriefing(this.currentIndex + 1);
      else this.goToMenu();
    });
    click(d.btnDebriefReplay, () => this.startMission(this.currentIndex));
    click(d.btnDebriefMenu, () => this.goToMenu());
    click(d.btnKiaRetry, () => this.startMission(this.currentIndex));
    click(d.btnKiaMenu, () => this.goToMenu());
    click(d.btnLock, () => this.requestLock());

    this.syncSettingsUI();
  },

  showScreen(name) {
    for (const s of this.dom.screens) s.classList.toggle('active', s.dataset.screen === name);
    this.screen = name || null;
  },

  syncSettingsUI() {
    const d = this.dom;
    const s = this.settings;
    d.setSens.value = s.sensitivity;
    d.setSensVal.textContent = Number(s.sensitivity).toFixed(2);
    d.setFov.value = s.fov;
    d.setFovVal.textContent = `${Math.round(s.fov)}°`;
    d.setVolume.value = s.volume;
    d.setVolumeVal.textContent = `${Math.round(s.volume * 100)}%`;
    for (const b of d.setDifficulty) b.classList.toggle('active', b.dataset.diff === s.difficulty);
    d.setInvert.classList.toggle('on', !!s.invertY);
    d.setInvert.setAttribute('aria-pressed', String(!!s.invertY));
    d.setInvert.querySelector('span').textContent = s.invertY ? 'ON' : 'OFF';
    d.setBob.classList.toggle('on', !!s.hudMotion);
    d.setBob.setAttribute('aria-pressed', String(!!s.hudMotion));
    d.setBob.querySelector('span').textContent = s.hudMotion ? 'ON' : 'OFF';
  },

  openSettings(returnTo) {
    this.settingsReturn = returnTo;
    this.syncSettingsUI();
    this.showScreen('settings');
  },

  // ============ MENU & CAMPAIGN ============
  updateMenu() {
    const d = this.dom;
    if (!d) return;
    const count = this.save.completed.filter(Boolean).length;
    d.btnContinueLabel.textContent = count === 0 ? 'START CAMPAIGN' : count >= MISSIONS.length ? 'REPLAY CAMPAIGN' : 'CONTINUE CAMPAIGN';
    const nextIdx = this.nextMissionIndex();
    const def = MISSIONS[nextIdx === null ? MISSIONS.length - 1 : nextIdx];
    d.menuNextCode.textContent = `${def.number} // ${def.code}`;
    d.menuNextTitle.textContent = def.title;
    d.menuNextDesc.textContent = def.cardDesc;
    const metas = document.querySelectorAll('.msc-meta span');
    if (metas.length >= 2) {
      metas[0].textContent = def.meta[0];
      metas[1].textContent = `${def.time} LOCAL`;
    }
    const recs = Object.values(this.save.records);
    const kills = recs.reduce((a, r) => a + (r.kills || 0), 0);
    const shots = recs.reduce((a, r) => a + (r.shots || 0), 0);
    const hits = recs.reduce((a, r) => a + (r.hits || 0), 0);
    const time = recs.reduce((a, r) => a + (r.time || 0), 0);
    d.recMissions.textContent = `${count} / ${MISSIONS.length}`;
    d.recKills.textContent = String(kills);
    d.recAccuracy.textContent = shots > 0 ? `${Math.round((hits / shots) * 100)}%` : '—';
    d.recTime.textContent = fmtTime(time);
  },

  renderCampaign() {
    const d = this.dom;
    const nextIdx = this.nextMissionIndex();
    const count = this.save.completed.filter(Boolean).length;
    d.campaignRecord.textContent = `${count} / ${MISSIONS.length} CLEARED`;
    let html = '';
    MISSIONS.forEach((m, i) => {
      const done = !!this.save.completed[i];
      const unlocked = this.isUnlocked(i);
      const status = done ? 'done' : unlocked ? 'active' : 'locked';
      const statusText = done ? 'CLEARED' : unlocked ? 'AVAILABLE' : 'LOCKED';
      const rec = this.save.records[m.id];
      const cls = 'mission-card' + (done ? ' done' : '') + (!unlocked ? ' locked' : '') + (unlocked && !done && nextIdx === i ? ' active-op' : '');
      const clearLine = done && rec
        ? `BEST // ${rec.score} PTS &nbsp;·&nbsp; ${fmtTime(rec.time)} &nbsp;·&nbsp; ${rec.accuracy}% ACC`
        : unlocked ? `${m.meta[1]} &nbsp;·&nbsp; ${m.meta[2]}` : 'COMPLETE THE PRIOR OPERATION TO UNLOCK';
      html += `<article class="${cls}" data-num="${m.number}">
        <div class="mc-top"><span>OP ${m.number} // ${m.code}</span><span class="mc-status ${status}">${statusText}</span></div>
        <div class="mc-title">${m.title}</div>
        <div class="mc-sub">${m.location}</div>
        <p class="mc-desc">${m.cardDesc}</p>
        <div class="mc-meta"><span>${m.meta[0]}</span><span>${m.meta[1]}</span><span>${m.meta[2]}</span></div>
        ${unlocked
          ? `<button class="btn ${done ? '' : 'btn-primary'} mc-btn" data-index="${i}"><span>VIEW BRIEFING</span><span>→</span></button>`
          : `<button class="btn mc-btn" disabled><span>LOCKED</span><span>◈</span></button>`}
        <div class="mc-clear">${clearLine}</div>
      </article>`;
    });
    d.missionList.innerHTML = html;
  },

  openBriefing(index) {
    if (!this.isUnlocked(index)) return;
    const def = MISSIONS[index];
    const d = this.dom;
    this.briefIndex = index;
    d.briefOverline.textContent = `OPERATION ${def.number} // ${def.code}`;
    d.briefTitle.textContent = def.title;
    d.briefLocation.textContent = def.location;
    d.briefTime.textContent = def.time;
    d.briefDate.textContent = def.date;
    d.briefWeather.textContent = def.weather;
    d.briefSitrep.innerHTML = def.sitrep.map((p) => `<p>${p}</p>`).join('');
    d.briefObjectives.innerHTML = def.objectives.map((o) => `<li>${o}</li>`).join('');
    this.drawBriefMap(def.plan);
    this.showScreen('briefing');
  },

  drawBriefMap(plan) {
    const c = this.dom.briefMap;
    const g = c.getContext('2d');
    const W = c.width;
    const H = c.height;
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#091011';
    g.fillRect(0, 0, W, H);
    const xMin = -58, xMax = 58, zMin = -40, zMax = 108;
    const padL = 26, padR = 26, padT = 22, padB = 24;
    const X = (x) => padL + ((x - xMin) / (xMax - xMin)) * (W - padL - padR);
    const Y = (z) => padT + ((z - zMin) / (zMax - zMin)) * (H - padT - padB);
    // terrain grid
    g.strokeStyle = 'rgba(120,160,150,0.085)';
    g.lineWidth = 1;
    for (let x = -50; x <= 50; x += 10) {
      g.beginPath(); g.moveTo(X(x), padT); g.lineTo(X(x), H - padB); g.stroke();
    }
    for (let z = -30; z <= 100; z += 10) {
      g.beginPath(); g.moveTo(padL, Y(z)); g.lineTo(W - padR, Y(z)); g.stroke();
    }
    // fake contour rings for map texture
    for (let i = 0; i < 9; i++) {
      const cx = W * (0.1 + ((i * 0.37) % 0.8));
      const cy = H * (0.12 + ((i * 0.23) % 0.74));
      g.strokeStyle = `rgba(140,175,150,${0.06 + (i % 3) * 0.025})`;
      g.lineWidth = 1.2;
      g.beginPath();
      for (let a = 0; a <= 40; a++) {
        const t = (a / 40) * Math.PI * 2;
        const r = 35 + Math.sin(t * 3 + i) * 12 + Math.sin(t * 5 + i * 2) * 6;
        const px = cx + Math.cos(t) * r * 1.7;
        const py = cy + Math.sin(t) * r;
        if (a === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.stroke();
    }
    // approach route
    if (plan.route) {
      g.strokeStyle = 'rgba(240,163,59,0.72)';
      g.lineWidth = 2;
      g.setLineDash([7, 6]);
      g.beginPath();
      plan.route.forEach((p, i) => { if (i === 0) g.moveTo(X(p[0]), Y(p[1])); else g.lineTo(X(p[0]), Y(p[1])); });
      g.stroke();
      g.setLineDash([]);
    }
    // pad
    for (const r of plan.rects || []) {
      const [x, z, w, d, type] = r;
      const px = X(x - w / 2), py = Y(z - d / 2), pw = X(x + w / 2) - px, ph = Y(z + d / 2) - py;
      if (type === 'pad') {
        g.fillStyle = 'rgba(200,195,180,0.065)';
        g.fillRect(px, py, pw, ph);
        g.strokeStyle = 'rgba(200,195,180,0.3)';
        g.lineWidth = 1.2;
        g.setLineDash([4, 4]);
        g.strokeRect(px, py, pw, ph);
        g.setLineDash([]);
      } else {
        const fill = type === 'building' ? 'rgba(240,163,59,0.3)' : type === 'container' ? 'rgba(140,165,180,0.42)' : type === 'vehicle' ? 'rgba(160,175,150,0.4)' : 'rgba(180,180,170,0.32)';
        g.fillStyle = fill;
        g.fillRect(px, py, pw, ph);
        g.strokeStyle = 'rgba(244,240,228,0.75)';
        g.lineWidth = 1.4;
        g.strokeRect(px, py, pw, ph);
        if (type === 'building') {
          g.strokeStyle = 'rgba(244,240,228,0.2)';
          g.lineWidth = 1;
          g.beginPath(); g.moveTo(px, py); g.lineTo(px + pw, py + ph); g.moveTo(px + pw, py); g.lineTo(px, py + ph); g.stroke();
        }
      }
    }
    // perimeter walls
    g.strokeStyle = 'rgba(220,215,200,0.6)';
    g.lineWidth = 3;
    for (const wl of plan.walls || []) {
      g.beginPath(); g.moveTo(X(wl[0]), Y(wl[1])); g.lineTo(X(wl[2]), Y(wl[3])); g.stroke();
    }
    // circles: towers, LZ, cover, target
    for (const ci of plan.circles || []) {
      const [x, z, r, type] = ci;
      const px = X(x), py = Y(z);
      const rx = Math.max(5, r * 3.7);
      const ry = Math.max(4, r * 2.2);
      g.beginPath();
      g.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      if (type === 'lz') {
        g.fillStyle = 'rgba(123,199,154,0.09)';
        g.fill();
        g.strokeStyle = 'rgba(123,199,154,0.85)';
        g.lineWidth = 2;
        g.stroke();
        g.fillStyle = 'rgba(123,199,154,0.95)';
        g.font = 'bold 10px "IBM Plex Mono", monospace';
        g.textAlign = 'center';
        g.fillText('LZ', px, py + 3.5);
      } else if (type === 'tower') {
        g.strokeStyle = 'rgba(230,225,210,0.8)';
        g.lineWidth = 1.6;
        g.stroke();
        g.beginPath(); g.moveTo(px - 4, py - 4); g.lineTo(px + 4, py + 4); g.moveTo(px + 4, py - 4); g.lineTo(px - 4, py + 4); g.stroke();
      } else if (type === 'cover') {
        g.fillStyle = 'rgba(200,190,150,0.38)';
        g.fill();
      } else if (type === 'target') {
        g.strokeStyle = 'rgba(255,95,71,0.85)';
        g.lineWidth = 1.8;
        g.stroke();
      }
    }
    // labeled points (intel, relay nodes, command)
    g.font = 'bold 9px "IBM Plex Mono", monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const pt of plan.points || []) {
      const px = X(pt[0]), py = Y(pt[1]);
      const label = String(pt[2]);
      const bw = Math.max(15, label.length * 6.5 + 7);
      g.fillStyle = '#f0a33b';
      g.fillRect(px - bw / 2, py - 7.5, bw, 15);
      g.fillStyle = '#11120e';
      g.fillText(label, px, py + 0.5);
    }
    // insertion point
    if (plan.insert) {
      const px = X(plan.insert[0]), py = Y(plan.insert[1]);
      g.fillStyle = '#8fd8ff';
      g.beginPath(); g.arc(px, py, 4.5, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(143,216,255,0.7)';
      g.lineWidth = 1.5;
      g.beginPath(); g.arc(px, py, 9, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#bfe8fb';
      g.font = 'bold 9px "IBM Plex Mono", monospace';
      g.textAlign = 'left';
      g.fillText('INSERT', px + 12, py + 1);
      // north arrow relative to route? keep simple label
    }
    // compass + caption
    g.strokeStyle = '#f0a33b';
    g.fillStyle = '#f0a33b';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(W - 26, 34); g.lineTo(W - 26, 18); g.stroke();
    g.beginPath();
    g.moveTo(W - 26, 16); g.lineTo(W - 30, 23); g.lineTo(W - 22, 23); g.closePath(); g.fill();
    g.font = 'bold 10px "IBM Plex Mono", monospace';
    g.textAlign = 'center';
    g.fillText('N', W - 26, 48);
    g.fillStyle = 'rgba(150,160,155,0.75)';
    g.font = '9px "IBM Plex Mono", monospace';
    g.textAlign = 'left';
    g.fillText('SCHEMATIC // NOT TO SCALE', 14, H - 10);
    g.textAlign = 'right';
    g.fillText('GRID 10M', W - 14, H - 10);
    g.strokeStyle = 'rgba(214,222,214,0.25)';
    g.lineWidth = 1;
    g.strokeRect(0.5, 0.5, W - 1, H - 1);
  },

  // ============ RESULTS ============
  completeMission() {
    if (this.state !== 'playing') return;
    const def = MISSIONS[this.currentIndex];
    const s = this.stats;
    const totalKills = s.kills + s.allyKills;
    const accuracy = s.shotsFired > 0 ? Math.round((s.shotsHit / s.shotsFired) * 100) : 0;
    const time = Math.round(s.time);
    const timeBonus = Math.max(0, 2200 - time * 9);
    const score = Math.round(s.kills * 100 + s.allyKills * 45 + s.headshots * 50 + (accuracy >= 35 ? 250 : 0) + timeBonus);
    const result = { kills: totalKills, headshots: s.headshots, accuracy, time, score, shots: s.shotsFired, hits: s.shotsHit };
    const prev = this.save.records[def.id];
    this.save.completed[this.currentIndex] = true;
    if (!prev || score > (prev.score || 0)) this.save.records[def.id] = result;
    else prev.completed = true;
    this.saveGame();
    this.lastResult = result;
    this.state = 'debrief';
    this.player.clearInput();
    this.hadLock = false;
    if (document.pointerLockElement) document.exitPointerLock();
    this.dom.hud.classList.add('hidden');
    this.dom.lockPrompt.classList.add('hidden');
    this.audio.pickup();
    const d = this.dom;
    d.debriefOverline.textContent = `OPERATION ${def.number} // AFTER-ACTION REPORT`;
    d.debriefOpname.textContent = `${def.code} — ${def.title}`;
    d.debriefKills.textContent = String(result.kills);
    d.debriefHeadshots.textContent = String(result.headshots);
    d.debriefAccuracy.textContent = `${result.accuracy}%`;
    d.debriefTime.textContent = fmtTime(result.time);
    d.debriefScore.textContent = String(result.score);
    d.debriefQuote.textContent = def.debrief.quote;
    const isFinal = this.currentIndex + 1 >= MISSIONS.length;
    d.btnDebriefNextLabel.textContent = isFinal ? 'RETURN TO HQ' : def.debrief.nextLabel;
    d.btnDebriefMenu.classList.toggle('hidden', isFinal);
    this.showScreen('debrief');
  },

  openKia() {
    const def = MISSIONS[this.currentIndex];
    this.state = 'kia';
    this.player.clearInput();
    this.hadLock = false;
    if (document.pointerLockElement) document.exitPointerLock();
    this.dom.hud.classList.add('hidden');
    this.dom.lockPrompt.classList.add('hidden');
    const totalKills = this.stats.kills + this.stats.allyKills;
    this.dom.kiaLine.textContent = def.kiaLine;
    this.dom.kiaKills.textContent = String(totalKills);
    this.dom.kiaTime.textContent = fmtTime(this.stats.time);
    this.dom.kiaTip.textContent = def.kiaTip;
    this.audio.radioOut();
    this.showScreen('kia');
  },

  goToMenu() {
    this.hadLock = false;
    if (document.pointerLockElement) document.exitPointerLock();
    this.state = 'menu';
    if (this.player) this.player.clearInput();
    this.dom.hud.classList.add('hidden');
    this.dom.lockPrompt.classList.add('hidden');
    this.loadMenuWorld();
    this.updateMenu();
    this.showScreen('menu');
    this.audio.resume();
  },
};
