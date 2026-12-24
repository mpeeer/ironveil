/**
 * Wounds, bleeding and triage (M2, docs/03 §2).
 *
 * Pure data + state machine: no DOM, no Three.js. Health stays a 0..100 number
 * owned by HealthSystem; this module tracks the six hit zones, their severities,
 * bleed rates, treatment progress and the modifiers they apply.
 */
import woundsData from '../../content/wounds.json';

export type WoundZone = 'head' | 'torso' | 'left_arm' | 'right_arm' | 'left_leg' | 'right_leg';
export type WoundSeverity = 'none' | 'light' | 'serious' | 'critical';
export type TreatmentKind = 'medkit' | 'tourniquet';

export interface ZoneSeverityEffect {
  aim?: number;
  reloadTime?: number;
  move?: number;
  stamina?: number;
  awareness?: number;
  oneHanded?: boolean;
  noSprint?: boolean;
  immobile?: boolean;
  unusable?: boolean;
  unconscious?: boolean;
  dying?: boolean;
}

export interface ZoneConfig {
  label: string;
  vitality: Record<Exclude<WoundSeverity, 'none'>, number>;
  bleedPerMin: Record<Exclude<WoundSeverity, 'none'>, number>;
  effects: Partial<Record<Exclude<WoundSeverity, 'none'>, ZoneSeverityEffect>>;
}

interface WoundsFile {
  zones: Record<WoundZone, ZoneConfig>;
  severityByDamage: Record<Exclude<WoundSeverity, 'none'>, number>;
  treatment: { medkitSec: number; tourniquetSec: number; medkitHeal: number; medkitBlockedZones: WoundZone[] };
  health: { consciousAt: number };
}

const CONFIG = woundsData as unknown as WoundsFile;

export const WOUND_ZONES: readonly WoundZone[] = ['head', 'torso', 'left_arm', 'right_arm', 'left_leg', 'right_leg'];
export const WOUND_CONFIG = CONFIG;

const SEVERITY_RANK: Record<WoundSeverity, number> = { none: 0, light: 1, serious: 2, critical: 3 };
const SEVERITIES: readonly WoundSeverity[] = ['none', 'light', 'serious', 'critical'];

/** Zone roll weights in percent (docs/03 §1.1). The remaining 3% is gear/hands = no wound. */
const ZONE_WEIGHTS: Array<{ zone: WoundZone; weight: number }> = [
  { zone: 'head', weight: 3 },
  { zone: 'torso', weight: 40 },
  { zone: 'left_arm', weight: 12 },
  { zone: 'right_arm', weight: 12 },
  { zone: 'left_leg', weight: 15 },
  { zone: 'right_leg', weight: 15 },
];

export interface WoundState {
  zones: Record<WoundZone, WoundSeverity>;
  bleeding: Record<WoundZone, boolean>;
}

export interface WoundEffects {
  aim: number;
  reloadTime: number;
  move: number;
  stamina: number;
  awareness: number;
  oneHanded: boolean;
  noSprint: boolean;
  immobile: boolean;
  unusable: boolean;
  unconscious: boolean;
  dying: boolean;
}

export interface WoundSaveEntry {
  zone: WoundZone;
  severity: WoundSeverity;
  bleeding: boolean;
}

export interface TreatmentJob {
  zone: WoundZone | null;
  kind: TreatmentKind;
  elapsed: number;
  total: number;
  /** True when the medkit only stops bleeding (head/torso serious+). */
  bleedOnly: boolean;
}

export interface WoundTick {
  /** Health points lost to bleeding this tick. */
  bleed: number;
  /** Set on the tick a treatment completes. */
  completed: { zone: WoundZone | null; kind: TreatmentKind; improved: boolean; stoppedBleed: boolean } | null;
}

export function neutralWoundEffects(): WoundEffects {
  return {
    aim: 1,
    reloadTime: 1,
    move: 1,
    stamina: 1,
    awareness: 1,
    oneHanded: false,
    noSprint: false,
    immobile: false,
    unusable: false,
    unconscious: false,
    dying: false,
  };
}

export function createWoundState(): WoundState {
  return {
    zones: { head: 'none', torso: 'none', left_arm: 'none', right_arm: 'none', left_leg: 'none', right_leg: 'none' },
    bleeding: { head: false, torso: false, left_arm: false, right_arm: false, left_leg: false, right_leg: false },
  };
}

export function cloneWoundState(state: WoundState): WoundState {
  return { zones: { ...state.zones }, bleeding: { ...state.bleeding } };
}

/** Escalates a zone to at least `severity` and starts its bleed. */
export function applyWound(state: WoundState, zone: WoundZone, severity: WoundSeverity): WoundSeverity {
  if (severity === 'none') return state.zones[zone];
  if (SEVERITY_RANK[severity] > SEVERITY_RANK[state.zones[zone]]) state.zones[zone] = severity;
  state.bleeding[zone] = true;
  return state.zones[zone];
}

