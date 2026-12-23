export interface ContractOfferView {
  id: string;
  title: string;
  brief: string;
  status: string;
  locked: boolean;
  reward: string;
}

export interface ContractActiveView {
  id: string;
  title: string;
  stateLabel: string;
  progress: string;
  windowLeft: string;
  reward: string;
  failed?: boolean;
}

export interface ContractPanelState {
  offers: ContractOfferView[];
  active: ContractActiveView[];
  recent: string[];
  standing: string;
}

/**
 * Contract board panel (J). Follows the squad command menu style. It only
 * renders the state prepared by main.ts and reports accept clicks through
 * onAccept; keyboard digits 1-4 are routed by main.ts through pick().
 */
export class ContractPanel {
  readonly element: HTMLElement;
  onAccept: (id: string) => void = () => {};

  private readonly offersEl: HTMLElement;
  private readonly activeEl: HTMLElement;
  private readonly standingEl: HTMLElement;
  private offerIds: string[] = [];
  private lastHtml = '';
  private open = false;

  constructor(root: HTMLElement) {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = /* html */ `
      <aside id="contract-panel" class="command-menu contract-panel hidden" aria-label="Contract board">
        <div class="cmd-head">
          <span>CONTRACT BOARD // HALCYON</span>
          <kbd>J</kbd>
        </div>
        <div class="contract-section">
          <div class="contract-label">OFFERS</div>
          <div class="cmd-orders" id="contract-offers"></div>
        </div>
        <div class="contract-section">
          <div class="contract-label">ACTIVE</div>
          <div class="cmd-orders" id="contract-active"></div>
        </div>
        <div class="contract-standing" id="contract-standing">STANDING // HALCYON 0</div>
        <div class="contract-foot">DIGITS 1-4 ACCEPT · J CLOSE</div>
      </aside>
    `;
    const node = wrapper.firstElementChild as HTMLElement;
    this.element = node;
    root.appendChild(node);

    this.offersEl = node.querySelector('#contract-offers') as HTMLElement;
    this.activeEl = node.querySelector('#contract-active') as HTMLElement;
    this.standingEl = node.querySelector('#contract-standing') as HTMLElement;
    this.offersEl.addEventListener('click', (event) => {
      const target = event.target as HTMLElement | null;
      const button = target?.closest<HTMLButtonElement>('.contract-card');
      const id = button?.dataset.contractId;
      if (id) this.onAccept(id);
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

  /** Maps a zero-based digit slot to an offered contract id and reports it. */
  pick(slot: number): boolean {
    const id = this.offerIds[slot];
    if (!id) return false;
    this.onAccept(id);
    return true;
  }

  update(state: ContractPanelState): void {
    this.offerIds = state.offers.map((offer) => offer.id);
    const offersHtml = state.offers
      .map(
        (offer, index) => `
        <button class="cmd-order contract-card${offer.locked ? ' is-locked' : ''}" type="button" data-contract-id="${offer.id}">
          <kbd>${index + 1}</kbd>
          <span>
            <b>${offer.title}</b>
            <em>${offer.brief}</em>
            <em class="contract-state">${offer.status}</em>
            <em class="contract-reward">${offer.reward}</em>
          </span>
        </button>`,
      )
      .join('');
    const activeHtml = state.active
      .map(
        (contract) => `
        <div class="cmd-order contract-card${contract.failed ? ' is-hurt' : ' is-current'}" role="listitem">
          <span>
            <b>${contract.title}</b>
            <em class="contract-state">${contract.stateLabel} · ${contract.windowLeft}</em>
            <em>${contract.progress}</em>
            <em class="contract-reward">${contract.reward}</em>
          </span>
        </div>`,
      )
      .join('');

    const html = JSON.stringify(state);
    if (html === this.lastHtml) return;
    this.lastHtml = html;

    this.offersEl.innerHTML = offersHtml || '<div class="contract-empty">NO OFFERS // CHECK BACK SOON</div>';
    this.activeEl.innerHTML = activeHtml || '<div class="contract-empty">NO ACTIVE CONTRACTS</div>';
    this.standingEl.textContent = state.standing;
  }
}
