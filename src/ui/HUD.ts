import type {
  AfterActionStats,
  HudSnapshot,
  InteractionPrompt,
  MissionSnapshot,
  PauseReason,
  PlayerSettings,
  Stance,
  ThreatLevel,
} from '../types';

const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

const STANCE_LABELS: Record<Stance, string> = {
  stand: 'STANDING',
  crouch: 'CROUCHED',
  prone: 'PRONE',
};

const THREAT_LABELS: Record<ThreatLevel, string> = {
  clear: 'UNDETECTED',
  suspicious: 'SUSPICIOUS',
  combat: 'CONTACT',
};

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

type MenuPanel = 'operations' | 'settings' | 'controls' | null;

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing UI element #${id}`);
  return node as T;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function setText(node: HTMLElement, value: string): void {
  if (node.textContent !== value) node.textContent = value;
}

const TEMPLATE = /* html */ `
  <div id="hud" class="hud hidden" aria-live="off">
    <div class="hud-top">
      <section class="hud-objective" aria-label="Current objective">
        <div class="hud-overline"><span class="hud-dot"></span> CURRENT OBJECTIVE <span id="hud-objective-index">01 / 04</span></div>
        <h2 id="hud-objective-title">Advance to the relay station</h2>
        <p id="hud-objective-detail">Move north along the valley road.</p>
        <div class="hud-objective-meta"><span id="hud-objective-distance">— M</span><span>TO OBJECTIVE</span></div>
      </section>

      <div class="hud-top-center">
        <div class="hud-compass" aria-label="Compass heading">
          <span class="compass-line"></span>
          <div class="compass-readout"><span id="hud-heading">000°</span><b id="hud-cardinal">N</b></div>
          <span class="compass-line"></span>
        </div>
        <div id="hud-threat" class="hud-threat" data-level="clear" aria-live="polite">
          <span class="threat-dot"></span>
          <b id="hud-threat-label">UNDETECTED</b>
          <span id="hud-threat-detail">NO CONTACTS</span>
        </div>
      </div>

      <div class="hud-timer" aria-label="Mission clock">
        <span>MISSION CLOCK</span>
        <b id="hud-timer">00:00</b>
      </div>
    </div>

    <div id="hud-crosshair" class="hud-crosshair" aria-hidden="true"><i></i></div>
    <div id="hud-hitmarker" class="hud-hitmarker" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    <div id="hud-damage" class="hud-damage" aria-hidden="true"></div>
    <div id="hud-suppress" class="hud-suppress" aria-hidden="true"></div>

    <div id="hud-vehicle-prompt" class="hud-vehicle-prompt hidden">
      <span class="prompt-key">F</span>
      <span class="veh-prompt-body"><small>ENTER VEHICLE</small><b id="hud-vehicle-prompt-label">M1151 LTV</b></span>
    </div>

    <div class="hud-bottom">
      <section class="hud-vitals" aria-label="Operator status">
        <div class="vital-row">
          <span class="vital-label">OPERATOR // HUNTER</span>
          <span id="hud-stance" class="stance-tag">STANDING</span>
        </div>
        <div class="stamina-row">
          <span class="vital-label">HEALTH</span>
          <div class="stamina-track blood"><i id="hud-health-fill"></i></div>
          <span id="hud-health-num" class="vital-num">100</span>
        </div>
        <div class="stamina-row">
          <span class="vital-label">STAMINA</span>
          <div class="stamina-track"><i id="hud-stamina-fill"></i></div>
          <span id="hud-stamina-num" class="vital-num">100</span>
        </div>
        <div id="hud-treat-row" class="stamina-row hidden">
          <span class="vital-label">TREAT</span>
          <div class="stamina-track treat-track"><i id="hud-treat-fill"></i></div>
          <span id="hud-treat-num" class="vital-num">0%</span>
        </div>
        <div class="vital-row med-row">
          <span id="hud-bleed" class="vital-label hud-bleed">NO WOUNDS</span>
          <span id="hud-comms" class="vital-label">RADIO OK</span>
        </div>
        <div class="vital-row med-row">
          <span class="vital-label">MEDKITS <b id="hud-medkits">2</b> // H</span>
          <span class="vital-label frag-label">FRAG <b id="hud-grenades">4</b> // G</span>
        </div>
        <div class="vital-row med-row">
          <span id="hud-squad" class="vital-label">BRAVO 3/3</span>
          <span id="hud-load" class="vital-label">LOAD — KG</span>
        </div>
      </section>

      <div id="hud-prompt" class="hud-prompt hidden" aria-live="polite">
        <div class="prompt-key">E</div>
        <div class="prompt-body">
          <span id="hud-prompt-hint" class="prompt-caption">HOLD TO INTERACT</span>
          <strong id="hud-prompt-label">Start generator</strong>
          <div class="prompt-track"><i id="hud-prompt-fill"></i></div>
        </div>
      </div>

      <section class="hud-right" aria-label="Weapon and controls">
        <div id="hud-vehicle" class="hud-vehicle hidden">
          <div class="veh-head"><span id="hud-veh-name">M1151 LTV</span><span id="hud-veh-seat" class="veh-seat">DRIVER</span></div>
          <div class="veh-row">
            <b id="hud-veh-speed">0</b><span class="veh-unit">KM/H</span>
            <div class="veh-hp"><i id="hud-veh-hp"></i></div>
          </div>
          <div id="hud-veh-hint" class="veh-hint">F EXIT · Q SEAT</div>
        </div>
        <div id="hud-weapon-panel" class="hud-weapon">
          <div class="weapon-head">
            <span id="hud-weapon-name">MK18 CARBINE</span>
            <span id="hud-weapon-mode" class="weapon-mode">AUTO</span>
          </div>
          <div class="weapon-ammo">
            <b id="hud-ammo-mag">30</b>
            <span class="weapon-sep">/</span>
            <span id="hud-ammo-reserve">150</span>
            <small id="hud-ammo-state">READY</small>
          </div>
          <div class="weapon-reload"><i id="hud-reload-fill"></i></div>
          <div id="hud-weapon-slots" class="weapon-slots"></div>
        </div>
        <div class="hud-controls">LMB FIRE · RMB AIM · R RELOAD · B MODE · 1–5 WEAPONS · G FRAG · V VIEW<br />F VEHICLE · H MEDKIT · Q ORDERS · TAB MAP · I INVENTORY · J CONTRACTS · L JOURNAL · ESC PAUSE</div>
      </section>
    </div>

    <div id="hud-radio" class="hud-radio" aria-live="polite"></div>
    <div id="hud-consequence" class="hud-consequence" role="status" data-tone="info"></div>
    <div id="hud-toast" class="hud-toast" role="status"></div>
  </div>

  <section id="screen-start" class="screen screen-start">
    <div class="start-inner">
      <div class="kicker">TASK FORCE 7 // OPERATION BUILD 0.3</div>
      <h1 class="title">IRON<span>VEIL</span></h1>
      <p class="lede">A low-poly tactical military sandbox in the browser. Fight through Duskwatch Valley with your squad, drive trucks, armour and a helicopter, and complete the operation.</p>

      <div class="stack" aria-label="Technology stack">
        <span class="chip">Three.js <em>render</em></span>
        <span class="chip">Rapier 3D <em>physics</em></span>
        <span class="chip">Tone.js <em>audio</em></span>
        <span class="chip">Day / night cycle</span>
        <span class="chip">Vehicles</span>
      </div>

      <div class="start-controls" aria-label="Controls">
        <div><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd><span>Move / drive</span></div>
        <div><kbd>Mouse</kbd><span>Look</span></div>
        <div><kbd>LMB</kbd><kbd>RMB</kbd><span>Fire / aim</span></div>
        <div><kbd>R</kbd><kbd>B</kbd><span>Reload / fire mode</span></div>
        <div><kbd>1</kbd>–<kbd>5</kbd><span>Weapons</span></div>
        <div><kbd>G</kbd><span>Throw grenade</span></div>
        <div><kbd>V</kbd><span>First / third person</span></div>
        <div><kbd>Shift</kbd><span>Sprint</span></div>
        <div><kbd>C</kbd><kbd>Z</kbd><span>Crouch / prone</span></div>
        <div><kbd>Space</kbd><span>Jump / climb</span></div>
        <div><kbd>E</kbd><span>Hold to interact</span></div>
        <div><kbd>F</kbd><span>Enter / exit vehicle</span></div>
        <div><kbd>Q</kbd><span>Orders / switch seat</span></div>
        <div><kbd>H</kbd><span>Medkit</span></div>
        <div><kbd>Tab</kbd><kbd>M</kbd><span>Tactical map</span></div>
        <div><kbd>I</kbd><span>Inventory</span></div>
        <div><kbd>J</kbd><span>Contracts</span></div>
        <div><kbd>L</kbd><span>Field journal</span></div>
        <div><kbd>Esc</kbd><span>Pause</span></div>
      </div>

      <div class="menu-actions">
        <button id="btn-continue" class="btn btn-primary hidden" type="button">
          <span class="btn-tag">↻</span><span id="btn-continue-label">CONTINUE OPERATION</span><span class="btn-arrow">→</span>
        </button>
        <button id="btn-deploy" class="btn btn-primary" type="button">
          <span class="btn-tag">01</span><span id="btn-deploy-label">DEPLOY // VALLEY RELAY</span><span class="btn-arrow">→</span>
        </button>
        <button id="btn-operations" class="btn" type="button">OPERATIONS</button>
        <button id="btn-settings" class="btn" type="button">SETTINGS</button>
        <button id="btn-controls" class="btn" type="button">CONTROLS</button>
      </div>
      <p class="fineprint">Desktop only · mouse and keyboard · WebGL 2 · headphones recommended</p>
    </div>

    <aside class="start-aside">
      <div class="aside-head"><span class="pulse-dot"></span> SITREP // DUSKWATCH VALLEY</div>
      <div class="aside-grid">
        <div><span>OPERATION</span><b id="aside-title">Valley Relay</b></div>
        <div><span>PRIMARY</span><b id="aside-primary">Restore the relay</b></div>
        <div><span>EXFIL</span><b id="aside-exfil">West ridge pickup</b></div>
        <div><span>HOSTILES</span><b>Infantry patrols</b></div>
      </div>
      <p id="aside-note" class="aside-note">Operation build 0.3. Ballistic weapons, five weapon classes, grenades, hostile cover AI, a friendly Bravo squad, drivable vehicles and helicopter, day/night cycle, weather and the tactical map are live. Use cover. Sprint only when you must.</p>
    </aside>

    <footer class="start-footer"><span>IRONVEIL // TF-7</span><span>OPERATION 0.3 // TYPESCRIPT</span></footer>
  </section>

  <section id="screen-pause" class="screen screen-modal hidden" role="dialog" aria-modal="true" aria-labelledby="pause-title">
    <div class="modal-card">
      <div class="overline">OPERATION SUSPENDED</div>
      <h2 id="pause-title">PAUSED</h2>
      <p id="pause-reason" class="modal-copy">Take a breath. The valley will wait.</p>
      <div class="modal-actions">
        <button id="btn-resume" class="btn btn-primary" type="button"><span class="btn-tag">▶</span>RESUME OPERATION</button>
        <button id="btn-save-pause" class="btn" type="button"><span class="btn-tag">▼</span>SAVE GAME</button>
        <button id="btn-restart-paused" class="btn" type="button">RESTART</button>
        <button id="btn-settings-pause" class="btn" type="button">SETTINGS</button>
        <button id="btn-main-menu" class="btn" type="button">MAIN MENU</button>
      </div>
      <p id="pause-save-status" class="panel-note save-status"></p>
      <div class="keystrip">
        <span><kbd>WASD</kbd> MOVE</span>
        <span><kbd>SHIFT</kbd> SPRINT</span>
        <span><kbd>LMB</kbd> FIRE</span>
        <span><kbd>RMB</kbd> AIM</span>
        <span><kbd>R</kbd> RELOAD</span>
        <span><kbd>G</kbd> FRAG</span>
        <span><kbd>V</kbd> VIEW</span>
        <span><kbd>F</kbd> VEHICLE</span>
        <span><kbd>H</kbd> MEDKIT</span>
        <span><kbd>Q</kbd> ORDERS</span>
        <span><kbd>TAB</kbd> MAP</span>
        <span><kbd>I</kbd> INVENTORY</span>
        <span><kbd>J</kbd> CONTRACTS</span>
        <span><kbd>L</kbd> JOURNAL</span>
        <span><kbd>ESC</kbd> PAUSE</span>
      </div>
    </div>
  </section>

  <section id="screen-failed" class="screen screen-modal hidden" role="dialog" aria-modal="true" aria-labelledby="failed-title">
    <div class="modal-card failed-card">
      <div class="overline danger">SIGNAL LOST // AFTER-ACTION REPORT</div>
      <h2 id="failed-title">MISSION <span>FAILED</span></h2>
      <p id="failed-reason" class="modal-copy">The operation could not be completed.</p>
      <div class="modal-actions">
        <button id="btn-restart-failed" class="btn btn-primary" type="button"><span class="btn-tag">↻</span>RETRY OPERATION</button>
        <button id="btn-main-menu-failed" class="btn" type="button">MAIN MENU</button>
      </div>
    </div>
  </section>

  <section id="screen-complete" class="screen screen-modal hidden" role="dialog" aria-modal="true" aria-labelledby="complete-title">
    <div class="modal-card complete-card">
      <div class="overline success"><span class="pulse-dot"></span> AFTER-ACTION REPORT</div>
      <h2 id="complete-title">MISSION <span>COMPLETE</span></h2>
      <p id="complete-copy" class="modal-copy">Relay restored. You are clear of the station and on the way out of the valley.</p>
      <div class="stat-row four">
        <div><span>TIME IN FIELD</span><b id="complete-time">00:00</b></div>
        <div><span>OBJECTIVES</span><b id="complete-objectives">04 / 04</b></div>
        <div><span>HOSTILES DOWN</span><b id="complete-kills">0</b></div>
        <div><span>BRAVO</span><b id="complete-squad">3 / 3</b></div>
      </div>
      <div class="modal-actions">
        <button id="btn-restart-complete" class="btn btn-primary" type="button"><span class="btn-tag">↻</span>RUN IT AGAIN</button>
        <button id="btn-main-menu-complete" class="btn" type="button">MAIN MENU</button>
      </div>
    </div>
  </section>

  <section id="panel-operations" class="screen screen-modal hidden" role="dialog" aria-modal="true" aria-labelledby="operations-title">
    <div class="modal-card panel-card">
      <div class="overline">DUSKWATCH VALLEY // MISSION SELECT</div>
      <h2 id="operations-title">OPERATIONS</h2>
      <div id="operations-list" class="op-list"></div>
      <div class="modal-actions">
        <button id="btn-operations-back" class="btn" type="button">← BACK</button>
      </div>
    </div>
  </section>

  <section id="panel-settings" class="screen screen-modal hidden" role="dialog" aria-modal="true" aria-labelledby="settings-title">
    <div class="modal-card panel-card">
      <div class="overline">OPERATOR PREFERENCES</div>
      <h2 id="settings-title">SETTINGS</h2>
      <div class="settings-grid">
        <label class="setting-row"><span>MOUSE SENSITIVITY <b id="set-sens-val">0.0022</b></span><input id="set-sens" type="range" min="0.0008" max="0.005" step="0.0001" /></label>
        <label class="setting-row"><span>FIELD OF VIEW <b id="set-fov-val">78°</b></span><input id="set-fov" type="range" min="60" max="100" step="1" /></label>
        <label class="setting-row"><span>MASTER VOLUME <b id="set-vol-val">70%</b></span><input id="set-vol" type="range" min="0" max="1" step="0.05" /></label>
        <label class="setting-row"><span>RENDER SCALE <b id="set-scale-val">100%</b></span><input id="set-scale" type="range" min="0.5" max="1" step="0.05" /></label>
        <label class="setting-check"><input id="set-invert" type="checkbox" /><span>INVERT MOUSE Y</span></label>
        <label class="setting-check"><input id="set-shadows" type="checkbox" /><span>SUN SHADOWS</span></label>
      </div>
      <p class="panel-note">Settings apply immediately and are saved in this browser.</p>
      <div class="modal-actions">
        <button id="btn-settings-back" class="btn" type="button">← BACK</button>
      </div>
    </div>
  </section>

  <section id="panel-controls" class="screen screen-modal hidden" role="dialog" aria-modal="true" aria-labelledby="controls-title">
    <div class="modal-card panel-card">
      <div class="overline">FIELD MANUAL // INPUT</div>
      <h2 id="controls-title">CONTROLS</h2>
      <div class="controls-table">
        <div><span class="keys"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></span><span>Move on foot. In vehicles: throttle / brake / steer. In the helicopter: W forward, S back, A / D yaw, Space climb, C / Ctrl descend.</span></div>
        <div><span class="keys"><kbd>Mouse</kbd></span><span>Look and aim. Move the mouse on the tactical map to move the cursor.</span></div>
        <div><span class="keys"><kbd>LMB</kbd><kbd>RMB</kbd></span><span>Fire / aim down sights. In the gunner seat: fire the turret. On the map: LMB places a waypoint.</span></div>
        <div><span class="keys"><kbd>Shift</kbd><kbd>Space</kbd></span><span>Sprint / jump. Space also climbs in the helicopter.</span></div>
        <div><span class="keys"><kbd>C</kbd><kbd>Z</kbd></span><span>Crouch (or tap Ctrl) / go prone.</span></div>
        <div><span class="keys"><kbd>R</kbd><kbd>B</kbd></span><span>Reload / change fire mode.</span></div>
        <div><span class="keys"><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd><kbd>4</kbd><kbd>5</kbd></span><span>Carbine, SMG, light machine gun, marksman rifle, sidearm.</span></div>
        <div><span class="keys"><kbd>G</kbd></span><span>Throw a fragmentation grenade.</span></div>
        <div><span class="keys"><kbd>V</kbd></span><span>First-person / third-person camera (aiming always uses the sights).</span></div>
        <div><span class="keys"><kbd>E</kbd></span><span>Hold to interact with the generator, terminal or supply cache.</span></div>
        <div><span class="keys"><kbd>F</kbd></span><span>Enter or exit the nearest vehicle. Land the helicopter before exiting.</span></div>
        <div><span class="keys"><kbd>Q</kbd></span><span>Squad orders on foot (then 1–4). In a vehicle: switch seat.</span></div>
        <div><span class="keys"><kbd>H</kbd></span><span>Use a medkit.</span></div>
        <div><span class="keys"><kbd>Tab</kbd><kbd>M</kbd><kbd>-</kbd><kbd>+</kbd></span><span>Tactical map (Tab: local zoom, M: overview). Minus / plus or the mouse wheel zooms.</span></div>
        <div><span class="keys"><kbd>I</kbd></span><span>Inventory: weapons, ammunition, medical supplies, grenades.</span></div>
        <div><span class="keys"><kbd>J</kbd></span><span>Contract board: view offers and active contracts. Digits 1–4 accept an offer.</span></div>
        <div><span class="keys"><kbd>L</kbd></span><span>Field journal: world events, sector control, loyalty and standing.</span></div>
        <div><span class="keys"><kbd>Esc</kbd></span><span>Pause menu (resume, restart, settings, main menu).</span></div>
      </div>
      <div class="modal-actions">
        <button id="btn-controls-back" class="btn" type="button">← BACK</button>
      </div>
    </div>
  </section>
`;

