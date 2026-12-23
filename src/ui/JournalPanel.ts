export interface JournalEntryView {
  /** In-game day and hour, e.g. 'DAY 0 · 15.42 H'. */
  stamp: string;
  type: string;
  text: string;
}

export interface JournalPanelState {
  entries: JournalEntryView[];
  summary: string[];
  standing: string;
  total: number;
}

/**
 * Field journal screen (L). Lists player-caused and world events newest first,
 * plus the sector and standing summary. It only renders the state prepared by
 * main.ts. Keyboard `L` toggles it; the simulation pauses while it is open.
 */
export class JournalPanel {
  readonly element: HTMLElement;

  private readonly listEl: HTMLElement;
  private readonly summaryEl: HTMLElement;
  private readonly standingEl: HTMLElement;
  private readonly countEl: HTMLElement;
  private lastKey = '';
  private open = false;

  constructor(root: HTMLElement) {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = /* html */ `
      <aside id="journal-panel" class="command-menu contract-panel journal-panel hidden" aria-label="Field journal">
        <div class="cmd-head">
          <span>FIELD JOURNAL // DUSKWATCH</span>
          <kbd>L</kbd>
        </div>
        <div id="journal-summary" class="journal-summary"></div>
        <div class="contract-label">EVENTS <span id="journal-count">0</span></div>
        <div id="journal-entries" class="journal-entries"></div>
        <div id="journal-standing" class="contract-standing">STANDING // HALCYON 0</div>
        <div class="contract-foot">L CLOSE · NEWEST FIRST</div>
      </aside>
    `;
    const node = wrapper.firstElementChild as HTMLElement;
    this.element = node;
    root.appendChild(node);

    this.listEl = node.querySelector('#journal-entries') as HTMLElement;
    this.summaryEl = node.querySelector('#journal-summary') as HTMLElement;
    this.standingEl = node.querySelector('#journal-standing') as HTMLElement;
    this.countEl = node.querySelector('#journal-count') as HTMLElement;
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

  update(state: JournalPanelState): void {
    const key = JSON.stringify(state);
    if (key === this.lastKey) return;
    this.lastKey = key;

    this.countEl.textContent = String(state.total);
    this.summaryEl.innerHTML = state.summary
      .map((line) => `<div class="journal-summary-row">${line}</div>`)
      .join('');
    this.listEl.innerHTML =
      state.entries.length > 0
        ? state.entries
            .map(
              (entry) => `
          <div class="journal-entry">
            <div class="journal-entry-head"><span>${entry.stamp}</span><em>${entry.type.toUpperCase()}</em></div>
            <p>${entry.text}</p>
          </div>`,
            )
            .join('')
        : '<div class="contract-empty">NO REPORTS YET</div>';
    this.standingEl.textContent = state.standing;
  }
}
