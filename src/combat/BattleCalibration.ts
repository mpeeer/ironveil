import type { BattleForce, BattleResult } from '../campaign/CampaignDirector';
import { resolveBattle } from '../campaign/CampaignDirector';

/**
 * Live vs Abstract battle calibration (milestone M5, docs/03 §8).
 *
 * Pure logic: no Three.js or DOM. The Live model runs individual soldiers with
 * the same firing rules as the Live enemy AI (bursts of 2-4 rounds, ~0.13 s
 * between rounds, 30-round magazine, 2.3 s reload, hit chance 0.44 scaled by
 * range to 88 m, suppression aim penalties from content/combat.json, hits of
 * 8-13 damage, 100 health). The Abstract model is CampaignDirector.resolveBattle.
 * The debug command uses these functions to compare casualties and tune `k`.
 */

export interface LiveBattleOptions {
  seed?: number;
  /** Simulation step in seconds. */
  dtSec?: number;
  /** Maximum battle time in seconds. */
  maxSec?: number;
  /** Engagement range in metres. */
  distanceM?: number;
}

export interface LiveBattleResult {
  attackerLeft: number;
  defenderLeft: number;
  attackerLoss: number;
  defenderLoss: number;
  /** Battle time in hours (same unit as the abstract model). */
  hours: number;
  winner: 'attacker' | 'defender' | 'stalemate';
}

export interface CalibrationInput {
  attacker: BattleForce;
  defender: BattleForce;
  k: number;
  /** Seconds per abstract step. */
  stepHours?: number;
  maxHours?: number;
  liveSeeds?: number;
  liveOptions?: LiveBattleOptions;
  tolerancePct?: number;
}

export interface CalibrationResult {
  k: number;
  live: { attackerLoss: number; defenderLoss: number; totalLoss: number; hours: number };
  abstract: { attackerLoss: number; defenderLoss: number; totalLoss: number; hours: number; winner: BattleResult['winner'] };
  /** Absolute difference of total casualties as a percent of the Live value. */
  casualtyDiffPct: number;
  attackerLossDiffPct: number;
  defenderLossDiffPct: number;
  hoursDiffPct: number;
  tolerancePct: number;
  withinTolerance: boolean;
  seeds: number;
}

