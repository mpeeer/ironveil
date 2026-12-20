// Synthesized WebAudio sound engine — no external sound files.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class AudioSystem {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.volume = 0.7;
    this.noiseBuf = null;
    this.ambientNodes = [];
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch (e) {
      this.ctx = null;
      return;
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume * 0.9;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 20;
    comp.ratio.value = 5;
    comp.attack.value = 0.003;
    comp.release.value = 0.22;
    this.master.connect(comp);
    comp.connect(this.ctx.destination);
    this._makeNoise();
    this._startAmbient();
  }

  _makeNoise() {
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
  }

  _startAmbient() {
    const ctx = this.ctx;
    const mk = (type, freq, q, gain) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = gain;
      src.connect(f);
      f.connect(g);
      g.connect(this.master);
      src.start(0, Math.random() * 1.5);
      this.ambientNodes.push({ src, g });
    };
    mk('lowpass', 340, 0.5, 0.075);
    mk('bandpass', 760, 0.35, 0.028);
    // slow wind swell
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.09;
    lfoGain.gain.value = 0.02;
    lfo.connect(lfoGain);
    if (this.ambientNodes[0]) lfoGain.connect(this.ambientNodes[0].g.gain);
    lfo.start();
  }

  setVolume(v) {
    this.volume = clamp(v, 0, 1);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.volume * 0.9, this.ctx.currentTime, 0.05);
    }
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  _out(pan) {
    if (pan && this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      p.connect(this.master);
      return p;
    }
    return this.master;
  }

  tone(freq, dur, opts = {}) {
    if (!this.ctx) return;
    const { type = 'sine', vol = 0.15, to = null, delay = 0, pan = 0 } = opts;
    const ctx = this.ctx;
    const t = ctx.currentTime + Math.max(0, delay);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t);
    if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, vol), t + Math.min(0.008, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(this._out(pan));
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  noise(dur, opts = {}) {
    if (!this.ctx || !this.noiseBuf) return;
    const { vol = 0.2, filter = 'bandpass', freq = 1000, to = null, q = 0.8, delay = 0, pan = 0, attack = 0.003 } = opts;
    const ctx = this.ctx;
    const t = ctx.currentTime + Math.max(0, delay);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(Math.max(30, freq), t);
    if (to) f.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, vol), t + Math.min(attack, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this._out(pan));
    src.start(t, Math.random() * 1.6);
    src.stop(t + dur + 0.04);
  }

  gunshot(kind = 'rifle', opts = {}) {
    if (!this.ctx) return;
    const { isPlayer = true, distance = 0, pan = 0 } = opts;
    const atten = isPlayer ? 1 : clamp(1 - distance / 230, 0.05, 1);
    const far = !isPlayer && distance > 45;
    const vol = isPlayer ? 1 : 0.62 * atten;
    if (kind === 'dmr') {
      this.noise(0.06, { vol: 0.55 * vol, filter: 'highpass', freq: 1900, pan });
      this.noise(0.26, { vol: 0.7 * vol, filter: far ? 'lowpass' : 'bandpass', freq: far ? 900 : 700, q: 0.55, pan });
      this.tone(155, 0.2, { type: 'triangle', vol: 0.55 * vol, to: 34, pan });
    } else if (kind === 'pistol') {
      this.noise(0.045, { vol: 0.38 * vol, filter: 'highpass', freq: 2400, pan });
      this.noise(0.1, { vol: 0.46 * vol, filter: far ? 'lowpass' : 'bandpass', freq: far ? 900 : 1500, q: 0.65, pan });
      this.tone(210, 0.09, { type: 'triangle', vol: 0.38 * vol, to: 70, pan });
    } else {
      this.noise(0.035, { vol: 0.46 * vol, filter: 'highpass', freq: 2600, pan });
      this.noise(0.14, { vol: 0.58 * vol, filter: far ? 'lowpass' : 'bandpass', freq: far ? 820 : 1150, q: 0.6, pan });
      this.tone(170, 0.12, { type: 'triangle', vol: 0.5 * vol, to: 46, pan });
    }
  }

  whiz(pan = 0, volume = 0.14) {
    this.noise(0.09, { vol: volume, filter: 'bandpass', freq: 3200, to: 900, q: 2.2, pan, attack: 0.02 });
  }

  footstep(intensity = 0.5, prone = false) {
    if (!this.ctx) return;
    const v = (prone ? 0.035 : 0.07) + intensity * 0.06;
    this.noise(0.09, { vol: v, filter: 'bandpass', freq: 320 + Math.random() * 140, q: 0.7 });
    this.noise(0.04, { vol: v * 0.5, filter: 'highpass', freq: 1800, q: 0.5, delay: 0.012 });
  }

  reload(duration = 2.2) {
    if (!this.ctx) return;
    const d = duration;
    this.noise(0.035, { vol: 0.15, filter: 'highpass', freq: 2000, delay: d * 0.12 });
    this.tone(310, 0.035, { type: 'square', vol: 0.045, delay: d * 0.12 });
    this.noise(0.05, { vol: 0.2, filter: 'highpass', freq: 1500, delay: d * 0.52 });
    this.tone(190, 0.045, { type: 'square', vol: 0.055, delay: d * 0.52 });
    this.noise(0.04, { vol: 0.22, filter: 'highpass', freq: 2400, delay: d * 0.84 });
    this.tone(260, 0.05, { type: 'square', vol: 0.065, delay: d * 0.84 });
    this.noise(0.04, { vol: 0.16, filter: 'highpass', freq: 2800, delay: d * 0.9 });
  }

  emptyClick() {
    this.tone(1400, 0.025, { type: 'square', vol: 0.055 });
    this.noise(0.025, { vol: 0.08, filter: 'highpass', freq: 2500 });
  }

  hitmarker(kill = false, head = false) {
    if (kill) {
      this.tone(700, 0.09, { type: 'triangle', vol: 0.14, to: 420 });
      this.tone(1600, 0.035, { type: 'square', vol: 0.05 });
      if (head) this.tone(2100, 0.09, { type: 'triangle', vol: 0.09, delay: 0.04 });
      this.noise(0.035, { vol: 0.07, filter: 'highpass', freq: 3200 });
    } else {
      this.tone(1050, 0.035, { type: 'triangle', vol: 0.11 });
      this.noise(0.02, { vol: 0.05, filter: 'highpass', freq: 3000 });
    }
  }

  hurt() {
    this.noise(0.11, { vol: 0.26, filter: 'lowpass', freq: 320, q: 0.7 });
    this.tone(95, 0.14, { type: 'sine', vol: 0.24, to: 48 });
  }

  thud(distance = 0, pan = 0) {
    const a = clamp(1 - distance / 90, 0.05, 1);
    this.tone(82, 0.14, { type: 'sine', vol: 0.16 * a, to: 36, pan });
    this.noise(0.12, { vol: 0.1 * a, filter: 'lowpass', freq: 260, pan });
  }

  explosion(distance = 0) {
    if (!this.ctx) return;
    const a = clamp(1 - distance / 260, 0.12, 1);
    this.noise(0.12, { vol: 0.7 * a, filter: 'highpass', freq: 1800 });
    this.noise(1.3, { vol: 0.95 * a, filter: 'lowpass', freq: 520, to: 90, q: 0.6 });
    this.tone(78, 1.15, { type: 'sine', vol: 0.85 * a, to: 24 });
    this.tone(120, 0.35, { type: 'triangle', vol: 0.4 * a, to: 38 });
  }

  beep(freq = 920, dur = 0.06, vol = 0.06, delay = 0) {
    this.tone(freq, dur, { type: 'square', vol, delay });
  }

  radio() {
    this.beep(980, 0.045, 0.045);
    this.beep(1320, 0.055, 0.045, 0.07);
    this.noise(0.12, { vol: 0.045, filter: 'bandpass', freq: 1900, q: 1.2, delay: 0.02 });
  }

  pickup() {
    this.tone(480, 0.1, { type: 'triangle', vol: 0.1, to: 720 });
    this.tone(720, 0.12, { type: 'triangle', vol: 0.08, delay: 0.09, to: 980 });
    this.noise(0.04, { vol: 0.06, filter: 'highpass', freq: 2800 });
  }

  command() {
    this.tone(460, 0.06, { type: 'triangle', vol: 0.08 });
    this.tone(620, 0.08, { type: 'triangle', vol: 0.08, delay: 0.06 });
  }

  ui() {
    this.tone(540, 0.035, { type: 'triangle', vol: 0.05 });
  }

  radioOut() {
    this.noise(0.09, { vol: 0.05, filter: 'bandpass', freq: 1700, q: 1 });
    this.beep(620, 0.04, 0.03, 0.06);
  }
}