/**
 * Diegetic heads-up display and menu screens: objective, compass, threat banner,
 * health, stamina, medkits, grenades, squad, weapon or vehicle panel, prompts,
 * hit/damage feedback, plus main menu, operations, settings, controls, pause and
 * after-action screens. It renders DOM only; main.ts owns all state.
 */
export class HUD {
  onDeploy: () => void = () => {};
  onResume: () => void = () => {};
  onRestart: () => void = () => {};
  onMainMenu: () => void = () => {};
  onSelectOperation: (id: string) => void = () => {};
  onContinue: () => void = () => {};
  onSave: () => void = () => {};
  onSettingsChange: (settings: PlayerSettings) => void = () => {};
  onPanelBack: () => void = () => {};

  private readonly dom: {
    app: HTMLDivElement;
    hud: HTMLDivElement;
    screenStart: HTMLElement;
    screenPause: HTMLElement;
    screenFailed: HTMLElement;
    screenComplete: HTMLElement;
    panelOperations: HTMLElement;
    panelSettings: HTMLElement;
    panelControls: HTMLElement;
    operationsList: HTMLElement;
    objectiveIndex: HTMLElement;
    objectiveTitle: HTMLElement;
    objectiveDetail: HTMLElement;
    objectiveDistance: HTMLElement;
    timer: HTMLElement;
    heading: HTMLElement;
    cardinal: HTMLElement;
    threat: HTMLElement;
    threatLabel: HTMLElement;
    threatDetail: HTMLElement;
    stance: HTMLElement;
    healthFill: HTMLElement;
    healthNum: HTMLElement;
    staminaFill: HTMLElement;
    staminaNum: HTMLElement;
    medkits: HTMLElement;
    grenades: HTMLElement;
    squad: HTMLElement;
    weaponPanel: HTMLElement;
    weaponName: HTMLElement;
    weaponMode: HTMLElement;
    ammoMag: HTMLElement;
    ammoReserve: HTMLElement;
    ammoState: HTMLElement;
    reloadFill: HTMLElement;
    slots: HTMLElement;
    vehicle: HTMLElement;
    vehName: HTMLElement;
    vehSeat: HTMLElement;
    vehSpeed: HTMLElement;
    vehHp: HTMLElement;
    vehHint: HTMLElement;
    vehiclePrompt: HTMLElement;
    vehiclePromptLabel: HTMLElement;
    crosshair: HTMLElement;
    hitMarker: HTMLElement;
    damage: HTMLElement;
    suppress: HTMLElement;
    treatRow: HTMLElement;
    treatFill: HTMLElement;
    treatNum: HTMLElement;
    bleed: HTMLElement;
    comms: HTMLElement;
    load: HTMLElement;
    radioFeed: HTMLElement;
    consequence: HTMLElement;
    prompt: HTMLElement;
    promptHint: HTMLElement;
    promptLabel: HTMLElement;
    promptFill: HTMLElement;
    toast: HTMLElement;
    pauseReason: HTMLElement;
    failedReason: HTMLElement;
    completeCopy: HTMLElement;
    completeTime: HTMLElement;
    completeObjectives: HTMLElement;
    completeKills: HTMLElement;
    completeSquad: HTMLElement;
    asideTitle: HTMLElement;
    asidePrimary: HTMLElement;
    asideExfil: HTMLElement;
    asideNote: HTMLElement;
    deployLabel: HTMLElement;
    btnContinue: HTMLButtonElement;
    btnContinueLabel: HTMLElement;
    pauseSaveStatus: HTMLElement;
    setSens: HTMLInputElement;
    setFov: HTMLInputElement;
    setVol: HTMLInputElement;
    setScale: HTMLInputElement;
    setInvert: HTMLInputElement;
    setShadows: HTMLInputElement;
  };

