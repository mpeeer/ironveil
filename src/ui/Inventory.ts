import { uiStore } from './store';
import { mountUi } from './mount';

export interface InventoryWeaponItem {
  slot: number;
  name: string;
  shortName?: string;
  caliber: string;
  role?: string;
  fireMode?: string;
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
 * Equipment overlay opened with I. The React layer renders it from the UI store;
 * this facade keeps the class API used by the game loop.
 */
export class InventoryPanel {
  constructor(_root?: HTMLElement) {
    mountUi();
  }

  get isOpen(): boolean {
    return uiStore.get().inventoryOpen;
  }

  show(): void {
    uiStore.set((prev) => ({ ...prev, inventoryOpen: true }));
  }

  hide(): void {
    if (!uiStore.get().inventoryOpen) return;
    uiStore.set((prev) => ({ ...prev, inventoryOpen: false }));
  }

  update(state: InventoryState): void {
    if (!this.isOpen) return;
    uiStore.set((prev) => ({ ...prev, inventoryState: state }));
  }
}
