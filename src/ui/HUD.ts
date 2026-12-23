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
  onContinue: () => void = () => {};
  onSave: () => void = () => {};

  private readonly radioFeed: HTMLElement;
  private readonly consequenceNode: HTMLElement;
  private readonly radioItems: Array<{ id: number; sender: string; text: string; tone: string; timer: number }> = [];
  private radioSeq = 0;
  private readonly consequenceQueue: Array<{ text: string; tone: string }> = [];
  private consequenceTimer: number | undefined;

  constructor(_root: HTMLElement) {
    mountUi();
    uiHandlers.onDeploy = () => this.onDeploy();
    uiHandlers.onResume = () => this.onResume();
    uiHandlers.onRestart = () => this.onRestart();
    uiHandlers.onMainMenu = () => this.onMainMenu();
    uiHandlers.onSelectOperation = (id) => this.onSelectOperation(id);
    uiHandlers.onSettingsChange = (next) => this.onSettingsChange(next);
    uiHandlers.onContinue = () => this.onContinue();
    uiHandlers.onSave = () => this.onSave();

    // M5: radio feed and consequence banner live outside the React root so they
    // never fight the React tree for children.
    const radio = document.createElement('div');
    radio.id = 'hud-radio';
    radio.className = 'hud-radio';
    radio.setAttribute('aria-live', 'polite');
    const consequence = document.createElement('div');
    consequence.id = 'hud-consequence';
    consequence.className = 'hud-consequence';
    consequence.setAttribute('role', 'status');
    consequence.dataset.tone = 'info';
    document.body.append(radio, consequence);
    this.radioFeed = radio;
    this.consequenceNode = consequence;
  }

  /** Shows or hides the Continue button on the start screen. */
  setSaveAvailable(available: boolean, label = 'CONTINUE OPERATION'): void {
    const cur = uiStore.get();
    if (cur.saveAvailable === available && cur.continueLabel === label) return;
    uiStore.set((prev) => ({ ...prev, saveAvailable: available, continueLabel: label }));
  }

  /** One-line save status in the pause menu (empty hides it). */
  setSaveStatus(text: string): void {
    if (uiStore.get().saveStatus === text) return;
    uiStore.set((prev) => ({ ...prev, saveStatus: text }));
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

  /** Adds a radio transmission to the on-screen feed (last 4, each for 9 s). */
  radio(sender: string, text: string, tone: 'info' | 'success' | 'warn' = 'info'): void {
    const id = ++this.radioSeq;
    const item = { id, sender, text, tone, timer: 0 };
    this.radioItems.push(item);
    while (this.radioItems.length > 4) {
      const dropped = this.radioItems.shift();
      if (dropped) window.clearTimeout(dropped.timer);
    }
    item.timer = window.setTimeout(() => {
      const index = this.radioItems.findIndex((entry) => entry.id === id);
      if (index >= 0) this.radioItems.splice(index, 1);
      this.renderRadio();
    }, 9000);
    this.renderRadio();
  }

  private renderRadio(): void {
    this.radioFeed.innerHTML = this.radioItems
      .map(
        (item) => `
        <div class="hud-radio-item" data-tone="${item.tone}">
          <span class="hud-radio-sender">${item.sender}</span>
          <span class="hud-radio-text">${item.text}</span>
        </div>`,
      )
      .join('');
  }

  /** Shows a short consequence banner; messages queue and each shows for 3.4 s. */
  consequence(text: string, tone: 'info' | 'success' | 'warn' = 'info'): void {
    this.consequenceQueue.push({ text, tone });
    if (this.consequenceQueue.length > 4) this.consequenceQueue.shift();
    if (this.consequenceTimer === undefined) this.showNextConsequence();
  }

  private showNextConsequence(): void {
    const next = this.consequenceQueue.shift();
    if (!next) {
      this.consequenceTimer = undefined;
      return;
    }
    const node = this.consequenceNode;
    node.textContent = next.text;
    node.dataset.tone = next.tone;
    node.classList.remove('show');
    void node.offsetWidth;
    node.classList.add('show');
    this.consequenceTimer = window.setTimeout(() => {
      node.classList.remove('show');
      this.consequenceTimer = undefined;
      if (this.consequenceQueue.length > 0) this.showNextConsequence();
    }, 3400);
  }

  /** Clears the radio feed and consequence banner (new run / load). */
  clearFeeds(): void {
    for (const item of this.radioItems) window.clearTimeout(item.timer);
    this.radioItems.length = 0;
    this.consequenceQueue.length = 0;
    if (this.consequenceTimer !== undefined) {
      window.clearTimeout(this.consequenceTimer);
      this.consequenceTimer = undefined;
    }
    this.consequenceNode.classList.remove('show');
    this.renderRadio();
  }

  toast(message: string, tone: 'info' | 'success' | 'warn' = 'info'): void {
    uiActions.toast(message, tone);
  }
}