  private toastTimer: number | undefined;
  private readonly radioItems: Array<{ id: number; sender: string; text: string; tone: string; timer: number }> = [];
  private radioSeq = 0;
  private readonly consequenceQueue: Array<{ text: string; tone: string }> = [];
  private consequenceTimer: number | undefined;
  private hitMarkerTimer: number | undefined;
  private damageTimer: number | undefined;
  private promptVisible = false;
  private vehiclePromptText = '';
  private slotKey = '';
  private activePanel: MenuPanel = null;
  private settingsFromPause = false;

  constructor(root: HTMLElement) {
    root.innerHTML = TEMPLATE;
    this.dom = {
      app: el<HTMLDivElement>('app'),
      hud: el<HTMLDivElement>('hud'),
      screenStart: el<HTMLElement>('screen-start'),
      screenPause: el<HTMLElement>('screen-pause'),
      screenFailed: el<HTMLElement>('screen-failed'),
      screenComplete: el<HTMLElement>('screen-complete'),
      panelOperations: el<HTMLElement>('panel-operations'),
      panelSettings: el<HTMLElement>('panel-settings'),
      panelControls: el<HTMLElement>('panel-controls'),
      operationsList: el<HTMLElement>('operations-list'),
      objectiveIndex: el<HTMLElement>('hud-objective-index'),
      objectiveTitle: el<HTMLElement>('hud-objective-title'),
      objectiveDetail: el<HTMLElement>('hud-objective-detail'),
      objectiveDistance: el<HTMLElement>('hud-objective-distance'),
      timer: el<HTMLElement>('hud-timer'),
      heading: el<HTMLElement>('hud-heading'),
      cardinal: el<HTMLElement>('hud-cardinal'),
      threat: el<HTMLElement>('hud-threat'),
      threatLabel: el<HTMLElement>('hud-threat-label'),
      threatDetail: el<HTMLElement>('hud-threat-detail'),
      stance: el<HTMLElement>('hud-stance'),
      healthFill: el<HTMLElement>('hud-health-fill'),
      healthNum: el<HTMLElement>('hud-health-num'),
      staminaFill: el<HTMLElement>('hud-stamina-fill'),
      staminaNum: el<HTMLElement>('hud-stamina-num'),
      medkits: el<HTMLElement>('hud-medkits'),
      grenades: el<HTMLElement>('hud-grenades'),
      squad: el<HTMLElement>('hud-squad'),
      weaponPanel: el<HTMLElement>('hud-weapon-panel'),
      weaponName: el<HTMLElement>('hud-weapon-name'),
      weaponMode: el<HTMLElement>('hud-weapon-mode'),
      ammoMag: el<HTMLElement>('hud-ammo-mag'),
      ammoReserve: el<HTMLElement>('hud-ammo-reserve'),
      ammoState: el<HTMLElement>('hud-ammo-state'),
      reloadFill: el<HTMLElement>('hud-reload-fill'),
      slots: el<HTMLElement>('hud-weapon-slots'),
      vehicle: el<HTMLElement>('hud-vehicle'),
      vehName: el<HTMLElement>('hud-veh-name'),
      vehSeat: el<HTMLElement>('hud-veh-seat'),
      vehSpeed: el<HTMLElement>('hud-veh-speed'),
      vehHp: el<HTMLElement>('hud-veh-hp'),
      vehHint: el<HTMLElement>('hud-veh-hint'),
      vehiclePrompt: el<HTMLElement>('hud-vehicle-prompt'),
      vehiclePromptLabel: el<HTMLElement>('hud-vehicle-prompt-label'),
      crosshair: el<HTMLElement>('hud-crosshair'),
      hitMarker: el<HTMLElement>('hud-hitmarker'),
      damage: el<HTMLElement>('hud-damage'),
      suppress: el<HTMLElement>('hud-suppress'),
      treatRow: el<HTMLElement>('hud-treat-row'),
      treatFill: el<HTMLElement>('hud-treat-fill'),
      treatNum: el<HTMLElement>('hud-treat-num'),
      bleed: el<HTMLElement>('hud-bleed'),
      comms: el<HTMLElement>('hud-comms'),
      load: el<HTMLElement>('hud-load'),
      radioFeed: el<HTMLElement>('hud-radio'),
      consequence: el<HTMLElement>('hud-consequence'),
      prompt: el<HTMLElement>('hud-prompt'),
      promptHint: el<HTMLElement>('hud-prompt-hint'),
      promptLabel: el<HTMLElement>('hud-prompt-label'),
      promptFill: el<HTMLElement>('hud-prompt-fill'),
      toast: el<HTMLElement>('hud-toast'),
      pauseReason: el<HTMLElement>('pause-reason'),
      failedReason: el<HTMLElement>('failed-reason'),
      completeCopy: el<HTMLElement>('complete-copy'),
      completeTime: el<HTMLElement>('complete-time'),
      completeObjectives: el<HTMLElement>('complete-objectives'),
      completeKills: el<HTMLElement>('complete-kills'),
      completeSquad: el<HTMLElement>('complete-squad'),
      asideTitle: el<HTMLElement>('aside-title'),
      asidePrimary: el<HTMLElement>('aside-primary'),
      asideExfil: el<HTMLElement>('aside-exfil'),
      asideNote: el<HTMLElement>('aside-note'),
      deployLabel: el<HTMLElement>('btn-deploy-label'),
      btnContinue: el<HTMLButtonElement>('btn-continue'),
      btnContinueLabel: el<HTMLElement>('btn-continue-label'),
      pauseSaveStatus: el<HTMLElement>('pause-save-status'),
      setSens: el<HTMLInputElement>('set-sens'),
      setFov: el<HTMLInputElement>('set-fov'),
      setVol: el<HTMLInputElement>('set-vol'),
      setScale: el<HTMLInputElement>('set-scale'),
      setInvert: el<HTMLInputElement>('set-invert'),
      setShadows: el<HTMLInputElement>('set-shadows'),
    };

    // --- buttons -----------------------------------------------------------
    el<HTMLButtonElement>('btn-deploy').addEventListener('click', () => this.onDeploy());
    el<HTMLButtonElement>('btn-continue').addEventListener('click', () => this.onContinue());
    el<HTMLButtonElement>('btn-save-pause').addEventListener('click', () => this.onSave());
    el<HTMLButtonElement>('btn-resume').addEventListener('click', () => this.onResume());
    el<HTMLButtonElement>('btn-restart-paused').addEventListener('click', () => this.onRestart());
    el<HTMLButtonElement>('btn-restart-failed').addEventListener('click', () => this.onRestart());
    el<HTMLButtonElement>('btn-restart-complete').addEventListener('click', () => this.onRestart());
    el<HTMLButtonElement>('btn-main-menu').addEventListener('click', () => this.onMainMenu());
    el<HTMLButtonElement>('btn-main-menu-failed').addEventListener('click', () => this.onMainMenu());
    el<HTMLButtonElement>('btn-main-menu-complete').addEventListener('click', () => this.onMainMenu());

    el<HTMLButtonElement>('btn-operations').addEventListener('click', () => {
      this.openPanel('operations');
    });
    el<HTMLButtonElement>('btn-settings').addEventListener('click', () => this.openSettings(false));
    el<HTMLButtonElement>('btn-settings-pause').addEventListener('click', () => this.openSettings(true));
    el<HTMLButtonElement>('btn-controls').addEventListener('click', () => this.openPanel('controls'));
    el<HTMLButtonElement>('btn-operations-back').addEventListener('click', () => this.closePanel());
    el<HTMLButtonElement>('btn-controls-back').addEventListener('click', () => this.closePanel());
    el<HTMLButtonElement>('btn-settings-back').addEventListener('click', () => this.closePanel());

    for (const input of [this.dom.setSens, this.dom.setFov, this.dom.setVol, this.dom.setScale, this.dom.setInvert, this.dom.setShadows]) {
      input.addEventListener('input', () => this.emitSettings());
      input.addEventListener('change', () => this.emitSettings());
    }
  }