/** Weighted hit-zone roll. Returns null for the 3% gear/hands result. */
export function rollZone(random: () => number = Math.random): WoundZone | null {
  let roll = random() * 100;
  for (const entry of ZONE_WEIGHTS) {
    roll -= entry.weight;
    if (roll < 0) return entry.zone;
  }
  return null;
}

/** Maps one hit's damage to the wound state it causes. */
export function severityForDamage(damage: number): WoundSeverity {
  if (damage >= CONFIG.severityByDamage.critical) return 'critical';
  if (damage >= CONFIG.severityByDamage.serious) return 'serious';
  if (damage >= CONFIG.severityByDamage.light) return 'light';
  return 'none';
}

export function bleedRatePerMin(state: WoundState): number {
  let rate = 0;
  for (const zone of WOUND_ZONES) {
    if (!state.bleeding[zone]) continue;
    const severity = state.zones[zone];
    if (severity === 'none') continue;
    rate += CONFIG.zones[zone].bleedPerMin[severity];
  }
  return rate;
}

export function woundEffects(state: WoundState): WoundEffects {
  const fx = neutralWoundEffects();
  for (const zone of WOUND_ZONES) {
    const severity = state.zones[zone];
    if (severity === 'none') continue;
    const effect = CONFIG.zones[zone].effects[severity];
    if (!effect) continue;
    if (effect.aim !== undefined) fx.aim *= effect.aim;
    if (effect.reloadTime !== undefined) fx.reloadTime *= effect.reloadTime;
    if (effect.move !== undefined) fx.move *= effect.move;
    if (effect.stamina !== undefined) fx.stamina *= effect.stamina;
    if (effect.awareness !== undefined) fx.awareness *= effect.awareness;
    if (effect.oneHanded) fx.oneHanded = true;
    if (effect.noSprint) fx.noSprint = true;
    if (effect.immobile) fx.immobile = true;
    if (effect.unusable) fx.unusable = true;
    if (effect.unconscious) fx.unconscious = true;
    if (effect.dying) fx.dying = true;
  }
  return fx;
}

export function hasAnyWound(state: WoundState): boolean {
  return WOUND_ZONES.some((zone) => state.zones[zone] !== 'none');
}

export function hasBleeding(state: WoundState): boolean {
  return bleedRatePerMin(state) > 0;
}

/**
 * Triage priority (docs/03 §2.3): uncontrolled torso/limb bleeding first, then
 * critical wounds, then serious wounds that block a role, then light wounds.
 * Returns the zone to treat next, or null when nothing needs care.
 */
export function pickTreatmentZone(state: WoundState): WoundZone | null {
  let best: WoundZone | null = null;
  let bestScore = 0;
  for (const zone of WOUND_ZONES) {
    const severity = state.zones[zone];
    if (severity === 'none') continue;
    let score = SEVERITY_RANK[severity];
    if (state.bleeding[zone]) score += zone === 'torso' || zone === 'left_arm' || zone === 'right_arm' || zone === 'left_leg' || zone === 'right_leg' ? 4 : 2;
    if (severity === 'critical') score += 3;
    if (score > bestScore) {
      bestScore = score;
      best = zone;
    }
  }
  return best;
}

export function medkitBlocked(zone: WoundZone, severity: WoundSeverity): boolean {
  return severity !== 'light' && CONFIG.treatment.medkitBlockedZones.includes(zone);
}

export interface TreatOutcome {
  improved: boolean;
  stoppedBleed: boolean;
}

/**
 * Applies one treatment to a zone. A tourniquet only stops bleeding; a medkit
 * stops bleeding and lowers the wound by one state unless it is a serious head
 * or torso wound (those need an aid station).
 */
export function treatWound(state: WoundState, zone: WoundZone, kind: TreatmentKind): TreatOutcome {
  const severity = state.zones[zone];
  if (severity === 'none') return { improved: false, stoppedBleed: false };
  const stoppedBleed = state.bleeding[zone];
  state.bleeding[zone] = false;
  if (kind === 'tourniquet') return { improved: false, stoppedBleed };
  if (medkitBlocked(zone, severity)) return { improved: false, stoppedBleed };
  const nextIndex = Math.max(0, SEVERITY_RANK[severity] - 1);
  state.zones[zone] = SEVERITIES[nextIndex];
  return { improved: true, stoppedBleed };
}

/** Aid station effect: stops bleeding and lowers every wound by one state. */
export function aidStationTreat(state: WoundState): WoundZone[] {
  const treated: WoundZone[] = [];
  for (const zone of WOUND_ZONES) {
    const severity = state.zones[zone];
    if (severity === 'none' && !state.bleeding[zone]) continue;
    state.bleeding[zone] = false;
    const nextIndex = Math.max(0, SEVERITY_RANK[severity] - 1);
    state.zones[zone] = SEVERITIES[nextIndex];
    treated.push(zone);
  }
  return treated;
}

