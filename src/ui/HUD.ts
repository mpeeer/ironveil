import type {
  AfterActionStats,
  HudSnapshot,
  InteractionPrompt,
  MissionSnapshot,
  PauseReason,
  PlayerSettings,
} from '../types';
import { hudStore, uiActions, uiHandlers, uiStore, type BriefingInfo, type OperationCard } from './store';
import { mountUi } from './mount';

export type { BriefingInfo, OperationCard } from './store';

const DEFAULT_COMPLETE_COPY = 'Objective secured. You are clear of the station and on the way out of the valley.';

/**
 * Facade for the React heads-up display and menu screens. main.ts keeps calling
 * this class exactly as before; every call updates the UI store and React renders.
 */
export class HUD {
  onDeploy: () => void = () => {};
  onResume: () => void = () => {};
  onRestart: () => void = () => {};
  onMainMenu: () => void = () => {};
  onSelectOperation: (id: string) => void = () => {};
  onSettingsChange: (settings: PlayerSettings) => void = () => {};

  constructor(_root: HTMLElement) {
    mountUi();
    uiHandlers.onDeploy = () => this.onDeploy();
    uiHandlers.onResume = () => this.onResume();
    uiHandlers.onRestart = () => this.onRestart();
    uiHandlers.onMainMenu = () => this.onMainMenu();
    uiHandlers.onSelectOperation = (id) => this.onSelectOperation(id);
    uiHandlers.onSettingsChange = (next) => this.onSettingsChange(next);
  }

  setOperations(operations: OperationCard[]): void {
    uiStore.set((prev) => ({ ...prev, operations }));
  }

  setBriefing(briefing: BriefingInfo): void {
    uiStore.set((prev) => ({ ...prev, briefing }));
  }

  setSettings(settings: PlayerSettings): void {
    uiStore.set((prev) => ({ ...prev, settings }));
  }

  get isPanelOpen(): boolean {
    return uiStore.get().panel !== null;
  }

  private clearTransient(): void {
    hudStore.set((prev) => ({
      ...prev,
      prompt: null,
      hit: { key: 0, headshot: false, kill: false },
      toasts: [],
      killFeed: [],
    }));
  }

  showStart(): void {
    uiActions.closePanel();
    this.clearTransient();
    uiStore.set((prev) => ({
      ...prev,
      screen: 'start',
      hudVisible: false,
      panel: null,
    }));
  }

  showPlaying(): void {
    uiActions.closePanel();
    this.clearTransient();
    uiStore.set((prev) => ({
      ...prev,
      screen: 'playing',
      hudVisible: true,
      panel: null,
    }));
  }

  showPaused(reason: PauseReason): void {
    uiActions.closePanel();
    this.clearTransient();
    uiStore.set((prev) => ({
      ...prev,
      screen: 'paused',
      pauseReason: reason,
    }));
  }

  showFailed(snapshot: MissionSnapshot): void {
    uiActions.closePanel();
    this.clearTransient();
    uiStore.set((prev) => ({
      ...prev,
      screen: 'failed',
      hudVisible: false,
      failedSnapshot: snapshot,
    }));
  }

  showComplete(snapshot: MissionSnapshot, stats: AfterActionStats, copy?: string): void {
    uiActions.closePanel();
    this.clearTransient();
    uiStore.set((prev) => ({
      ...prev,
      screen: 'complete',
      hudVisible: false,
      complete: { snapshot, stats, copy: copy ?? DEFAULT_COMPLETE_COPY },
    }));
  }

  /** Called every playing frame with a cheap value snapshot from main.ts. */
  update(snapshot: HudSnapshot): void {
    hudStore.set((prev) => ({ ...prev, snapshot }));
  }

  /** Brief X flash at the reticle when the player's round hits a hostile. */
  hitMarker(headshot = false, kill = false): void {
    uiActions.hitMarker(headshot, kill);
  }

  /** Entry in the kill feed when a hostile goes down. */
  killFeed(label: string, headshot = false): void {
    uiActions.killFeed(label, headshot);
  }

  /** Red edge flash when the player takes damage. */
  damageFlash(): void {
    uiActions.damageFlash();
  }

  setPrompt(prompt: InteractionPrompt | null): void {
    if (hudStore.get().prompt === prompt) return;
    hudStore.set((prev) => ({ ...prev, prompt }));
  }

  /** Rolling render stats shown only with ?debug=1. */
  setPerf(fps: number, triangles: number, calls: number): void {
    if (!hudStore.get().showPerf) return;
    hudStore.set((prev) => ({ ...prev, perf: { fps, tris: triangles, calls } }));
  }

  toast(message: string, tone: 'info' | 'success' | 'warn' = 'info'): void {
    uiActions.toast(message, tone);
  }
}