  // -------------------------------------------------------------------------
  // Menu content
  // -------------------------------------------------------------------------

  setOperations(operations: OperationCard[]): void {
    this.dom.operationsList.innerHTML = operations
      .map(
        (op, index) => /* html */ `
        <article class="op-card" data-op="${op.id}">
          <div class="op-head"><span class="op-index">${String(index + 1).padStart(2, '0')}</span><h3>${op.title}</h3></div>
          <p>${op.summary}</p>
          <ul>${op.objectives.map((line) => `<li>${line}</li>`).join('')}</ul>
          <button class="btn btn-primary op-start" type="button" data-op="${op.id}">DEPLOY</button>
        </article>`,
      )
      .join('');
    this.dom.operationsList.querySelectorAll<HTMLButtonElement>('.op-start').forEach((button) => {
      button.addEventListener('click', () => {
        const id = button.dataset.op;
        if (!id) return;
        this.closePanel();
        this.onSelectOperation(id);
      });
    });
  }

  /** Shows or hides the Continue button on the start screen. */
  setSaveAvailable(available: boolean, label = 'CONTINUE OPERATION'): void {
    this.dom.btnContinue.classList.toggle('hidden', !available);
    setText(this.dom.btnContinueLabel, label);
  }

  /** One-line save status in the pause menu (empty hides it). */
  setSaveStatus(text: string): void {
    setText(this.dom.pauseSaveStatus, text);
  }

