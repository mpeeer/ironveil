import * as Tone from 'tone';
import type { Stance, SurfaceKind, Vector3Like } from '../types';

interface FootTone {
  frequency: number;
  thump: number;
}

interface BlastTone {
  refDistance: number;
  rolloffFactor: number;
  maxDistance: number;
  attack: number;
  decay: number;
  release: number;
  noiseVolume: number;
  noiseVelocity: number;
  boomFreq: number;
  boomDuration: number;
  boomVolume: number;
  boomVelocity: number;
  cleanupMs: number;
}

const FOOT_TONES: Record<SurfaceKind, FootTone> = {
  terrain: { frequency: 620, thump: 52 },
  concrete: { frequency: 1350, thump: 68 },
  metal: { frequency: 1900, thump: 84 },
  wood: { frequency: 980, thump: 62 },
  sandbag: { frequency: 500, thump: 44 },
  hesco: { frequency: 540, thump: 46 },
  rock: { frequency: 1500, thump: 70 },
  foliage: { frequency: 700, thump: 40 },
  drum: { frequency: 1750, thump: 82 },
  glass: { frequency: 2400, thump: 92 },
  fabric: { frequency: 420, thump: 30 },
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Procedural sound layer built on Tone.js. No audio files are used.
 * Browsers require a user gesture, so init() is called from Deploy / Resume clicks.
 * The graph is intentionally small: wind bed, footsteps, UI blips, and 3D panned cues.
 */
export type ShotKind = 'rifle' | 'smg' | 'lmg' | 'sniper' | 'pistol';

export class AudioSystem {
  private started = false;
  private starting = false;
  private paused = false;
  private volume = 0.7;

  private master!: Tone.Gain;
  private windGain!: Tone.Gain;
  private footFilter!: Tone.Filter;
  private footNoise!: Tone.NoiseSynth;
  private stepSynth!: Tone.MembraneSynth;
  private uiSynth!: Tone.Synth;
  private shotNoise!: Tone.NoiseSynth;
  private shotSynth!: Tone.MembraneSynth;
  private hitSynth!: Tone.Synth;
  private windLfo!: Tone.LFO;
  private gustLfo!: Tone.LFO;
  private engineOsc!: Tone.Oscillator;
  private engineFilter!: Tone.Filter;
  private engineGain!: Tone.Gain;
  private rotorNoise!: Tone.Noise;
  private rotorFilter!: Tone.Filter;
  private rotorTremolo!: Tone.Tremolo;
  private rotorGain!: Tone.Gain;

  // Monophonic synths need strictly increasing start times. These guards keep
  // rapid events (several hits in one frame, overlapping UI cues) from colliding.
  private uiNext = 0;
  private hitNext = 0;
  private shotNext = 0;

  private uiStart(span: number): number {
    const t = Math.max(Tone.now(), this.uiNext);
    this.uiNext = t + span;
    return t;
  }

  private hitStart(span: number): number {
    const t = Math.max(Tone.now(), this.hitNext);
    this.hitNext = t + span;
    return t;
  }

  private shotStart(span: number): number {
    const now = Tone.now();
    // Drop a deep backlog so sustained automatic fire cannot drift behind the gun.
    const t = this.shotNext > now + 0.25 ? now : Math.max(now, this.shotNext);
    this.shotNext = t + span;
    return t;
  }

  /** Must be called from a user gesture. Safe to call often; only the first call builds the graph. */
  async init(): Promise<void> {
    if (this.started || this.starting) return;
    this.starting = true;
    try {
      await Tone.start();
      if (!this.started) this.buildGraph();
    } catch (error) {
      console.warn('[audio] Web Audio could not start.', error);
    } finally {
      this.starting = false;
    }
  }

  private buildGraph(): void {
    this.master = new Tone.Gain(this.paused ? 0 : this.volume).toDestination();

    // Wind bed: filtered pink noise with two slow LFOs for motion.
    const wind = new Tone.Noise('pink').start();
    const windFilter = new Tone.Filter(520, 'lowpass');
    windFilter.Q.value = 0.5;
    this.windGain = new Tone.Gain(0.055);
    wind.connect(windFilter);
    windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    this.windLfo = new Tone.LFO(0.075, 260, 680).start();
    this.windLfo.connect(windFilter.frequency);
    this.gustLfo = new Tone.LFO(0.13, 0.035, 0.075).start();
    this.gustLfo.connect(this.windGain.gain);

    // Footsteps: a filtered noise scuff plus a low thump.
    this.footFilter = new Tone.Filter(620, 'lowpass');
    this.footFilter.Q.value = 0.7;
    this.footFilter.connect(this.master);
    this.footNoise = new Tone.NoiseSynth().connect(this.footFilter);
    this.footNoise.volume.value = -10;

    this.stepSynth = new Tone.MembraneSynth().connect(this.master);
    this.stepSynth.volume.value = -12;

    this.uiSynth = new Tone.Synth().connect(this.master);
    this.uiSynth.volume.value = -10;

    // Weapons: a filtered noise crack and a low thump. Spatial variants build a
    // short-lived panner graph per shot so distant gunfire has direction.
    this.shotNoise = new Tone.NoiseSynth({
      noise: { type: 'white' },
      envelope: { attack: 0.001, decay: 0.11, sustain: 0, release: 0.01 },
    });
    const shotFilter = new Tone.Filter(720, 'highpass');
    shotFilter.Q.value = 0.6;
    this.shotNoise.connect(shotFilter);
    shotFilter.connect(this.master);
    this.shotNoise.volume.value = -7;

    this.shotSynth = new Tone.MembraneSynth().connect(this.master);
    this.shotSynth.volume.value = -8;

    this.hitSynth = new Tone.Synth({ oscillator: { type: 'triangle' } }).connect(this.master);
    this.hitSynth.volume.value = -9;

    // Vehicle engine: a low sawtooth through a low-pass filter, silent until used.
    this.engineOsc = new Tone.Oscillator(55, 'sawtooth').start();
    this.engineFilter = new Tone.Filter(260, 'lowpass');
    this.engineGain = new Tone.Gain(0);
    this.engineOsc.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);

    // Helicopter rotor: brown noise with a fast tremolo chop, silent until used.
    this.rotorNoise = new Tone.Noise('brown').start();
    this.rotorFilter = new Tone.Filter(340, 'lowpass');
    this.rotorTremolo = new Tone.Tremolo(11, 0.9).start();
    this.rotorGain = new Tone.Gain(0);
    this.rotorNoise.connect(this.rotorFilter);
    this.rotorFilter.connect(this.rotorTremolo);
    this.rotorTremolo.connect(this.rotorGain);
    this.rotorGain.connect(this.master);

    const listener = Tone.getListener();
    listener.upX.value = 0;
    listener.upY.value = 1;
    listener.upZ.value = 0;

    this.started = true;
    this.master.gain.value = this.paused ? 0 : this.volume;
  }

  setVolume(volume: number): void {
    this.volume = clamp(volume, 0, 1);
    if (this.started && !this.paused) this.master.gain.rampTo(this.volume, 0.1);
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (this.started) this.master.gain.rampTo(paused ? 0 : this.volume, 0.08);
  }

  /**
   * Drives the engine / rotor loop. Pass null when the player is on foot.
   * `intensity` is 0..1 (speed or throttle).
   */
  setVehicleAudio(kind: 'ground' | 'heli' | null, intensity = 0): void {
    if (!this.started) return;
    const i = clamp(intensity, 0, 1);
    const t = 0.14;
    if (kind === 'ground') {
      this.engineOsc.frequency.rampTo(46 + i * 115, t);
      this.engineFilter.frequency.rampTo(230 + i * 650, t);
      this.engineGain.gain.rampTo(0.045 + i * 0.055, t);
      this.rotorGain.gain.rampTo(0, t * 1.5);
    } else if (kind === 'heli') {
      this.engineGain.gain.rampTo(0.015, t);
      this.rotorTremolo.frequency.rampTo(9 + i * 4, 0.3);
      this.rotorGain.gain.rampTo(0.085 + i * 0.05, 0.2);
    } else {
      this.engineGain.gain.rampTo(0, 0.22);
      this.rotorGain.gain.rampTo(0, 0.22);
    }
  }

  /** Moves the Web Audio listener with the first-person camera. */
  updateListener(eye: Vector3Like, forward: Vector3Like, up: Vector3Like = { x: 0, y: 1, z: 0 }): void {
    if (!this.started) return;
    const listener = Tone.getListener();
    listener.positionX.value = eye.x;
    listener.positionY.value = eye.y;
    listener.positionZ.value = eye.z;
    listener.forwardX.value = forward.x;
    listener.forwardY.value = forward.y;
    listener.forwardZ.value = forward.z;
    listener.upX.value = up.x;
    listener.upY.value = up.y;
    listener.upZ.value = up.z;
  }

  footstep(intensity: number, stance: Stance, surface: SurfaceKind = 'terrain'): void {
    if (!this.started) return;
    const stanceGain = stance === 'prone' ? 0.22 : stance === 'crouch' ? 0.48 : 1;
    const gain = clamp(intensity * stanceGain, 0.04, 1);
    const tone = FOOT_TONES[surface] ?? FOOT_TONES.terrain;
    const now = Tone.now();

    this.footFilter.frequency.setValueAtTime(tone.frequency, now);
    this.footNoise.triggerAttackRelease(0.06, now, gain);
    if (stance !== 'prone') {
      this.stepSynth.triggerAttackRelease(tone.thump, 0.07, now, clamp(gain * 0.7, 0.05, 1));
    }
  }

  jump(): void {
    if (!this.started) return;
    this.stepSynth.triggerAttackRelease(62, 0.06, Tone.now(), 0.35);
  }

  land(impact: number): void {
    if (!this.started) return;
    const gain = clamp(impact, 0.1, 1);
    const now = Tone.now();
    this.footFilter.frequency.setValueAtTime(480, now);
    this.footNoise.triggerAttackRelease(0.11, now, gain);
    this.stepSynth.triggerAttackRelease(40, 0.16, now, clamp(gain * 0.85, 0.1, 1));
  }

  interactTick(progress: number): void {
    if (!this.started) return;
    const note = 340 + clamp(progress, 0, 1) * 300;
    this.uiSynth.triggerAttackRelease(note, 0.035, this.uiStart(0.05), 0.16);
  }

  interactComplete(): void {
    if (!this.started) return;
    const now = this.uiStart(0.34);
    this.uiSynth.triggerAttackRelease(523.25, 0.07, now, 0.26);
    this.uiSynth.triggerAttackRelease(659.25, 0.07, now + 0.09, 0.26);
    this.uiSynth.triggerAttackRelease(783.99, 0.12, now + 0.18, 0.3);
  }

  interactCancel(): void {
    if (!this.started) return;
    this.uiSynth.triggerAttackRelease(185, 0.12, this.uiStart(0.14), 0.2);
  }

  objectiveCue(): void {
    if (!this.started) return;
    const now = this.uiStart(0.26);
    this.uiSynth.triggerAttackRelease(392, 0.08, now, 0.2);
    this.uiSynth.triggerAttackRelease(587.33, 0.1, now + 0.11, 0.22);
  }

  uiClick(): void {
    if (!this.started) return;
    this.uiSynth.triggerAttackRelease(440, 0.04, this.uiStart(0.05), 0.16);
  }

  /** Fire-selector detent: two short mechanical clicks, pitched by mode position (0 = first). */
  fireSelect(position = 0): void {
    if (!this.started) return;
    const now = this.uiStart(0.09);
    const pitch = 250 + (Math.max(0, Math.floor(position)) % 4) * 65;
    this.uiSynth.triggerAttackRelease(pitch, 0.022, now, 0.22);
    this.uiSynth.triggerAttackRelease(pitch * 1.6, 0.018, now + 0.032, 0.16);
  }

  // -------------------------------------------------------------------------
  // Combat sounds
  // -------------------------------------------------------------------------

  /** Voice profile per weapon so every gun has its own report. */
  private static shotProfile(kind: ShotKind): { decay: number; pitch: number; power: number; interval: number } {
    switch (kind) {
      case 'smg':
        return { decay: 0.06, pitch: 86, power: 0.8, interval: 0.065 };
      case 'lmg':
        return { decay: 0.125, pitch: 56, power: 1.12, interval: 0.07 };
      case 'sniper':
        return { decay: 0.24, pitch: 44, power: 1.25, interval: 0.3 };
      case 'pistol':
        return { decay: 0.06, pitch: 106, power: 0.72, interval: 0.12 };
      default:
        return { decay: 0.09, pitch: 70, power: 1, interval: 0.08 };
    }
  }

  /** First-person gunshot: close, dry and loud. */
  playerShot(kind: ShotKind = 'rifle'): void {
    if (!this.started) return;
    const p = AudioSystem.shotProfile(kind);
    const now = this.shotStart(p.interval);
    this.shotNoise.triggerAttackRelease(p.decay, now, p.power);
    this.shotSynth.triggerAttackRelease(p.pitch, p.decay * 1.2, now, p.power);
    if (kind === 'sniper' || kind === 'lmg') {
      // Heavy guns get a low rolling tail.
      this.shotSynth.triggerAttackRelease(p.pitch * 0.62, p.decay * 1.9, now + 0.05, p.power * 0.7);
    }
  }

  /** Gunfire from another soldier, attenuated and panned in 3D. */
  worldShot(position: Vector3Like, kind: ShotKind = 'rifle'): void {
    if (!this.started) return;
    const p = AudioSystem.shotProfile(kind);
    const panner = new Tone.Panner3D({
      panningModel: 'HRTF',
      distanceModel: 'inverse',
      refDistance: 7,
      rolloffFactor: 1.05,
      maxDistance: 170,
      positionX: position.x,
      positionY: position.y,
      positionZ: position.z,
    }).connect(this.master);

    const noise = new Tone.NoiseSynth({
      noise: { type: 'white' },
      envelope: { attack: 0.001, decay: Math.min(0.2, p.decay * 1.1), sustain: 0, release: 0.01 },
    }).connect(panner);
    noise.volume.value = -4;
    const thump = new Tone.MembraneSynth().connect(panner);
    thump.volume.value = -6;

    const now = Tone.now();
    noise.triggerAttackRelease(Math.min(0.16, p.decay), now, 1);
    thump.triggerAttackRelease(p.pitch * 0.88, Math.min(0.2, p.decay * 1.35), now, 1);

    window.setTimeout(() => {
      noise.dispose();
      thump.dispose();
      panner.dispose();
    }, 1200);
  }

  /**
   * Bullet strike or break on thin cover, panned in 3D: a glass crack that
   * shatters into tinkles, a wood knock and splinter, or a canvas rip.
   */
  thinImpact(position: Vector3Like, material: 'glass' | 'wood' | 'fabric', destroyed = false): void {
    if (!this.started) return;
    const panner = this.pannerAt(position, 5, 1.15, 85);
    const now = Tone.now();
    const extra: Array<{ dispose(): unknown }> = [];

    if (material === 'glass') {
      const filter = new Tone.Filter(2600, 'highpass').connect(panner);
      const noise = new Tone.NoiseSynth({
        noise: { type: 'white' },
        envelope: { attack: 0.001, decay: destroyed ? 0.2 : 0.045, sustain: 0, release: 0.02 },
      }).connect(filter);
      noise.volume.value = destroyed ? -5 : -13;
      noise.triggerAttackRelease(destroyed ? 0.18 : 0.04, now, destroyed ? 1 : 0.7);
      extra.push(noise, filter);
      const tinkles = destroyed ? [2760, 3540, 4310, 5120] : [3600];
      for (let i = 0; i < tinkles.length; i++) {
        const ping = new Tone.Synth({ oscillator: { type: 'triangle' } }).connect(panner);
        ping.volume.value = destroyed ? -12 : -18;
        ping.triggerAttackRelease(tinkles[i], destroyed ? 0.16 : 0.035, now + i * 0.032, 0.5);
        extra.push(ping);
      }
    } else if (material === 'wood') {
      const thump = new Tone.MembraneSynth().connect(panner);
      thump.volume.value = destroyed ? -5 : -11;
      thump.triggerAttackRelease(destroyed ? 132 : 186, destroyed ? 0.16 : 0.07, now, destroyed ? 0.9 : 0.5);
      const filter = new Tone.Filter(1400, 'bandpass').connect(panner);
      const noise = new Tone.NoiseSynth({
        noise: { type: 'brown' },
        envelope: { attack: 0.001, decay: destroyed ? 0.16 : 0.045, sustain: 0, release: 0.02 },
      }).connect(filter);
      noise.volume.value = destroyed ? -8 : -15;
      noise.triggerAttackRelease(destroyed ? 0.14 : 0.04, now, 0.8);
      extra.push(thump, filter, noise);
    } else {
      const filter = new Tone.Filter(900, 'bandpass').connect(panner);
      const noise = new Tone.NoiseSynth({
        noise: { type: 'pink' },
        envelope: { attack: 0.004, decay: destroyed ? 0.24 : 0.06, sustain: 0, release: 0.04 },
      }).connect(filter);
      noise.volume.value = destroyed ? -7 : -14;
      noise.triggerAttackRelease(destroyed ? 0.22 : 0.055, now, 0.8);
      extra.push(filter, noise);
    }

    window.setTimeout(() => {
      for (const node of extra) node.dispose();
      panner.dispose();
    }, 1100);
  }

  /** Confirmation blip when a player round hits a hostile. */
  hitMarker(headshot = false): void {
    if (!this.started) return;
    this.hitSynth.triggerAttackRelease(headshot ? 1900 : 1350, 0.035, this.hitStart(0.05), 0.34);
  }

  /** The player took damage. */
  playerHit(): void {
    if (!this.started) return;
    const now = this.shotStart(0.14);
    this.shotSynth.triggerAttackRelease(52, 0.14, now, 0.85);
    this.shotNoise.triggerAttackRelease(0.05, now, 0.38);
  }

  dryFire(): void {
    if (!this.started) return;
    this.uiSynth.triggerAttackRelease(160, 0.03, this.uiStart(0.05), 0.2);
  }

  reloadStart(): void {
    if (!this.started) return;
    const now = this.uiStart(0.2);
    this.uiSynth.triggerAttackRelease(250, 0.035, now, 0.2);
    this.uiSynth.triggerAttackRelease(190, 0.04, now + 0.14, 0.18);
  }

  reloadEnd(): void {
    if (!this.started) return;
    const now = this.uiStart(0.14);
    this.uiSynth.triggerAttackRelease(430, 0.035, now, 0.24);
    this.uiSynth.triggerAttackRelease(570, 0.045, now + 0.07, 0.26);
  }

  /** Staged reload foley: magazine release, magazine seat, bolt or slide rack. */
  reloadCue(cue: 'mag-out' | 'mag-in' | 'bolt'): void {
    if (!this.started) return;
    if (cue === 'mag-out') {
      const now = this.uiStart(0.16);
      this.uiSynth.triggerAttackRelease(190, 0.03, now, 0.22);
      this.uiSynth.triggerAttackRelease(140, 0.05, now + 0.06, 0.18);
    } else if (cue === 'mag-in') {
      const now = this.uiStart(0.14);
      this.uiSynth.triggerAttackRelease(230, 0.03, now, 0.26);
      this.uiSynth.triggerAttackRelease(340, 0.04, now + 0.05, 0.24);
      this.hitSynth.triggerAttackRelease(980, 0.02, this.hitStart(0.03), 0.12);
    } else {
      const now = this.uiStart(0.18);
      this.uiSynth.triggerAttackRelease(300, 0.03, now, 0.26);
      this.uiSynth.triggerAttackRelease(520, 0.035, now + 0.055, 0.24);
      this.hitSynth.triggerAttackRelease(1420, 0.025, this.hitStart(0.03), 0.14);
    }
  }

  /** Rising two-tone ping when the player finishes an enemy. */
  killConfirm(): void {
    if (!this.started) return;
    const now = this.hitStart(0.16);
    this.hitSynth.triggerAttackRelease(1320, 0.04, now, 0.34);
    this.hitSynth.triggerAttackRelease(1980, 0.07, now + 0.065, 0.36);
  }

  medkit(): void {
    if (!this.started) return;
    const now = this.uiStart(0.22);
    this.uiSynth.triggerAttackRelease(523.25, 0.07, now, 0.2);
    this.uiSynth.triggerAttackRelease(783.99, 0.1, now + 0.09, 0.22);
  }

  /** Radio traffic / contact call-out cue. */
  radioBeep(danger = false): void {
    if (!this.started) return;
    const now = this.hitStart(0.17);
    const base = danger ? 520 : 680;
    this.hitSynth.triggerAttackRelease(base, 0.05, now, 0.18);
    this.hitSynth.triggerAttackRelease(danger ? base * 0.74 : base * 1.18, 0.06, now + 0.085, 0.16);
  }

  /** Short, dry cannon burst for a strafing run. */
  airCannon(): void {
    if (!this.started) return;
    const now = this.shotStart(0.065);
    this.shotNoise.triggerAttackRelease(0.065, now, 0.75);
    this.shotSynth.triggerAttackRelease(62, 0.085, now, 0.7);
  }

  /** Shared HRTF panner routed to the master bus. */
  private pannerAt(position: Vector3Like, refDistance: number, rolloffFactor: number, maxDistance: number): Tone.Panner3D {
    return new Tone.Panner3D({
      panningModel: 'HRTF',
      distanceModel: 'inverse',
      refDistance,
      rolloffFactor,
      maxDistance,
      positionX: position.x,
      positionY: position.y,
      positionZ: position.z,
    }).connect(this.master);
  }

  /** Brown-noise blast with a low membrane thump, shared by explosions and air impacts. */
  private blastAt(position: Vector3Like, tone: BlastTone): void {
    if (!this.started) return;
    const panner = this.pannerAt(position, tone.refDistance, tone.rolloffFactor, tone.maxDistance);
    const noise = new Tone.NoiseSynth({
      noise: { type: 'brown' },
      envelope: { attack: tone.attack, decay: tone.decay, sustain: 0, release: tone.release },
    }).connect(panner);
    noise.volume.value = tone.noiseVolume;
    const boom = new Tone.MembraneSynth().connect(panner);
    boom.volume.value = tone.boomVolume;

    const now = Tone.now();
    noise.triggerAttackRelease(tone.decay, now, tone.noiseVelocity);
    boom.triggerAttackRelease(tone.boomFreq, tone.boomDuration, now, tone.boomVelocity);

    window.setTimeout(() => {
      noise.dispose();
      boom.dispose();
      panner.dispose();
    }, tone.cleanupMs);
  }

  /** Lightweight air-burst crack for a strafing-run impact. */
  airImpact(position: Vector3Like): void {
    this.blastAt(position, {
      refDistance: 12,
      rolloffFactor: 0.85,
      maxDistance: 240,
      attack: 0.002,
      decay: 0.26,
      release: 0.03,
      noiseVolume: -5,
      noiseVelocity: 0.9,
      boomFreq: 46,
      boomDuration: 0.3,
      boomVolume: -5,
      boomVelocity: 0.85,
      cleanupMs: 1300,
    });
  }

  /** Pink-noise whoosh as the attack jet crosses the valley. */
  airFlyby(position: Vector3Like): void {
    if (!this.started) return;
    const panner = this.pannerAt(position, 16, 0.7, 300);
    const filter = new Tone.Filter(900, 'lowpass');
    const noise = new Tone.NoiseSynth({
      noise: { type: 'pink' },
      envelope: { attack: 0.3, decay: 0.85, sustain: 0, release: 0.25 },
    }).connect(filter);
    filter.connect(panner);
    noise.volume.value = -6;
    noise.triggerAttackRelease(1.0, Tone.now(), 0.9);

    window.setTimeout(() => {
      noise.dispose();
      filter.dispose();
      panner.dispose();
    }, 2200);
  }

  explosion(position: Vector3Like): void {
    this.blastAt(position, {
      refDistance: 10,
      rolloffFactor: 0.9,
      maxDistance: 260,
      attack: 0.003,
      decay: 0.55,
      release: 0.05,
      noiseVolume: 2,
      noiseVelocity: 1,
      boomFreq: 34,
      boomDuration: 0.6,
      boomVolume: 0,
      boomVelocity: 1,
      cleanupMs: 1800,
    });
  }

  /**
   * A synthesized world cue routed through Tone.Panner3D (HRTF) and the shared listener.
   * Used for objective hand-offs and danger hand-offs.
   */
  spatialCue(position: Vector3Like, kind: 'objective' | 'danger' = 'objective'): void {
    if (!this.started) return;

    const panner = new Tone.Panner3D({
      panningModel: 'HRTF',
      distanceModel: 'inverse',
      refDistance: 5,
      rolloffFactor: 1.2,
      maxDistance: 90,
      positionX: position.x,
      positionY: position.y,
      positionZ: position.z,
    }).connect(this.master);

    const synth = new Tone.Synth().connect(panner);
    synth.volume.value = -9;

    const now = Tone.now();
    if (kind === 'objective') {
      synth.triggerAttackRelease(659.25, 0.14, now, 0.3);
      synth.triggerAttackRelease(880, 0.22, now + 0.17, 0.3);
    } else {
      synth.triggerAttackRelease(233.08, 0.16, now, 0.35);
      synth.triggerAttackRelease(196, 0.24, now + 0.2, 0.35);
    }

    window.setTimeout(() => {
      synth.dispose();
      panner.dispose();
    }, 1600);
  }
}
