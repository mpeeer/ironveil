export interface InventoryWeaponItem {
  slot: number;
  name: string;
  shortName: string;
  caliber: string;
  ammoInMag: number;
  magazineSize: number;
  reserve: number;
  equipped: boolean;
}

export interface InventoryState {
  weapons: InventoryWeaponItem[];
  grenades: number;
  maxGrenades: number;
  medkits: number;
  maxMedkits: number;
  health: number;
  maxHealth: number;
  vehicle: string | null;
}

/**
 * Full-screen equipment panel opened with I. It is informational for items and
 * also switches weapons with keys 1-5 while it is open.
 */
export class InventoryPanel {
  readonly element: HTMLElement;

  private readonly list: HTMLElement;
  private readonly items: HTMLElement;
  private readonly note: HTMLElement;
  private open = false;
  private lastHtml = '';

  constructor(root: HTMLElement) {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = /* html */ `
      <div id="inventory-overlay" class="inv-overlay hidden" role="dialog" aria-modal="true" aria-label="Inventory">
        <div class="inv-card">
          <div class="overline">FIELD LOADOUT // OPERATOR HUNTER</div>
          <h2 class="inv-title">INVENTORY</h2>
          <div class="inv-section-label">WEAPONS <span>1–5 TO SWITCH</span></div>
          <div id="inv-weapons" class="inv-weapons"></div>
          <div class="inv-section-label">EQUIPMENT</div>
          <div id="inv-items" class="inv-items"></div>
          <p id="inv-note" class="inv-note">Weapon slots 1–5 switch the active weapon. Press I to close.</p>
          <div class="inv-foot"><kbd>1</kbd>–<kbd>5</kbd> SWITCH <span><kbd>I</kbd> CLOSE</span></div>
        </div>
      </div>
    `;
    this.element = wrapper.firstElementChild as HTMLElement;
    root.appendChild(this.element);
    this.list = this.element.querySelector('#inv-weapons') as HTMLElement;
    this.items = this.element.querySelector('#inv-items') as HTMLElement;
    this.note = this.element.querySelector('#inv-note') as HTMLElement;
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

  update(state: InventoryState): void {
    if (!this.open) return;

    const weaponsHtml = state.weapons
      .map((weapon) => {
        const reserve = weapon.reserve < 0 ? '∞' : String(weapon.reserve);
        return /* html */ `
          <div class="inv-weapon ${weapon.equipped ? 'is-equipped' : ''}">
            <span class="inv-key">${weapon.slot + 1}</span>
            <div class="inv-weapon-main">
              <b>${weapon.name}</b>
              <small>${weapon.caliber || 'VEHICLE'} · SLOT ${weapon.slot + 1}</small>
            </div>
            <div class="inv-ammo"><b>${weapon.ammoInMag}</b><span>/ ${reserve}</span></div>
          </div>`;
      })
      .join('');

    const itemsHtml = /* html */ `
      <div class="inv-item"><span>FRAG GRENADES</span><b>${state.grenades} / ${state.maxGrenades}</b></div>
      <div class="inv-item"><span>MEDKITS</span><b>${state.medkits} / ${state.maxMedkits}</b></div>
      <div class="inv-item"><span>HEALTH</span><b>${Math.round(state.health)} / ${Math.round(state.maxHealth)}</b></div>
      <div class="inv-item"><span>VEHICLE</span><b>${state.vehicle ?? 'ON FOOT'}</b></div>
    `;

    const html = weaponsHtml + itemsHtml;
    if (html !== this.lastHtml) {
      this.lastHtml = html;
      this.list.innerHTML = weaponsHtml;
      this.items.innerHTML = itemsHtml;
    }

    this.note.textContent = state.vehicle
      ? 'Vehicle systems take over while you are seated. Press I to close.'
      : 'Weapon slots 1–5 switch the active weapon. Press I to close.';
  }
}