  setBriefing(briefing: BriefingInfo): void {
    setText(this.dom.asideTitle, briefing.title);
    setText(this.dom.asidePrimary, briefing.primary);
    setText(this.dom.asideExfil, briefing.exfil);
    setText(this.dom.asideNote, briefing.note);
    setText(this.dom.deployLabel, briefing.deployLabel);
  }

  setSettings(settings: PlayerSettings): void {
    this.dom.setSens.value = String(settings.sensitivity);
    this.dom.setFov.value = String(settings.fov);
    this.dom.setVol.value = String(settings.masterVolume);
    this.dom.setScale.value = String(settings.renderScale);
    this.dom.setInvert.checked = settings.invertY;
    this.dom.setShadows.checked = settings.shadows;
    this.updateSettingLabels(settings);
  }

  private updateSettingLabels(settings: PlayerSettings): void {
    setText(el<HTMLElement>('set-sens-val'), settings.sensitivity.toFixed(4));
    setText(el<HTMLElement>('set-fov-val'), `${Math.round(settings.fov)}°`);
    setText(el<HTMLElement>('set-vol-val'), `${Math.round(settings.masterVolume * 100)}%`);
    setText(el<HTMLElement>('set-scale-val'), `${Math.round(settings.renderScale * 100)}%`);
  }

