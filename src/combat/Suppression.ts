/**
 * Suppression meter (M2, docs/03 §3). One 0..1 value per soldier. Near misses
 * add a little, bursts (explosions, buddy hit/killed) add more, and the meter
 * decays when the fire stops. Pure logic: no DOM, no Three.js.
 */
import combatData from '../../content/combat.json';

export interface SuppressionEffects {
  /** Meter value 0..1. */
  level: number;
  aim: number;
  move: number;
  reload: number;
  forcedCover: boolean;
}

interface CaliberRule {
  perRound: number;
  maxPerSec: number;
}

interface SuppressionStep {
  at: number;
  aim: number;
  move: number;
  reload: number;
  forcedCover: boolean;
}

interface SuppressionConfig {
  decayPerSec: number;
  nearMissRadiusM: number;
  byCaliber: Record<string, CaliberRule>;
  effects: SuppressionStep[];
  burst: { buddyHit: number; buddyKilled: number; explosionBase: number };
}

const CONFIG = (combatData as unknown as { suppression: SuppressionConfig }).suppression;

export const SUPPRESSION_CONFIG = CONFIG;

export function neutralSuppressionEffects(level = 0): SuppressionEffects {
  return { level, aim: 1, move: 1, reload: 1, forcedCover: false };
}

export function effectsForLevel(level: number): SuppressionEffects {
  const fx = neutralSuppressionEffects(level);
  for (const step of CONFIG.effects) {
    if (level >= step.at) {
      fx.aim = step.aim;
      fx.move = step.move;
      fx.reload = step.reload;
      fx.forcedCover = step.forcedCover;
    }
  }
  return fx;
}

export function caliberRule(caliber: string): CaliberRule {
  return CONFIG.byCaliber[caliber] ?? CONFIG.byCaliber['5.56'] ?? { perRound: 0.07, maxPerSec: 0.6 };
}

export function nearMissRadius(): number {
  return CONFIG.nearMissRadiusM;
}

interface Meter {
  value: number;
  /** Suppression added from rounds in the current one-second window. */
  spent: number;
}

export class SuppressionSystem {
  private readonly meters = new Map<string, Meter>();
  private budgetTimer = 0;

  get decayPerSec(): number {
    return CONFIG.decayPerSec;
  }

  /** Adds a single round's worth of suppression, capped per caliber per second. */
  addRound(id: string, caliber: string): number {
    const rule = caliberRule(caliber);
    const meter = this.ensure(id);
    const room = Math.max(0, rule.maxPerSec - meter.spent);
    if (room <= 0) return meter.value;
    const amount = Math.min(rule.perRound, room);
    meter.spent += amount;
    meter.value = Math.min(1, meter.value + amount);
    return meter.value;
  }

  /** Adds a burst (explosion, buddy hit/killed). */
  burst(id: string, amount: number): number {
    if (amount <= 0) return this.get(id);
    const meter = this.ensure(id);
    meter.value = Math.min(1, meter.value + amount);
    return meter.value;
  }

  get(id: string): number {
    return this.meters.get(id)?.value ?? 0;
  }

  effects(id: string): SuppressionEffects {
    return effectsForLevel(this.get(id));
  }

  isPinned(id: string): boolean {
    return this.effects(id).forcedCover;
  }

  remove(id: string): void {
    this.meters.delete(id);
  }

  clear(): void {
    this.meters.clear();
    this.budgetTimer = 0;
  }

  reset(): void {
    this.clear();
  }

  /** Decays all meters and resets the per-second round budget. */
  update(dt: number): void {
    this.budgetTimer += dt;
    if (this.budgetTimer >= 1) {
      this.budgetTimer %= 1;
      for (const meter of this.meters.values()) meter.spent = 0;
    }
    if (dt <= 0) return;
    const decay = CONFIG.decayPerSec * dt;
    for (const [id, meter] of this.meters) {
      meter.value = Math.max(0, meter.value - decay);
      if (meter.value <= 0 && meter.spent <= 0) this.meters.delete(id);
    }
  }

  private ensure(id: string): Meter {
    let meter = this.meters.get(id);
    if (!meter) {
      meter = { value: 0, spent: 0 };
      this.meters.set(id, meter);
    }
    return meter;
  }
}
