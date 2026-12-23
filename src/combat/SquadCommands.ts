/**
 * Squad command set and order validation (M2, docs/03 §6). Pure logic.
 * `SquadAI.ts` aliases its SquadOrder type to SquadCommand so old imports keep working.
 */
import combatData from '../../content/combat.json';
import type { Vector3Like } from '../types';

export type SquadCommand = 'follow' | 'hold' | 'move' | 'engage' | 'assault' | 'suppress' | 'flank' | 'treat';

export type FlankSide = 'left' | 'right';

export interface SquadOrderRequest {
  order: SquadCommand;
  destination?: Vector3Like | null;
  target?: Vector3Like | null;
  side?: FlankSide;
}

export interface OrderRules {
  assaultMinSoldiers: number;
  assaultMinAmmoFrac: number;
  assaultMaxSuppress: number;
  suppressDurationSec: number;
  flankMinDistanceM: number;
  flankMaxDistanceM: number;
  flankAngleDeg: number;
}

export const ORDER_RULES: OrderRules = (combatData as unknown as { orders: OrderRules }).orders;

export const SQUAD_COMMAND_LABELS: Record<SquadCommand, string> = {
  follow: 'FOLLOWING',
  hold: 'HOLDING',
  move: 'MOVING',
  engage: 'ENGAGING',
  assault: 'ASSAULTING',
  suppress: 'SUPPRESSING',
  flank: 'FLANKING',
  treat: 'TREATING',
};

export const SQUAD_COMMAND_TOASTS: Record<SquadCommand, string> = {
  follow: 'BRAVO // FOLLOW ME',
  hold: 'BRAVO // HOLD POSITION',
  move: 'BRAVO // MOVING TO MARKER',
  engage: 'BRAVO // ENGAGE LAST CONTACT',
  assault: 'BRAVO // ASSAULT CONTACT',
  suppress: 'BRAVO // SUPPRESS CONTACT',
  flank: 'BRAVO // FLANK CONTACT',
  treat: 'BRAVO // TREAT WOUNDED',
};

export interface OrderValidationContext {
  aliveCount: number;
  /** Fraction of full rifle load carried by the squad (0..1). */
  ammoFrac: number;
  /** Highest suppression meter among the alive squad members (0..1). */
  maxSuppression: number;
  /** A known or visible hostile position exists. */
  hasContact: boolean;
  /** At least one squad member has a wound. */
  hasCasualty: boolean;
  /** A vehicle is supporting the squad. */
  vehicleSupport?: boolean;
}

export interface OrderValidation {
  ok: boolean;
  reason?: string;
}

export function validateOrder(order: SquadCommand, ctx: OrderValidationContext, rules: OrderRules = ORDER_RULES): OrderValidation {
  switch (order) {
    case 'follow':
    case 'hold':
    case 'move':
      return { ok: true };
    case 'engage':
      return { ok: true };
    case 'assault': {
      if (ctx.aliveCount < rules.assaultMinSoldiers && !ctx.vehicleSupport) {
        return { ok: false, reason: `ASSAULT NEEDS ${rules.assaultMinSoldiers} SOLDIERS OR A VEHICLE` };
      }
      if (ctx.ammoFrac <= rules.assaultMinAmmoFrac) return { ok: false, reason: 'ASSAULT DENIED // LOW AMMO' };
      if (ctx.maxSuppression > rules.assaultMaxSuppress) return { ok: false, reason: 'ASSAULT DENIED // SQUAD PINNED' };
      if (!ctx.hasContact) return { ok: false, reason: 'ASSAULT DENIED // NO CONTACT' };
      return { ok: true };
    }
    case 'suppress': {
      if (!ctx.hasContact) return { ok: false, reason: 'SUPPRESS DENIED // NO CONTACT' };
      if (ctx.ammoFrac <= 0.05) return { ok: false, reason: 'SUPPRESS DENIED // LOW AMMO' };
      return { ok: true };
    }
    case 'flank': {
      if (!ctx.hasContact) return { ok: false, reason: 'FLANK DENIED // NO CONTACT' };
      // One soldier lays down base of fire, at least one soldier flanks.
      if (ctx.aliveCount < 2) return { ok: false, reason: 'FLANK DENIED // NEEDS A BASE OF FIRE' };
      if (ctx.ammoFrac <= 0.05) return { ok: false, reason: 'FLANK DENIED // LOW AMMO' };
      return { ok: true };
    }
    case 'treat': {
      if (!ctx.hasCasualty) return { ok: false, reason: 'TREAT DENIED // NO CASUALTIES' };
      return { ok: true };
    }
  }
}

export function orderLabel(order: SquadCommand): string {
  return SQUAD_COMMAND_LABELS[order];
}
