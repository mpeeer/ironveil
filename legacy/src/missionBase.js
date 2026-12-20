// Shared runtime for story missions: timers, hold-to-interact, objectives, radio.
export class BaseMission {
  constructor(game, def) {
    this.game = game;
    this.def = def;
    this.world = game.world;
    this.player = game.player;
    this.timers = [];
    this.interacts = [];
    this.holdKey = false;
    this.holdTarget = null;
    this.holdProgress = 0;
    this.lastExtra = null;
    this.lastTimerKey = '';
    this.done = false;
    this.phase = 0;
  }

  schedule(delay, fn) {
    this.timers.push({ t: delay, fn });
  }

  radioAfter(delay, speaker, text, duration = 5.5) {
    this.schedule(delay, () => {
      this.game.audio.radio();
      this.game.ui.radio(speaker, text, duration);
    });
  }

  say(speaker, text, duration = 5.2) {
    this.game.audio.radio();
    this.game.ui.radio(speaker, text, duration);
  }

  spawn(def) {
    return this.game.spawnEnemy(def);
  }

  aliveCount() {
    let n = 0;
    for (const e of this.game.enemies) if (e.alive) n++;
    return n;
  }

  addInteract(o) {
    o.active = o.active !== false;
    this.interacts.push(o);
    return o;
  }

  clearInteracts() {
    for (const it of this.interacts) it.active = false;
    this.holdProgress = 0;
    this.holdTarget = null;
    this.game.ui.setInteractPrompt(null, 0);
  }

  marker(x, z, label, kind = 'objective', yOff = 3.4) {
    return { x, z, y: this.world.heightAt(x, z) + yOff, label, kind };
  }

  markerAt(x, y, z, label, kind = 'objective') {
    return { x, y, z, label, kind };
  }

  setObjective(text, idx, markers, extra = '', distPos = null) {
    const dp = distPos || (markers[0] ? { x: markers[0].x, z: markers[0].z } : { x: this.player.pos.x, z: this.player.pos.z });
    this.lastExtra = extra;
    this.game.ui.setObjective({ text, index: idx, total: this.def.objectives.length, extra, markers, distPos: dp });
  }

  setExtra(text) {
    if (text !== this.lastExtra) {
      this.lastExtra = text;
      this.game.ui.setObjectiveExtra(text);
    }
  }

  setTimer(label, seconds, urgent = false) {
    const secs = Math.max(0, Math.ceil(seconds));
    const key = `${label}|${secs}|${urgent}`;
    if (key === this.lastTimerKey) return;
    this.lastTimerKey = key;
    this.game.ui.setTimer(label, secs, urgent);
  }

  clearTimer() {
    if (this.lastTimerKey !== '') {
      this.lastTimerKey = '';
      this.game.ui.setTimer(null, 0, false);
    }
  }

  promptOff() {
    this.game.ui.setInteractPrompt(null, 0);
  }

  onInteractDown() {
    this.holdKey = true;
  }

  onInteractUp() {
    this.holdKey = false;
    this.holdProgress = 0;
  }

  update(dt) {
    if (this.done) return;
    for (const tm of this.timers) tm.t -= dt;
    const due = this.timers.filter((tm) => tm.t <= 0);
    this.timers = this.timers.filter((tm) => tm.t > 0);
    for (const tm of due) {
      if (this.done) return;
      tm.fn();
    }
    if (this.done || !this.player.alive) return;
    this._updateInteract(dt);
    this.tick(dt);
  }

  _updateInteract(dt) {
    let best = null;
    let bestD = 3.0;
    for (const it of this.interacts) {
      if (!it.active) continue;
      const d = Math.hypot(this.player.pos.x - it.x, this.player.pos.z - it.z);
      if (d < bestD) {
        bestD = d;
        best = it;
      }
    }
    const ui = this.game.ui;
    if (!best) {
      this.holdTarget = null;
      this.holdProgress = 0;
      ui.setInteractPrompt(null, 0);
      return;
    }
    if (this.holdTarget !== best) {
      this.holdTarget = best;
      this.holdProgress = 0;
    }
    if (this.holdKey) {
      this.holdProgress += dt;
      if (this.holdProgress >= best.duration) {
        this.holdProgress = 0;
        this.holdTarget = null;
        this.holdKey = false;
        best.active = false;
        ui.setInteractPrompt(null, 0);
        best.onComplete();
        return;
      }
    } else {
      this.holdProgress = 0;
    }
    ui.setInteractPrompt(`HOLD ${best.label}`, this.holdProgress / best.duration);
  }
}
