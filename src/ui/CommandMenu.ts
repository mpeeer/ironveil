import type { SquadMemberState, SquadOrder } from '../ai/SquadAI';

export interface CommandRequest {
  memberId: string;
  order: SquadOrder;
  destination?: { x: number; y: number; z: number };
}

const ORDERS: Array<{ order: SquadOrder; key: string; title: string; note: string }> = [
  { order: 'follow', key: '1', title: 'FOLLOW ME', note: 'Form on the operator and fight on sight' },
  { order: 'hold', key: '2', title: 'HOLD POSITION', note: 'Stay here and watch my facing' },
  { order: 'move', key: '3', title: 'MOVE TO MARKER', note: 'Advance to the point ahead, then hold' },
  { order: 'engage', key: '4', title: 'ENGAGE', note: 'Take cover and push the last contact' },
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Squad order panel (Q). Keyboard driven during play (digits 1-4) and clickable
 * when the pointer is free (debug mode). It only reports the chosen order
 * through onOrder; main.ts turns that into a SquadManager order and destination.
 */
export class CommandMenu {
  readonly element: HTMLElement;
  onOrder: (order: SquadOrder) => void = () => {};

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
            <button class="cmd-order" type="button" data-order="${o.order}">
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
        const order = button.dataset.order as SquadOrder | undefined;
        if (order) this.onOrder(order);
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

  /** Maps a zero-based digit key (0-3) to an order and reports it. Returns true when handled. */
  pick(slot: number): boolean {
    const entry = ORDERS[slot];
    if (!entry) return false;
    this.onOrder(entry.order);
    return true;
  }

  /** Refreshes the squad roster list. Cheap enough to call every frame while open. */
  setStates(states: SquadMemberState[], activeOrder: SquadOrder | null = null): void {
    for (const button of this.buttons) {
      button.classList.toggle('is-current', activeOrder !== null && button.dataset.order === activeOrder);
    }

    const rows = states.map((m) => {
      const hp = clamp(m.health, 0, m.maxHealth);
      const pct = m.maxHealth > 0 ? (hp / m.maxHealth) * 100 : 0;
      const cls = !m.alive ? 'is-down' : hp < 35 ? 'is-hurt' : '';
      return `
        <div class="cmd-member ${cls}">
          <span class="cmd-name">${m.name}</span>
          <span class="cmd-status">${m.alive ? m.status : 'DOWN'}</span>
          <span class="cmd-bar"><i style="width:${pct.toFixed(0)}%"></i></span>
        </div>`;
    });
    const html = rows.join('');
    if (this.roster.innerHTML !== html) this.roster.innerHTML = html;
  }
}