const LIVE = {
  baseAcc: 0.44,
  rangeM: 88,
  minAcc: 0.16,
  maxAcc: 0.62,
  burstMin: 2,
  burstMax: 4,
  shotIntervalSec: 0.11,
  shotJitterSec: 0.035,
  magazineRounds: 30,
  magazines: 12,
  reloadSec: 2.3,
  hitDamageMin: 8,
  hitDamageMax: 5,
  health: 100,
  nearMissSuppress: 0.07,
  hitSuppress: 0.15,
  suppressDecayPerSec: 0.08,
  /** Target cover and movement expose only part of the body (live AI uses cover). */
  coverExposure: 0.7,
  /** Seconds before a soldier joins the fight (weapon raise, target acquisition). */
  engageDelayMinSec: 1.5,
  engageDelayMaxSec: 4,
} as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Deterministic PRNG (mulberry32). */
function makeRandom(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface LiveSoldier {
  hp: number;
  maxHp: number;
  suppress: number;
  burstLeft: number;
  fireTimer: number;
  rounds: number;
  magazinesLeft: number;
  reloadTimer: number;
  engageTimer: number;
  alive: boolean;
}

interface LiveSide {
  soldiers: LiveSoldier[];
  quality: number;
  morale: number;
  terrain: number;
  ammoFrac: number;
}

function suppressionAim(suppress: number): number {
  if (suppress >= 0.85) return 0.45;
  if (suppress >= 0.6) return 0.7;
  if (suppress >= 0.3) return 0.9;
  return 1;
}

function suppressionReload(suppress: number): number {
  if (suppress >= 0.85) return 1.3;
  if (suppress >= 0.6) return 1.2;
  return 1;
}

function makeSide(force: BattleForce, random: () => number): LiveSide {
  const count = Math.max(0, Math.round(force.troops));
  const maxHp = LIVE.health * clamp(0.5 + 0.5 * clamp(force.medFrac, 0, 1), 0.5, 1.2);
  const magazinesLeft = Math.max(0, Math.round(LIVE.magazines * clamp(force.ammoFrac, 0, 1)));
  const soldiers: LiveSoldier[] = [];
  for (let i = 0; i < count; i++) {
    soldiers.push({
      hp: maxHp,
      maxHp,
      suppress: 0,
      burstLeft: 0,
      fireTimer: 0,
      rounds: magazinesLeft > 0 ? LIVE.magazineRounds : 0,
      magazinesLeft,
      reloadTimer: 0,
      engageTimer: LIVE.engageDelayMinSec + random() * (LIVE.engageDelayMaxSec - LIVE.engageDelayMinSec),
      alive: true,
    });
  }
  return {
    soldiers,
    quality: clamp(force.quality, 0.1, 2),
    morale: clamp(force.morale, 0.1, 1.5),
    terrain: clamp(force.terrain, 0.3, 2),
    ammoFrac: clamp(force.ammoFrac, 0, 1),
  };
}

function living(side: LiveSide): LiveSoldier[] {
  return side.soldiers.filter((s) => s.alive);
}

function sideStrength(side: LiveSide): number {
  const alive = living(side);
  if (alive.length === 0) return 0;
  const ammo = clamp(SIDE_AMMO(side), 0, 1);
  return alive.length * clamp(side.quality, 0.1, 2) * (0.35 + 0.65 * ammo) * clamp(side.morale, 0.1, 1.5) * clamp(side.terrain, 0.3, 2);
}

function SIDE_AMMO(side: LiveSide): number {
  const alive = living(side);
  if (alive.length === 0) return 0;
  let total = 0;
  for (const s of alive) total += s.magazinesLeft > 0 || s.rounds > 0 ? 1 : 0;
  return total / alive.length;
}

function averageSuppress(side: LiveSide): number {
  const alive = living(side);
  if (alive.length === 0) return 0;
  let total = 0;
  for (const s of alive) total += s.suppress;
  return total / alive.length;
}

/**
 * Live-style battle: every soldier runs the live burst/reload loop and fires at
 * a random living enemy. Deterministic for a given seed.
 */
export function simulateLiveBattle(
  attackerForce: BattleForce,
  defenderForce: BattleForce,
  options: LiveBattleOptions = {},
): LiveBattleResult {
  const seed = options.seed ?? 1;
  const dt = options.dtSec ?? 0.05;
  const maxSec = options.maxSec ?? 180;
  const distanceM = options.distanceM ?? 30;
  const random = makeRandom(seed);

  const attacker = makeSide(attackerForce, random);
  const defender = makeSide(defenderForce, random);
  const aStart = attacker.soldiers.length;
  const dStart = defender.soldiers.length;
  const rangeAcc = clamp(1 - distanceM / LIVE.rangeM, LIVE.minAcc, 1);
  let time = 0;

  const stepSide = (shooterSide: LiveSide, targetSide: LiveSide): void => {
    const targets = living(targetSide);
    const shooters = living(shooterSide);
    if (targets.length === 0 || shooters.length === 0) return;
    const targetSuppress = averageSuppress(targetSide);
    const targetTerrain = targetSide.terrain;
    for (const shooter of shooters) {
      shooter.suppress = Math.max(0, shooter.suppress - LIVE.suppressDecayPerSec * dt);
      if (shooter.engageTimer > 0) {
        shooter.engageTimer -= dt;
        continue;
      }
      if (shooter.reloadTimer > 0) {
        shooter.reloadTimer -= dt;
        continue;
      }
      shooter.fireTimer -= dt;
      if (shooter.fireTimer > 0) continue;

      if (shooter.burstLeft <= 0) {
        if (shooter.rounds <= 0 && shooter.magazinesLeft <= 0) continue;
        shooter.burstLeft = LIVE.burstMin + Math.floor(random() * (LIVE.burstMax - LIVE.burstMin + 1));
        shooter.fireTimer = 0.05;
        continue;
      }

      shooter.burstLeft--;
      shooter.fireTimer = LIVE.shotIntervalSec + random() * LIVE.shotJitterSec;
      shooter.rounds--;
      if (shooter.rounds <= 0) {
        shooter.burstLeft = 0;
        if (shooter.magazinesLeft > 1) {
          shooter.magazinesLeft--;
          shooter.rounds = LIVE.magazineRounds;
          shooter.reloadTimer = LIVE.reloadSec * suppressionReload(shooter.suppress);
        } else {
          shooter.magazinesLeft = 0;
          shooter.rounds = 0;
        }
      }

      const liveTargets = living(targetSide);
      if (liveTargets.length === 0) break;
      const target = liveTargets[Math.floor(random() * liveTargets.length)];
      const aimSkill = clamp(0.6 + 0.4 * shooterSide.quality, 0.5, 1.4) * clamp(0.7 + 0.3 * shooterSide.morale / 1.5, 0.6, 1.15);
      let hitChance = LIVE.baseAcc * rangeAcc * suppressionAim(shooter.suppress) * aimSkill * LIVE.coverExposure;
      // Terrain and target suppression make the target harder to hit.
      hitChance *= clamp(1 / targetTerrain, 0.5, 1.6) * clamp(1 - targetSuppress * 0.25, 0.7, 1);
      hitChance = clamp(hitChance, 0.04, LIVE.maxAcc);

      if (random() < hitChance) {
        target.hp -= LIVE.hitDamageMin + random() * LIVE.hitDamageMax;
        target.suppress = clamp(target.suppress + LIVE.hitSuppress, 0, 1);
        if (target.hp <= 0) {
          target.alive = false;
          target.burstLeft = 0;
        }
      } else {
        target.suppress = clamp(target.suppress + LIVE.nearMissSuppress, 0, 1);
      }
    }
  };

  while (time < maxSec && living(attacker).length > 0 && living(defender).length > 0) {
    stepSide(attacker, defender);
    if (living(defender).length > 0) stepSide(defender, attacker);
    time += dt;
  }

  const aLeft = living(attacker).length;
  const dLeft = living(defender).length;
  let winner: LiveBattleResult['winner'] = 'stalemate';
  const aStrength = sideStrength(attacker);
  const dStrength = sideStrength(defender);
  if (dLeft === 0 && aLeft > 0) winner = 'attacker';
  else if (aLeft === 0 && dLeft > 0) winner = 'defender';
  else if (aStrength > dStrength * 1.5) winner = 'attacker';
  else if (dStrength > aStrength * 1.5) winner = 'defender';

  return {
    attackerLeft: aLeft,
    defenderLeft: dLeft,
    attackerLoss: aStart - aLeft,
    defenderLoss: dStart - dLeft,
    hours: time / 3600,
    winner,
  };
}

function pctDiff(abstractValue: number, liveValue: number): number {
  if (liveValue <= 1e-9) return abstractValue <= 1e-9 ? 0 : 100;
  return (Math.abs(abstractValue - liveValue) / liveValue) * 100;
}

/** Runs the same forces at Live (averaged over seeds) and Abstract and compares casualties. */
export function runCalibration(input: CalibrationInput): CalibrationResult {
  const seeds = Math.max(1, Math.floor(input.liveSeeds ?? 12));
  const tolerancePct = input.tolerancePct ?? 15;
  const liveOptions = input.liveOptions ?? {};
  let aLoss = 0;
  let dLoss = 0;
  let hours = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const result = simulateLiveBattle(input.attacker, input.defender, { ...liveOptions, seed });
    aLoss += result.attackerLoss;
    dLoss += result.defenderLoss;
    hours += result.hours;
  }
  aLoss /= seeds;
  dLoss /= seeds;
  hours /= seeds;
  const liveTotal = aLoss + dLoss;
  const live = { attackerLoss: aLoss, defenderLoss: dLoss, totalLoss: liveTotal, hours };

  const abstractRaw = resolveBattle(
    input.attacker,
    input.defender,
    input.k,
    input.stepHours ?? 0.005,
    input.maxHours ?? 1,
  );
  const abstract = {
    attackerLoss: abstractRaw.attackerLoss,
    defenderLoss: abstractRaw.defenderLoss,
    totalLoss: abstractRaw.attackerLoss + abstractRaw.defenderLoss,
    hours: abstractRaw.hours,
    winner: abstractRaw.winner,
  };

  const casualtyDiffPct = pctDiff(abstract.totalLoss, live.totalLoss);
  return {
    k: input.k,
    live,
    abstract,
    casualtyDiffPct,
    attackerLossDiffPct: pctDiff(abstract.attackerLoss, live.attackerLoss),
    defenderLossDiffPct: pctDiff(abstract.defenderLoss, live.defenderLoss),
    hoursDiffPct: pctDiff(abstract.hours, live.hours),
    tolerancePct,
    withinTolerance: casualtyDiffPct <= tolerancePct,
    seeds,
  };
}

/**
 * Searches `k` over a log range for the value whose abstract total casualties
 * are closest to the Live average (used by the calibration tool and tests).
 */
export function findCalibrationK(input: CalibrationInput): CalibrationResult {
  const tolerancePct = input.tolerancePct ?? 15;
  let best: CalibrationResult | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  const minLog = Math.log(0.1);
  const maxLog = Math.log(20000);
  const samples = 200;
  for (let i = 0; i <= samples; i++) {
    const k = Math.exp(minLog + ((maxLog - minLog) * i) / samples);
    const result = runCalibration({ ...input, k, tolerancePct });
    // Prefer k values inside the casualty tolerance, then the closest battle time.
    const hoursGap = Math.abs(
      Math.log((result.abstract.hours + 1e-6) / (result.live.hours + 1e-6)),
    );
    const score = result.withinTolerance ? hoursGap : 1000 + result.casualtyDiffPct;
    if (score < bestScore) {
      bestScore = score;
      best = result;
    }
  }
  return best as CalibrationResult;
}
