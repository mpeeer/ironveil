import { useSyncExternalStore } from 'react';
import type {
  AfterActionStats,
  HudSnapshot,
  InteractionPrompt,
  MissionSnapshot,
  PauseReason,
  PlayerSettings,
} from '../types';
import type { SquadMemberState, SquadOrder } from '../ai/SquadAI';
import type { FlankSide } from '../combat/SquadCommands';
import type { MapState } from './mapRenderer';
import type { InventoryState } from './Inventory';

export interface BriefingInfo {
  title: string;
  deployLabel: string;
  primary: string;
  exfil: string;
  note: string;
}

export interface OperationCard {
  id: string;
  title: string;
  summary: string;
  objectives: string[];
}

export type MenuPanel = 'operations' | 'settings' | 'controls' | null;
export type ScreenName = 'start' | 'playing' | 'paused' | 'failed' | 'complete' | null;
export type ToastTone = 'info' | 'success' | 'warn';

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

export interface KillFeedItem {
  id: number;
  label: string;
  headshot: boolean;
}

export interface HitMarkerEvent {
  key: number;
  headshot: boolean;
  kill: boolean;
}

export interface HudState {
  snapshot: HudSnapshot | null;
  prompt: InteractionPrompt | null;
  perf: { fps: number; tris: number; calls: number } | null;
  showPerf: boolean;
  hit: HitMarkerEvent;
  damageKey: number;
  toasts: ToastItem[];
  killFeed: KillFeedItem[];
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
  operations: OperationCard[];
  briefing: BriefingInfo | null;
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
  saveAvailable: boolean;
  continueLabel: string;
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

const debugMode = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug');

export const hudStore = createStore<HudState>({
  snapshot: null,
  prompt: null,
  perf: null,
  showPerf: debugMode,
  hit: { key: 0, headshot: false, kill: false },
  damageKey: 0,
  toasts: [],
  killFeed: [],
});

export const uiStore = createStore<UiState>({
  screen: null,
  hudVisible: false,
  panel: null,
  operations: [],
  briefing: null,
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
  saveAvailable: false,
  continueLabel: 'CONTINUE OPERATION',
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
  onSelectOperation: (id: string) => void;
  onSettingsChange: (settings: PlayerSettings) => void;
  onSquadOrder: (order: SquadOrder, option?: { side?: FlankSide }) => void;
  onContinue: () => void;
  onSave: () => void;
}

export const uiHandlers: UiHandlers = {
  onDeploy: () => {},
  onResume: () => {},
  onRestart: () => {},
  onMainMenu: () => {},
  onSelectOperation: () => {},
  onSettingsChange: () => {},
  onSquadOrder: () => {},
  onContinue: () => {},
  onSave: () => {},
};

let toastId = 0;
let killId = 0;
let hitKey = 0;

export const uiActions = {
  // --- HUD transient feedback ------------------------------------------------
  hitMarker(headshot = false, kill = false): void {
    hitKey += 1;
    const key = hitKey;
    hudStore.set((prev) => ({ ...prev, hit: { key, headshot, kill } }));
  },
  damageFlash(): void {
    hudStore.set((prev) => ({ ...prev, damageKey: prev.damageKey + 1 }));
  },
  toast(message: string, tone: ToastTone = 'info'): void {
    const id = ++toastId;
    hudStore.set((prev) => ({ ...prev, toasts: [...prev.toasts.slice(-3), { id, message, tone }] }));
    window.setTimeout(() => {
      hudStore.set((prev) => ({ ...prev, toasts: prev.toasts.filter((t) => t.id !== id) }));
    }, 3400);
  },
  killFeed(label: string, headshot = false): void {
    const id = ++killId;
    hudStore.set((prev) => ({ ...prev, killFeed: [...prev.killFeed.slice(-3), { id, label, headshot }] }));
    window.setTimeout(() => {
      hudStore.set((prev) => ({ ...prev, killFeed: prev.killFeed.filter((k) => k.id !== id) }));
    }, 4200);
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
  continueRun(): void {
    uiHandlers.onContinue();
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
  selectOperation(id: string): void {
    uiActions.closePanel();
    uiHandlers.onSelectOperation(id);
  },
};
