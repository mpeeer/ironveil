import type { SquadMemberState, SquadOrder } from '../ai/SquadAI';
import { uiHandlers, uiStore } from './store';
import { mountUi } from './mount';

export interface CommandRequest {
  memberId: string;
  order: SquadOrder;
  destination?: { x: number; y: number; z: number };
}

export interface SquadOrderOption {
  order: SquadOrder;
  key: string;
  title: string;
  note: string;
}

export const SQUAD_ORDERS: SquadOrderOption[] = [
  { order: 'follow', key: '1', title: 'FOLLOW ME', note: 'Form on the operator and fight on sight' },
  { order: 'hold', key: '2', title: 'HOLD POSITION', note: 'Stay here and watch my facing' },
  { order: 'move', key: '3', title: 'MOVE TO MARKER', note: 'Advance to the point ahead, then hold' },
  { order: 'engage', key: '4', title: 'ENGAGE', note: 'Take cover and push the last contact' },
];

/**
 * Squad order panel (Q). Keyboard driven during play (digits 1-4) and clickable
 * when the pointer is free (debug mode). The React layer renders it; this facade
 * reports the chosen order through onOrder.
 */
export class CommandMenu {
  onOrder: (order: SquadOrder) => void = () => {};

  constructor(_root?: HTMLElement) {
    mountUi();
    uiHandlers.onSquadOrder = (order) => this.onOrder(order);
  }

  get isOpen(): boolean {
    return uiStore.get().commandOpen;
  }

  show(): void {
    uiStore.set((prev) => ({ ...prev, commandOpen: true }));
  }

  hide(): void {
    if (!uiStore.get().commandOpen) return;
    uiStore.set((prev) => ({ ...prev, commandOpen: false }));
  }

  toggle(): void {
    if (this.isOpen) this.hide();
    else this.show();
  }

  /** Maps a zero-based digit key (0-3) to an order and reports it. Returns true when handled. */
  pick(slot: number): boolean {
    const entry = SQUAD_ORDERS[slot];
    if (!entry) return false;
    this.onOrder(entry.order);
    return true;
  }

  /** Refreshes the squad roster list. Cheap enough to call every frame while open. */
  setStates(states: SquadMemberState[], activeOrder: SquadOrder | null = null): void {
    if (!this.isOpen) return;
    uiStore.set((prev) => ({ ...prev, commandStates: states, commandOrder: activeOrder }));
  }
}
