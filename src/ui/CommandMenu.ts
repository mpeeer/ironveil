import type { SquadMemberState } from '../ai/SquadAI';
import type { FlankSide, SquadCommand } from '../combat/SquadCommands';

export interface CommandRequest {
  memberId: string;
  order: SquadCommand;
  destination?: { x: number; y: number; z: number };
}

export interface CommandOption {
  side?: FlankSide;
}

const ORDERS: Array<{ order: SquadCommand; key: string; title: string; note: string; side?: FlankSide }> = [
  { order: 'follow', key: '1', title: 'FOLLOW ME', note: 'Form on the operator and fight on sight' },
  { order: 'hold', key: '2', title: 'HOLD POSITION', note: 'Stay here and watch my facing' },
  { order: 'move', key: '3', title: 'MOVE TO MARKER', note: 'Advance to the point ahead, then hold' },
  { order: 'engage', key: '4', title: 'ENGAGE', note: 'Take cover and push the last contact' },
  { order: 'assault', key: '5', title: 'ASSAULT', note: 'Close on contact. Needs 2 soldiers and ammo' },
  { order: 'suppress', key: '6', title: 'SUPPRESS', note: 'Hold and keep the contact under fire' },
  { order: 'flank', key: '7', title: 'FLANK LEFT', note: 'One base of fire, the rest hook left', side: 'left' },
  { order: 'flank', key: '8', title: 'FLANK RIGHT', note: 'One base of fire, the rest hook right', side: 'right' },
  { order: 'treat', key: '9', title: 'TREAT WOUNDED', note: 'Go to the nearest casualty and stop the bleed' },
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Squad order panel (Q). Keyboard driven during play (digits 1-9) and clickable
 * when the pointer is free (debug mode). It only reports the chosen order
 * through onOrder; main.ts sends it over comms and turns it into a SquadManager order.
 */
export class CommandMenu {
  readonly element: HTMLElement;
  onOrder: (order: SquadCommand, option?: CommandOption) => void = () => {};

  private readonly roster: HTMLElement;
  private readonly buttons: HTMLButtonElement[] = [];
  private open = false;

  constructor(root: HTMLElement) {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = /* html */ `
      <aside id="command-menu" class="command-menu hidden" aria-label="Squad orders">
        <div class="cmd-head">
          <span>SQUAD ORDERS // BRAVO</span>
          <kbd>Q</kbd>
        </div>
        <div class="cmd-orders">
          ${ORDERS.map(
            (o) => `
            <button class="cmd-order" type="button" data-order="${o.order}" data-side="${o.side ?? ''}">
              <kbd>${o.key}</kbd>
              <span><b>${o.title}</b><em>${o.note}</em></span>
            </button>`,
          ).join('')}
        </div>
        <div class="cmd-roster" id="cmd-roster" aria-live="polite"></div>
      </aside>
    `;
    const node = wrapper.firstElementChild as HTMLElement;
    this.element = node;
    root.appendChild(node);

    this.roster = node.querySelector('#cmd-roster') as HTMLElement;
    const buttons = node.querySelectorAll<HTMLButtonElement>('.cmd-order');
    buttons.forEach((button) => {
      this.buttons.push(button);
      button.addEventListener('click', () => {
        const order = button.dataset.order as SquadCommand | undefined;
        if (!order) return;
        const side = button.dataset.side === 'left' || button.dataset.side === 'right' ? (button.dataset.side as FlankSide) : undefined;
        this.onOrder(order, side ? { side } : undefined);
      });
    });
  }

  get isOpen(): boolean {
    return this.open;
  }

  show(): void {
    this.open = true;
    this.element.classList.remove('hidden');
  }

  hide(): void {
    this.open = false;
    this.element.classList.add('hidden');
  }

  toggle(): void {
    if (this.open) this.hide();
    else this.show();
  }

  /** Maps a zero-based digit key (0-8) to an order and reports it. Returns true when handled. */
  pick(slot: number): boolean {
    const entry = ORDERS[slot];
    if (!entry) return false;
    this.onOrder(entry.order, entry.side ? { side: entry.side } : undefined);
    return true;
  }

  /** Refreshes the squad roster list. Cheap enough to call every frame while open. */
  setStates(states: SquadMemberState[], activeOrder: SquadCommand | null = null): void {
    for (const button of this.buttons) {
      button.classList.toggle('is-current', activeOrder !== null && button.dataset.order === activeOrder);
    }

    const rows = states.map((m) => {
      const hp = clamp(m.health, 0, m.maxHealth);
      const pct = m.maxHealth > 0 ? (hp / m.maxHealth) * 100 : 0;
      const cls = !m.alive ? 'is-down' : hp < 35 || m.bleedRate > 0 ? 'is-hurt' : '';
      const wound = m.alive && m.wound ? ` · ${m.wound}${m.bleedRate > 0 ? ' BLEEDING' : ''}` : '';
      return `
        <div class="cmd-member ${cls}">
          <span class="cmd-name">${m.name}</span>
          <span class="cmd-status">${m.alive ? m.status + wound : 'DOWN'}</span>
          <span class="cmd-bar"><i style="width:${pct.toFixed(0)}%"></i></span>
        </div>`;
    });
    const html = rows.join('');
    if (this.roster.innerHTML !== html) this.roster.innerHTML = html;
  }
}
