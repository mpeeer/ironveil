/**
 * Comms constraints (M2, docs/03 §5).
 *
 * - Shout: 25 m, instant orders, no radio needed.
 * - Squad radio: 500 m from the player to the squad.
 * - Relay: base radio forwards between player and squad within its range.
 * - Out of contact: orders buffer and only arrive when contact returns (within TTL).
 * Pure logic with no DOM or Three.js imports.
 */
import combatData from '../../content/combat.json';
import type { Vector3Like } from '../types';
import type { SquadOrderRequest } from './SquadCommands';

export interface CommsConfig {
  shoutRangeM: number;
  squadRadioRangeM: number;
  relayRangeM: number;
  orderDelaySec: number;
  orderTtlSec: number;
}

export const COMMS_CONFIG: CommsConfig = (combatData as unknown as { comms: CommsConfig }).comms;

export type CommsState = 'in_contact' | 'out_of_contact';

export interface CommsContext {
  playerPos: Vector3Like;
  /** Squad hub position (the squad's centroid or radio carrier). */
  hubPos: Vector3Like;
  /** Friendly relay position (base radio or FOB mast), when available. */
  relayPos?: Vector3Like | null;
  relayActive?: boolean;
  /** 0..1 range reduction from jamming. */
  jamFactor?: number;
}

export interface PendingOrder {
  id: number;
  request: SquadOrderRequest;
  sentAt: number;
  /** Infinity while buffered out of contact. */
  deliverAt: number;
  mode: 'radio' | 'buffered';
}

export interface SendResult {
  accepted: boolean;
  mode: 'instant' | 'radio' | 'buffered';
  /** Seconds until the order takes effect; Infinity while buffered. */
  delaySec: number;
  orderId?: number;
}

export type CommsEvent =
  | { type: 'contact_lost' }
  | { type: 'contact_restored'; flushed: number; dropped: number }
  | { type: 'order_ready'; order: PendingOrder };

function flatDistance(a: Vector3Like, b: Vector3Like): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function effectiveRange(rangeM: number, jamFactor: number): number {
  const jam = Math.min(1, Math.max(0, jamFactor));
  return rangeM * (1 - jam);
}

/** True when the player can reach the squad radio or shout to the squad. */
export function inContactAt(ctx: CommsContext, config: CommsConfig = COMMS_CONFIG): boolean {
  const jam = ctx.jamFactor ?? 0;
  const d = flatDistance(ctx.playerPos, ctx.hubPos);
  if (d <= effectiveRange(config.shoutRangeM, jam)) return true;
  if (d <= effectiveRange(config.squadRadioRangeM, jam)) return true;
  if (ctx.relayActive && ctx.relayPos) {
    const relayRange = effectiveRange(config.relayRangeM, jam);
    if (flatDistance(ctx.playerPos, ctx.relayPos) <= relayRange && flatDistance(ctx.hubPos, ctx.relayPos) <= relayRange) {
      return true;
    }
  }
  return false;
}

/** True when the player is within direct voice range of the squad. */
export function withinShoutRange(ctx: CommsContext, config: CommsConfig = COMMS_CONFIG): boolean {
  const jam = ctx.jamFactor ?? 0;
  return flatDistance(ctx.playerPos, ctx.hubPos) <= effectiveRange(config.shoutRangeM, jam);
}

export class CommsSystem {
  private state: CommsState = 'in_contact';
  private lostSince: number | null = null;
  private pending: PendingOrder[] = [];
  private sequence = 0;

  constructor(private readonly config: CommsConfig = COMMS_CONFIG) {}

  get currentState(): CommsState {
    return this.state;
  }

  get inContact(): boolean {
    return this.state === 'in_contact';
  }

  get pendingCount(): number {
    return this.pending.length;
  }

  get pendingOrders(): ReadonlyArray<PendingOrder> {
    return this.pending;
  }

  clear(): void {
    this.state = 'in_contact';
    this.lostSince = null;
    this.pending = [];
    this.sequence = 0;
  }

  /**
   * Sends a squad order. Returns whether it applies at once, after the radio
   * delay, or waits in the buffer until contact returns.
   */
  send(request: SquadOrderRequest, nowSec: number, ctx: CommsContext): SendResult {
    const inContact = inContactAt(ctx, this.config);
    if (!inContact) {
      this.state = 'out_of_contact';
      if (this.lostSince === null) this.lostSince = nowSec;
      const order: PendingOrder = {
        id: ++this.sequence,
        request: cloneRequest(request),
        sentAt: nowSec,
        deliverAt: Number.POSITIVE_INFINITY,
        mode: 'buffered',
      };
      this.pending.push(order);
      return { accepted: true, mode: 'buffered', delaySec: Number.POSITIVE_INFINITY, orderId: order.id };
    }

    if (withinShoutRange(ctx, this.config)) {
      return { accepted: true, mode: 'instant', delaySec: 0 };
    }

    const order: PendingOrder = {
      id: ++this.sequence,
      request: cloneRequest(request),
      sentAt: nowSec,
      deliverAt: nowSec + Math.max(0, this.config.orderDelaySec),
      mode: 'radio',
    };
    this.pending.push(order);
    return { accepted: true, mode: 'radio', delaySec: this.config.orderDelaySec, orderId: order.id };
  }

  /**
   * Updates contact state and order timers. Returns contact transitions and any
   * orders that are now delivered.
   */
  update(nowSec: number, ctx: CommsContext): CommsEvent[] {
    const events: CommsEvent[] = [];
    const contact = inContactAt(ctx, this.config);

    if (contact && this.state === 'out_of_contact') {
      this.state = 'in_contact';
      this.lostSince = null;
      let flushed = 0;
      let dropped = 0;
      for (const order of this.pending) {
        if (order.mode !== 'buffered') continue;
        if (nowSec - order.sentAt > this.config.orderTtlSec) {
          dropped++;
          order.deliverAt = Number.NEGATIVE_INFINITY;
          continue;
        }
        order.deliverAt = nowSec;
        flushed++;
      }
      events.push({ type: 'contact_restored', flushed, dropped });
    } else if (!contact && this.state === 'in_contact') {
      this.state = 'out_of_contact';
      this.lostSince = nowSec;
      events.push({ type: 'contact_lost' });
    }

    // Deliver anything that is due. Buffered orders that expired are dropped.
    for (let i = 0; i < this.pending.length; ) {
      const order = this.pending[i];
      if (order.deliverAt === Number.NEGATIVE_INFINITY) {
        this.pending.splice(i, 1);
        continue;
      }
      if (order.mode === 'buffered' && !contact && order.deliverAt === Number.POSITIVE_INFINITY) {
        i++;
        continue;
      }
      if (order.mode === 'buffered' && order.deliverAt === Number.POSITIVE_INFINITY) {
        // Still buffered; drop stale orders while out of contact.
        if (nowSec - order.sentAt > this.config.orderTtlSec) {
          this.pending.splice(i, 1);
          continue;
        }
        i++;
        continue;
      }
      if (nowSec >= order.deliverAt) {
        events.push({ type: 'order_ready', order });
        this.pending.splice(i, 1);
        continue;
      }
      i++;
    }

    return events;
  }
}

function cloneRequest(request: SquadOrderRequest): SquadOrderRequest {
  return {
    order: request.order,
    side: request.side,
    destination: request.destination ? { ...request.destination } : null,
    target: request.target ? { ...request.target } : null,
  };
}
