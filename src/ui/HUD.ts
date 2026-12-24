import type {
  AfterActionStats,
  HudSnapshot,
  MissionSnapshot,
  PauseReason,
  PlayerSettings,
} from '../types';
import { hudStore, uiActions, uiHandlers, uiStore } from './store';
import { mountUi } from './mount';

/**
 * Facade for the React menu screens and the zero-HUD play layer. main.ts pushes
 * the slim snapshot and damage flashes; React renders the start screen, pause,
 * after-action reports, overlays and the in-play vignette/scope.
 */
export class HUD {
  onDeploy: () => void = () => {};
  onResume: () => void = () => {};
  onRestart: () => void = () => {};
  onMainMenu: () => void = () => {};
  onSettingsChange: (settings: PlayerSettings) => void = () => {};
  onSave: () => void = () => {};

  constructor() {
    mountUi();
    uiHandlers.onDeploy = () => this.onDeploy();
    uiHandlers.onResume = () => this.onResume();
    uiHandlers.onRestart = () => this.onRestart();
    uiHandlers.onMainMenu = () => this.onMainMenu();
    uiHandlers.onSettingsChange = (next) => this.onSettingsChange(next);
    uiHandlers.onSave = () => this.onSave();
  }

  /** One-line save status in the pause menu (empty hides it). */
  setSaveStatus(text: string): void {
    if (uiStore.get().saveStatus === text) return;
    uiStore.set((prev) => ({ ...prev, saveStatus: text }));
  }

  setSettings(settings: PlayerSettings): void {
    uiStore.set((prev) => ({ ...prev, settings }));
  }

  get isPanelOpen(): boolean {
    return uiStore.get().panel !== null;
  }

  showStart(): void {
    uiActions.closePanel();
    uiStore.set((prev) => ({
      ...prev,
      screen: 'start',
      hudVisible: false,
      panel: null,
    }));
  }

  showPlaying(): void {
    uiActions.closePanel();
    uiStore.set((prev) => ({
      ...prev,
      screen: 'playing',
      hudVisible: true,
      panel: null,
    }));
  }

  showPaused(reason: PauseReason): void {
    uiActions.closePanel();
    uiStore.set((prev) => ({
      ...prev,
      screen: 'paused',
      pauseReason: reason,
    }));
  }

  showFailed(snapshot: MissionSnapshot): void {
    uiActions.closePanel();
    uiStore.set((prev) => ({
      ...prev,
      screen: 'failed',
      hudVisible: false,
      failedSnapshot: snapshot,
    }));
  }

  showComplete(snapshot: MissionSnapshot, stats: AfterActionStats, copy: string): void {
    uiActions.closePanel();
    uiStore.set((prev) => ({
      ...prev,
      screen: 'complete',
      hudVisible: false,
      complete: { snapshot, stats, copy },
    }));
  }

  /** Called every playing frame with the slim snapshot used by the pause screen, vignette and scope. */
  update(snapshot: HudSnapshot): void {
    hudStore.set((prev) => ({ ...prev, snapshot }));
  }

  /** Red edge flash when the player takes damage. */
  damageFlash(): void {
    uiActions.damageFlash();
  }
}