  private emitSettings(): void {
    const settings: PlayerSettings = {
      sensitivity: Number(this.dom.setSens.value) || 0.0022,
      invertY: this.dom.setInvert.checked,
      fov: Number(this.dom.setFov.value) || 78,
      masterVolume: Number(this.dom.setVol.value),
      shadows: this.dom.setShadows.checked,
      renderScale: Number(this.dom.setScale.value) || 1,
    };
    this.updateSettingLabels(settings);
    this.onSettingsChange(settings);
  }

  private openSettings(fromPause: boolean): void {
    this.settingsFromPause = fromPause;
    this.openPanel('settings');
  }

  private openPanel(panel: Exclude<MenuPanel, null>): void {
    this.activePanel = panel;
    this.dom.panelOperations.classList.toggle('hidden', panel !== 'operations');
    this.dom.panelSettings.classList.toggle('hidden', panel !== 'settings');
    this.dom.panelControls.classList.toggle('hidden', panel !== 'controls');
    if (this.settingsFromPause) this.dom.screenPause.classList.add('hidden');
    this.onPanelBack();
  }

  private closePanel(): void {
    const wasSettingsFromPause = this.activePanel === 'settings' && this.settingsFromPause;
    this.activePanel = null;
    this.settingsFromPause = false;
    this.dom.panelOperations.classList.add('hidden');
    this.dom.panelSettings.classList.add('hidden');
    this.dom.panelControls.classList.add('hidden');
    if (wasSettingsFromPause) {
      this.dom.screenPause.classList.remove('hidden');
      el<HTMLButtonElement>('btn-resume').focus({ preventScroll: true });
    }
  }

  get isPanelOpen(): boolean {
    return this.activePanel !== null;
  }

  // -------------------------------------------------------------------------
  // Screens
  // -------------------------------------------------------------------------

  private showScreen(name: 'start' | 'pause' | 'failed' | 'complete' | null): void {
    this.dom.screenStart.classList.toggle('hidden', name !== 'start');
    this.dom.screenPause.classList.toggle('hidden', name !== 'pause');
    this.dom.screenFailed.classList.toggle('hidden', name !== 'failed');
    this.dom.screenComplete.classList.toggle('hidden', name !== 'complete');
  }

  private clearTransient(): void {
    if (this.hitMarkerTimer !== undefined) {
      window.clearTimeout(this.hitMarkerTimer);
      this.hitMarkerTimer = undefined;
    }
    if (this.damageTimer !== undefined) {
      window.clearTimeout(this.damageTimer);
      this.damageTimer = undefined;
    }
    this.dom.hitMarker.classList.remove('show');
    this.dom.damage.classList.remove('hit');
  }

  showStart(): void {
    this.closePanel();
    this.showScreen('start');
    this.dom.hud.classList.add('hidden');
    this.dom.app.classList.remove('is-playing');
    this.clearTransient();
    this.setPrompt(null);
  }

  showPlaying(): void {
    this.closePanel();
    this.showScreen(null);
    this.dom.hud.classList.remove('hidden');
    this.dom.app.classList.add('is-playing');
    this.clearTransient();
  }

