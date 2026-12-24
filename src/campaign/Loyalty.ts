import type { SectorState } from '../types';
import { clamp } from './SectorState';

/**
 * Civilian loyalty rules (milestone M3). Pure logic: no Three.js or DOM.
 *
 * Loyalty is 0..100 per sector. Journal event kinds map to fixed deltas from
 * content/sectors.json. The caller writes the returned change to the journal.
 */

export interface LoyaltyConfig {
  collateralPenalty: number;
  convoyAmbushBonus: number;
  defenceBonus: number;
  contractCompleteBonus: number;
  contractFailPenalty: number;
  min: number;
  max: number;
}

export const LOYALTY_DEFAULT_CONFIG: LoyaltyConfig = {
  collateralPenalty: 8,
  convoyAmbushBonus: 3,
  defenceBonus: 5,
  contractCompleteBonus: 4,
  contractFailPenalty: 6,
  min: 0,
  max: 100,
};

export type LoyaltyEventKind =
  | 'collateral'
  | 'convoy_ambushed'
  | 'defence'
  | 'contract_complete'
  | 'contract_failed';

export type LoyaltyBandId = 'hostile' | 'wary' | 'friendly' | 'loyal';

export function loyaltyBand(loyalty: number): { id: LoyaltyBandId; label: string } {
  if (loyalty >= 76) return { id: 'loyal', label: 'Loyal' };
  if (loyalty >= 51) return { id: 'friendly', label: 'Friendly' };
  if (loyalty >= 26) return { id: 'wary', label: 'Wary' };
  return { id: 'hostile', label: 'Hostile' };
}

/** Signed loyalty delta for a journal event kind. */
export function loyaltyDeltaFor(kind: LoyaltyEventKind, config: LoyaltyConfig, magnitude = 1): number {
  switch (kind) {
    case 'collateral':
      return -Math.abs(config.collateralPenalty) * Math.max(1, Math.floor(magnitude));
    case 'convoy_ambushed':
      return Math.abs(config.convoyAmbushBonus);
    case 'defence':
      return Math.abs(config.defenceBonus);
    case 'contract_complete':
      return Math.abs(config.contractCompleteBonus);
    case 'contract_failed':
      return -Math.abs(config.contractFailPenalty);
  }
}

/** Maps a journal entry type to a loyalty event kind, or null when it has no effect. */
export function loyaltyKindFromJournal(type: string): LoyaltyEventKind | null {
  switch (type) {
    case 'collateral':
      return 'collateral';
    case 'convoy_ambushed':
      return 'convoy_ambushed';
    case 'defence':
    case 'fob_defended':
      return 'defence';
    case 'contract_complete':
      return 'contract_complete';
    case 'contract_failed':
      return 'contract_failed';
    default:
      return null;
  }
}

export interface LoyaltyDeltaResult {
  before: number;
  after: number;
  delta: number;
  applied: boolean;
}

/** Applies a signed delta to a sector state and clamps to the configured range. */
export function applyLoyaltyDelta(state: SectorState, delta: number, config: LoyaltyConfig): LoyaltyDeltaResult {
  const before = state.loyalty;
  const after = clamp(before + delta, config.min, config.max);
  state.loyalty = after;
  return { before, after, delta: after - before, applied: after !== before };
}
