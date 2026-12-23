import type { SquadMemberState, SquadOrder } from '../ai/SquadAI';
import type { FlankSide } from '../combat/SquadCommands';
import { uiHandlers, uiStore } from './store';
import { mountUi } from './mount';

export interface CommandRequest {
  memberId: string;
  order: SquadOrder;
  destination?: { x: number; y: number; z: number };
}

export interface CommandOption {
  side?: FlankSide;
}

export interface SquadOrderOption {
  /** Unique key for the React list (flank has a left and a right entry). */
  id: string;
  order: SquadOrder;
  key: string;
  title: string;
  note: string;
  side?: FlankSide;
}

export const SQUAD_ORDERS: SquadOrderOption[] = [
  { id: 'follow', order: 'follow', key: '1', title: 'FOLLOW ME', note: 'Form on the operator and fight on sight' },
  { id: 'hold', order: 'hold', key: '2', title: 'HOLD POSITION', note: 'Stay here and watch my facing' },
  { id: 'move', order: 'move', key: '3', title: 'MOVE TO MARKER', note: 'Advance to the point ahead, then hold' },
  { id: 'engage', order: 'engage', key: '4', title: 'ENGAGE', note: 'Take cover and push the last contact' },
  { id: 'assault', order: 'assault', key: '5', title: 'ASSAULT', note: 'Close on contact. Needs 2 soldiers and ammo' },
  { id: 'suppress', order: 'suppress', key: '6', title: 'SUPPRESS', note: 'Hold and keep the contact under fire' },
  { id: 'flank-left', order: 'flank', key: '7', title: 'FLANK LEFT', note: 'One base of fire, the rest hook left', side: 'left' },
  { id: 'flank-right', order: 'flank', key: '8', title: 'FLANK RIGHT', note: 'One base of fire, the rest hook right', side: 'right' },
  { id: 'treat', order: 'treat', key: '9', title: 'TREAT WOUNDED', note: 'Go to the nearest casualty and stop the bleed' },
];

/**
 * Squad order panel (Q). Keyboard driven during play (digits 1-9) and clickable
 * when the pointer is free (debug mode). The React layer renders it; this facade
 * reports the chosen order through onOrder.
 */
export class CommandMenu {
  onOrder: (order: SquadOrder, option?: CommandOption) => void = () => {};

  constructor(_root?: HTMLElement) {
    mountUi();
    uiHandlers.onSquadOrder = (order, option) => this.onOrder(order, option);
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

  /** Maps a zero-based digit key (0-8) to an order and reports it. Returns true when handled. */
  pick(slot: number): boolean {
    const entry = SQUAD_ORDERS[slot];
    if (!entry) return false;
    this.onOrder(entry.order, entry.side ? { side: entry.side } : undefined);
    return true;
  }

  /** Refreshes the squad roster list. Cheap enough to call every frame while open. */
  setStates(states: SquadMemberState[], activeOrder: SquadOrder | null = null): void {
    if (!this.isOpen) return;
    uiStore.set((prev) => ({ ...prev, commandStates: states, commandOrder: activeOrder }));
  }
}