  showPaused(reason: PauseReason, keepPanel = false): void {
    if (!keepPanel) this.closePanel();
    this.showScreen('pause');
    this.dom.app.classList.remove('is-playing');
    this.dom.pauseReason.textContent = this.pauseCopy(reason);
    this.setPrompt(null);
    if (!keepPanel) el<HTMLButtonElement>('btn-resume').focus({ preventScroll: true });
  }

  private pauseCopy(reason: PauseReason): string {
    switch (reason) {
      case 'lock':
        return 'Mouse released. Resume to take control again.';
      case 'error':
        return 'The browser did not grant mouse capture. Click Resume to try again.';
      default:
        return 'Take a breath. The valley will wait.';
    }
  }

  showFailed(snapshot: MissionSnapshot): void {
    this.closePanel();
    this.showScreen('failed');
    this.dom.app.classList.remove('is-playing');
    this.clearTransient();
    this.setPrompt(null);
    this.dom.failedReason.textContent = snapshot.reason ?? 'The operation could not be completed.';
    el<HTMLButtonElement>('btn-restart-failed').focus({ preventScroll: true });
  }

  showComplete(snapshot: MissionSnapshot, stats: AfterActionStats, copy?: string): void {
    this.closePanel();
    this.showScreen('complete');
    this.dom.app.classList.remove('is-playing');
    this.clearTransient();
    this.setPrompt(null);
    if (copy) this.dom.completeCopy.textContent = copy;
    this.dom.completeTime.textContent = formatTime(snapshot.elapsed);
    const total = String(snapshot.objectives.length).padStart(2, '0');
    this.dom.completeObjectives.textContent = `${total} / ${total}`;
    this.dom.completeKills.textContent = String(stats.kills);
    this.dom.completeSquad.textContent = `${stats.squadAlive} / ${stats.squadTotal}`;
    el<HTMLButtonElement>('btn-restart-complete').focus({ preventScroll: true });
  }

  /** Called every playing frame with a cheap value snapshot from main.ts. */
  update(snapshot: HudSnapshot): void {
    const index = Math.min(snapshot.objectiveIndex + 1, Math.max(snapshot.objectiveTotal, 1));
    const total = Math.max(snapshot.objectiveTotal, 1);

    setText(this.dom.objectiveIndex, `${String(index).padStart(2, '0')} / ${String(total).padStart(2, '0')}`);
    setText(this.dom.objectiveTitle, snapshot.objectiveTitle);
    setText(this.dom.objectiveDetail, snapshot.objectiveDetail);
    setText(
      this.dom.objectiveDistance,
      snapshot.objectiveDistance === null ? '— M' : `${Math.max(0, Math.round(snapshot.objectiveDistance))} M`,
    );
    setText(this.dom.timer, formatTime(snapshot.elapsed));

    const heading = ((snapshot.heading % 360) + 360) % 360;
    setText(this.dom.heading, `${String(Math.round(heading) % 360).padStart(3, '0')}°`);
    setText(this.dom.cardinal, CARDINALS[Math.round(heading / 45) % 8]);

    // --- threat banner -----------------------------------------------------
    setText(this.dom.threatLabel, THREAT_LABELS[snapshot.threat]);
    setText(this.dom.threatDetail, snapshot.threatDetail);
    if (this.dom.threat.dataset.level !== snapshot.threat) this.dom.threat.dataset.level = snapshot.threat;

    // --- vitals ------------------------------------------------------------
    const stanceLabel = snapshot.vehicle ? 'IN VEHICLE' : snapshot.sprinting ? 'SPRINT' : STANCE_LABELS[snapshot.stance];
    setText(this.dom.stance, stanceLabel);
    this.dom.stance.dataset.stance = snapshot.sprinting ? 'sprint' : snapshot.stance;

    const health = clamp(snapshot.health, 0, snapshot.maxHealth);
    const healthPct = snapshot.maxHealth > 0 ? (health / snapshot.maxHealth) * 100 : 0;
    setText(this.dom.healthNum, String(Math.round(health)));
    this.dom.healthFill.style.width = `${healthPct.toFixed(1)}%`;
    this.dom.healthFill.classList.toggle('is-low', healthPct < 30);
    this.dom.healthFill.classList.toggle('is-mid', healthPct >= 30 && healthPct < 60);

    const stamina = clamp(snapshot.stamina, 0, 100);
    setText(this.dom.staminaNum, String(Math.round(stamina)));
    this.dom.staminaFill.style.width = `${stamina.toFixed(1)}%`;
    this.dom.staminaFill.classList.toggle('is-low', stamina < 20);

    setText(this.dom.medkits, String(snapshot.medkits));
    setText(this.dom.grenades, String(snapshot.grenades));
    setText(this.dom.squad, `BRAVO ${snapshot.squadAlive}/${snapshot.squadTotal}`);

    // --- M2: bleeding, treatment, comms, load and suppression --------------
    const bleedRate = snapshot.bleedRate ?? 0;
    const bleedLabel = snapshot.bleedLabel ?? '';
    setText(
      this.dom.bleed,
      bleedRate > 0 ? `BLEEDING ${bleedRate.toFixed(1)}/MIN ${bleedLabel}` : bleedLabel ? `WOUNDED ${bleedLabel}` : 'NO WOUNDS',
    );
    this.dom.bleed.classList.toggle('is-bleeding', bleedRate > 0);
    this.dom.bleed.classList.toggle('is-wounded', bleedRate <= 0 && bleedLabel !== '');
    const treatment = clamp(snapshot.treatment ?? 0, 0, 1);
    this.dom.treatRow.classList.toggle('hidden', treatment <= 0);
    this.dom.treatFill.style.width = `${(treatment * 100).toFixed(1)}%`;
    setText(this.dom.treatNum, `${Math.round(treatment * 100)}%`);
    const comms = snapshot.comms ?? 'in_contact';
    setText(this.dom.comms, comms === 'in_contact' ? 'RADIO OK' : 'NO CONTACT');
    this.dom.comms.classList.toggle('is-lost', comms !== 'in_contact');
    setText(this.dom.load, `LOAD ${(snapshot.loadKg ?? 0).toFixed(0)} KG ${(snapshot.loadBand ?? 'light').toUpperCase()}`);
    const suppression = clamp(snapshot.suppression ?? 0, 0, 1);
    this.dom.suppress.style.opacity = (suppression * 0.9).toFixed(2);
    this.dom.hud.classList.toggle('is-pinned', suppression >= 0.85);

    // --- vehicle -----------------------------------------------------------
    const vehicle = snapshot.vehicle;
    this.dom.vehicle.classList.toggle('hidden', vehicle === null);
    if (vehicle) {
      setText(this.dom.vehName, vehicle.name);
      setText(this.dom.vehSeat, vehicle.seatLabel);
      setText(this.dom.vehSpeed, String(Math.round(vehicle.speedKmh)));
      this.dom.vehHp.style.width = `${(vehicle.healthPct * 100).toFixed(1)}%`;
      this.dom.vehHp.classList.toggle('is-low', vehicle.healthPct < 0.3);
      this.dom.vehHint.textContent = vehicle.canExit ? 'F EXIT · Q SEAT' : 'Q SEAT · LAND TO EXIT';
    }

    setText(this.dom.vehiclePromptLabel, snapshot.vehiclePrompt ?? '');
    const promptVisible = snapshot.vehiclePrompt !== null;
    if (promptVisible !== (this.vehiclePromptText !== '')) {
      this.dom.vehiclePrompt.classList.toggle('hidden', !promptVisible);
    }
    this.vehiclePromptText = snapshot.vehiclePrompt ?? '';

    // --- weapon / turret ---------------------------------------------------
    const showWeaponPanel = !vehicle || vehicle.weaponName !== null;
    this.dom.weaponPanel.classList.toggle('hidden', !showWeaponPanel);
    this.dom.reloadFill.parentElement?.classList.toggle('is-active', snapshot.weapon.reloading);

    const weapon = snapshot.weapon;
    setText(this.dom.weaponName, weapon.name);
    setText(this.dom.weaponMode, weapon.fireMode.toUpperCase());
    setText(this.dom.ammoMag, String(weapon.ammoInMag));
    setText(this.dom.ammoReserve, weapon.reserve < 0 ? '∞' : String(weapon.reserve));
    const ammoState = weapon.reloading ? 'RELOADING' : weapon.ammoInMag === 0 ? 'EMPTY' : 'READY';
    setText(this.dom.ammoState, ammoState);
    this.dom.ammoState.dataset.state = weapon.reloading ? 'reloading' : weapon.ammoInMag === 0 ? 'empty' : 'ready';
    this.dom.ammoMag.classList.toggle('is-low', weapon.ammoInMag > 0 && weapon.ammoInMag <= Math.max(3, Math.round(weapon.slotLabels.length > 0 ? 6 : 10)));
    this.dom.reloadFill.style.width = `${(clamp(weapon.reloadProgress, 0, 1) * 100).toFixed(1)}%`;

    const slotKey = `${weapon.slotLabels.join('|')}#${weapon.slotIndex}`;
    if (slotKey !== this.slotKey) {
      this.slotKey = slotKey;
      this.dom.slots.innerHTML = weapon.slotLabels
        .map((label, slot) => `<span class="${slot === weapon.slotIndex ? 'is-active' : ''}">${label}</span>`)
        .join('');
      this.dom.slots.classList.toggle('hidden', weapon.slotLabels.length === 0);
    }

    // Reticle spread, ADS state and visibility.
    const reticle = clamp(0.75 + weapon.spread * 0.6, 0.75, 2.5);
    this.dom.hud.style.setProperty('--reticle', reticle.toFixed(2));
    this.dom.hud.classList.toggle('is-ads', weapon.ads);
    this.dom.crosshair.classList.toggle('hidden', !snapshot.reticleVisible);
  }

