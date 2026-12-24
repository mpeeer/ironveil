import { useSyncExternalStore } from 'react';
import type {
  AfterActionStats,
  HudSnapshot,
  MissionSnapshot,
  PauseReason,
  PlayerSettings,
} from '../types';
import type { SquadMemberState, SquadOrder } from '../ai/SquadAI';
import type { FlankSide } from '../combat/SquadCommands';
import type { MapState } from './mapRenderer';
import type { InventoryState } from './Inventory';

export type MenuPanel = 'settings' | 'controls' | null;
export type ScreenName = 'start' | 'playing' | 'paused' | 'failed' | 'complete' | null;

/**
 * In-play state for the zero-HUD layer. Only the slim snapshot (read by the
 * pause-screen objective block, the hurt vignette and the sniper optic) and the
 * damage flash key are kept; there are no in-play HUD panels or feeds.
 */
export interface HudState {
  snapshot: HudSnapshot | null;
  damageKey: number;
}

export interface CompleteInfo {
  snapshot: MissionSnapshot;
  stats: AfterActionStats;
  copy: string;
}

export interface UiState {
  screen: ScreenName;
  hudVisible: boolean;
  panel: MenuPanel;
  settings: PlayerSettings | null;
  pauseReason: PauseReason;
  failedSnapshot: MissionSnapshot | null;
  complete: CompleteInfo | null;
  inventoryOpen: boolean;
  inventoryState: InventoryState | null;
  commandOpen: boolean;
  commandStates: SquadMemberState[];
  commandOrder: SquadOrder | null;
  mapOpen: boolean;
  mapState: MapState | null;
  saveStatus: string;
}

function createStore<T>(initial: T) {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: (): T => state,
    set(next: T | ((prev: T) => T)): void {
      const value = typeof next === 'function' ? (next as (prev: T) => T)(state) : next;
      if (value === state) return;
      state = value;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const hudStore = createStore<HudState>({
  snapshot: null,
  damageKey: 0,
});

export const uiStore = createStore<UiState>({
  screen: null,
  hudVisible: false,
  panel: null,
  settings: null,
  pauseReason: 'user',
  failedSnapshot: null,
  complete: null,
  inventoryOpen: false,
  inventoryState: null,
  commandOpen: false,
  commandStates: [],
  commandOrder: null,
  mapOpen: false,
  mapState: null,
  saveStatus: '',
});

export function useHudState(): HudState {
  return useSyncExternalStore(hudStore.subscribe, hudStore.get, hudStore.get);
}

export function useUiState(): UiState {
  return useSyncExternalStore(uiStore.subscribe, uiStore.get, uiStore.get);
}

/** Callbacks registered by the HUD facade; components call them through the actions below. */
export interface UiHandlers {
  onDeploy: () => void;
  onResume: () => void;
  onRestart: () => void;
  onMainMenu: () => void;
  onSettingsChange: (settings: PlayerSettings) => void;
  onSquadOrder: (order: SquadOrder, option?: { side?: FlankSide }) => void;
  onSave: () => void;
}

export const uiHandlers: UiHandlers = {
  onDeploy: () => {},
  onResume: () => {},
  onRestart: () => {},
  onMainMenu: () => {},
  onSettingsChange: () => {},
  onSquadOrder: () => {},
  onSave: () => {},
};

export const uiActions = {
  // --- HUD transient feedback ------------------------------------------------
  /** Red edge flash when the player takes damage. */
  damageFlash(): void {
    hudStore.set((prev) => ({ ...prev, damageKey: prev.damageKey + 1 }));
  },
  // --- Menu panels -----------------------------------------------------------
  openPanel(panel: Exclude<MenuPanel, null>): void {
    uiStore.set((prev) => ({ ...prev, panel }));
  },
  closePanel(): void {
    if (uiStore.get().panel === null) return;
    uiStore.set((prev) => ({ ...prev, panel: null }));
  },
  settingsChange(next: PlayerSettings): void {
    uiStore.set((prev) => ({ ...prev, settings: next }));
    uiHandlers.onSettingsChange(next);
  },
  deploy(): void {
    uiHandlers.onDeploy();
  },
  resume(): void {
    uiHandlers.onResume();
  },
  saveGame(): void {
    uiHandlers.onSave();
  },
  restart(): void {
    uiHandlers.onRestart();
  },
  mainMenu(): void {
    uiHandlers.onMainMenu();
  },
};
