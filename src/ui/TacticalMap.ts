import { uiStore } from './store';
import { setMapHeightAt } from './mapRenderer';
import { mountUi } from './mount';

export type {
  MapContact,
  MapConvoy,
  MapNode,
  MapSquadMember,
  MapPlace,
  MapVehicle,
  MapState,
} from './mapRenderer';
export { MAP_BOUNDS, MAP_CANVAS, GRID_STEP, gridRef } from './mapRenderer';
import type { MapState } from './mapRenderer';

/**
 * Tab / M tactical map. The React layer owns the chrome and the canvas; this
 * facade exposes the class API used by the game loop.
 */
export class TacticalMap {
  constructor(_root: HTMLElement, heightAt: (x: number, z: number) => number) {
    setMapHeightAt(heightAt);
    mountUi();
  }

  get isOpen(): boolean {
    return uiStore.get().mapOpen;
  }

  show(): void {
    uiStore.set((prev) => ({ ...prev, mapOpen: true }));
  }

  hide(): void {
    if (!uiStore.get().mapOpen) return;
    uiStore.set((prev) => ({ ...prev, mapOpen: false }));
  }

  toggle(): void {
    if (this.isOpen) this.hide();
    else this.show();
  }

  draw(state: MapState): void {
    if (!this.isOpen) return;
    uiStore.set((prev) => ({ ...prev, mapState: state }));
  }
}