  /** Brief X flash at the reticle when the player's round hits a hostile. */
  hitMarker(headshot = false): void {
    this.dom.hitMarker.classList.remove('show', 'is-headshot');
    // Force a reflow so the CSS animation restarts on rapid hits.
    void this.dom.hitMarker.offsetWidth;
    this.dom.hitMarker.classList.toggle('is-headshot', headshot);
    this.dom.hitMarker.classList.add('show');
    if (this.hitMarkerTimer !== undefined) window.clearTimeout(this.hitMarkerTimer);
    this.hitMarkerTimer = window.setTimeout(() => {
      this.dom.hitMarker.classList.remove('show');
      this.hitMarkerTimer = undefined;
    }, 150);
  }

  /** Red edge flash when the player takes damage. */
  damageFlash(): void {
    this.dom.damage.classList.remove('hit');
    void this.dom.damage.offsetWidth;
    this.dom.damage.classList.add('hit');
    if (this.damageTimer !== undefined) window.clearTimeout(this.damageTimer);
    this.damageTimer = window.setTimeout(() => {
      this.dom.damage.classList.remove('hit');
      this.damageTimer = undefined;
    }, 320);
  }

  setPrompt(prompt: InteractionPrompt | null): void {
    if (!prompt) {
      if (this.promptVisible) {
        this.dom.prompt.classList.add('hidden');
        this.promptVisible = false;
      }
      return;
    }

    if (!this.promptVisible) {
      this.dom.prompt.classList.remove('hidden');
      this.promptVisible = true;
    }

    setText(this.dom.promptHint, prompt.hint.toUpperCase());
    setText(this.dom.promptLabel, prompt.label.toUpperCase());
    const progress = clamp(prompt.progress, 0, 1);
    this.dom.promptFill.style.width = `${(progress * 100).toFixed(1)}%`;
    this.dom.prompt.classList.toggle('is-active', progress > 0.01);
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
    this.dom.radioFeed.innerHTML = this.radioItems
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
    if (!next || this.dom.hud.classList.contains('hidden')) {
      this.consequenceTimer = undefined;
      return;
    }
    const node = this.dom.consequence;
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
    this.dom.consequence.classList.remove('show');
    this.renderRadio();
  }

  toast(message: string, tone: 'info' | 'success' | 'warn' = 'info'): void {
    this.dom.toast.textContent = message;
    this.dom.toast.dataset.tone = tone;
    this.dom.toast.classList.add('show');
    if (this.toastTimer !== undefined) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.dom.toast.classList.remove('show');
      this.toastTimer = undefined;
    }, 3200);
  }
}
