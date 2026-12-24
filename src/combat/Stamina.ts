/**
 * Stamina and encumbrance (M2, docs/03 §4). Pure logic.
 * Load is summed from the weapons, ammunition, grenades and medkits carried.
 */
import combatData from '../../content/combat.json';

export type LoadBand = 'light' | 'medium' | 'heavy' | 'overloaded';

export interface EncumbranceConfig {
  baseKg: number;
  weaponKg: Record<string, number>;
  ammoKg: Record<string, number>;
  grenadeKg: number;
  medkitKg: number;
  thresholdsKg: Record<LoadBand, number>;
  mods: Record<LoadBand, { move: number; staminaDrain: number; aim: number }>;
  stamina: { lowAt: number; lowAimMod: number; exhaustedAimMod: number; lowReloadMult: number; lowTreatMult: number };
}

export const ENCUMBRANCE_CONFIG: EncumbranceConfig = (combatData as unknown as { encumbrance: EncumbranceConfig }).encumbrance;

export interface CarriedWeapon {
  id: string;
  caliber: string;
  ammoInMag: number;
  reserve: number;
}

export interface CarriedItems {
  weapons: CarriedWeapon[];
  grenades: number;
  medkits: number;
}

export interface LoadSummary {
  kg: number;
  band: LoadBand;
  move: number;
  staminaDrain: number;
  aim: number;
}

const DEFAULT_WEAPON_KG = 3.5;
const DEFAULT_AMMO_KG = 0.012;

/** Total carried mass in kilograms. */
export function carriedLoadKg(items: CarriedItems, cfg: EncumbranceConfig = ENCUMBRANCE_CONFIG): number {
  let kg = cfg.baseKg;
  for (const weapon of items.weapons) {
    kg += cfg.weaponKg[weapon.id] ?? DEFAULT_WEAPON_KG;
    const rounds = Math.max(0, weapon.ammoInMag) + Math.max(0, weapon.reserve);
    kg += rounds * (cfg.ammoKg[weapon.caliber] ?? DEFAULT_AMMO_KG);
  }
  kg += Math.max(0, items.grenades) * cfg.grenadeKg;
  kg += Math.max(0, items.medkits) * cfg.medkitKg;
  return kg;
}

export function loadBand(kg: number, cfg: EncumbranceConfig = ENCUMBRANCE_CONFIG): LoadBand {
  if (kg >= cfg.thresholdsKg.overloaded) return 'overloaded';
  if (kg >= cfg.thresholdsKg.heavy) return 'heavy';
  if (kg >= cfg.thresholdsKg.medium) return 'medium';
  return 'light';
}

export function loadSummary(items: CarriedItems, cfg: EncumbranceConfig = ENCUMBRANCE_CONFIG): LoadSummary {
  const kg = carriedLoadKg(items, cfg);
  const band = loadBand(kg, cfg);
  const mods = cfg.mods[band];
  return { kg, band, move: mods.move, staminaDrain: mods.staminaDrain, aim: mods.aim };
}

/** Low stamina hurts accuracy: full at 50%+, milder below, worst when exhausted. */
export function staminaAimMod(staminaPct: number, cfg: EncumbranceConfig = ENCUMBRANCE_CONFIG): number {
  const s = cfg.stamina;
  if (staminaPct <= 0) return s.exhaustedAimMod;
  if (staminaPct < s.lowAt) return s.lowAimMod;
  return 1;
}

export function staminaReloadMult(staminaPct: number, cfg: EncumbranceConfig = ENCUMBRANCE_CONFIG): number {
  return staminaPct < cfg.stamina.lowAt ? cfg.stamina.lowReloadMult : 1;
}

/** Treatment speed multiplier: low stamina makes treatment take longer. */
export function staminaTreatmentMult(staminaPct: number, cfg: EncumbranceConfig = ENCUMBRANCE_CONFIG): number {
  return staminaPct < cfg.stamina.lowAt ? cfg.stamina.lowTreatMult : 1;
}