export function zoneLabel(zone: WoundZone): string {
  return CONFIG.zones[zone].label;
}

export function serializeWounds(state: WoundState): WoundSaveEntry[] {
  const out: WoundSaveEntry[] = [];
  for (const zone of WOUND_ZONES) {
    if (state.zones[zone] === 'none') continue;
    out.push({ zone, severity: state.zones[zone], bleeding: state.bleeding[zone] });
  }
  return out;
}

export function restoreWounds(entries: unknown): WoundState {
  const state = createWoundState();
  if (!Array.isArray(entries)) return state;
  for (const raw of entries) {
    if (typeof raw !== 'object' || raw === null) continue;
    const entry = raw as { zone?: unknown; severity?: unknown; bleeding?: unknown };
    if (typeof entry.zone !== 'string' || !WOUND_ZONES.includes(entry.zone as WoundZone)) continue;
    if (entry.severity !== 'light' && entry.severity !== 'serious' && entry.severity !== 'critical') continue;
    const zone = entry.zone as WoundZone;
    state.zones[zone] = entry.severity;
    state.bleeding[zone] = Boolean(entry.bleeding);
  }
  return state;
}

/**
 * Per-character wound tracker: hit resolution, bleeding tick, treatment job and
 * combined modifiers. Used by the player and by squad soldiers.
 */
export class WoundSystem {
  state: WoundState = createWoundState();
  treatment: TreatmentJob | null = null;

  reset(): void {
    this.state = createWoundState();
    this.treatment = null;
  }

  get effects(): WoundEffects {
    return woundEffects(this.state);
  }

  get bleedPerMin(): number {
    return bleedRatePerMin(this.state);
  }

  get hasWound(): boolean {
    return hasAnyWound(this.state);
  }

  get isBleeding(): boolean {
    return hasBleeding(this.state);
  }

  get treatmentProgress(): number {
    if (!this.treatment || this.treatment.total <= 0) return 0;
    return Math.min(1, this.treatment.elapsed / this.treatment.total);
  }

  /** Resolves a hit into a wound. `zone` can be forced (tests); otherwise rolled. */
  applyHit(damage: number, zone?: WoundZone, random: () => number = Math.random): { zone: WoundZone | null; severity: WoundSeverity } {
    const severity = severityForDamage(damage);
    if (severity === 'none') return { zone: null, severity: 'none' };
    const hitZone = zone ?? rollZone(random);
    if (hitZone) applyWound(this.state, hitZone, severity);
    return { zone: hitZone, severity: hitZone ? severity : 'none' };
  }

  /** Direct wound for scripts and debug hooks. */
  inflict(zone: WoundZone, severity: WoundSeverity): void {
    applyWound(this.state, zone, severity);
  }

  /**
   * Starts treating the highest-priority wound. `durationSec` lets the caller
   * stretch the time for low stamina or suppression.
   */
  beginTreatment(kind: TreatmentKind, zone?: WoundZone, durationSec?: number): TreatmentJob | null {
    if (this.treatment) return null;
    const target = zone ?? pickTreatmentZone(this.state);
    if (!target) return null;
    const severity = this.state.zones[target];
    const base = kind === 'medkit' ? CONFIG.treatment.medkitSec : CONFIG.treatment.tourniquetSec;
    const zoneMult = severity === 'critical' ? 1.3 : severity === 'serious' ? 1.15 : 1;
    const total = Math.max(1, durationSec ?? base * zoneMult);
    this.treatment = {
      zone: target,
      kind,
      elapsed: 0,
      total,
      bleedOnly: kind === 'medkit' && medkitBlocked(target, severity),
    };
    return this.treatment;
  }

  cancelTreatment(): void {
    this.treatment = null;
  }

  /** Advances bleeding and treatment by `dt` seconds. */
  update(dt: number): WoundTick {
    const tick: WoundTick = { bleed: 0, completed: null };
    const rate = this.bleedPerMin;
    if (rate > 0) tick.bleed = (rate / 60) * dt;

    if (this.treatment) {
      this.treatment.elapsed += dt;
      if (this.treatment.elapsed >= this.treatment.total) {
        const job = this.treatment;
        this.treatment = null;
        const zone = job.zone;
        if (zone) {
          const outcome = treatWound(this.state, zone, job.kind);
          tick.completed = { zone, kind: job.kind, improved: outcome.improved, stoppedBleed: outcome.stoppedBleed };
        } else {
          tick.completed = { zone: null, kind: job.kind, improved: false, stoppedBleed: false };
        }
      }
    }
    return tick;
  }

  serialize(): WoundSaveEntry[] {
    return serializeWounds(this.state);
  }

  restore(entries: unknown): void {
    this.state = restoreWounds(entries);
    this.treatment = null;
  }
}
