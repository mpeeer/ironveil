import type { InputFrame } from '../types';
import {
  defaultKeyBindings,
  normalizeBindingCode,
  sanitizeKeyBindings,
  type BindableAction,
  type KeyBindings,
} from './keybinds';

export type InputPauseReason = 'user' | 'lock';

export interface InputCallbacks {
  onPauseRequested?: (reason: InputPauseReason) => void;
  onLockError?: () => void;
}

/** Keys the game always keeps for itself, even if the matching action is unbound. */
const ALWAYS_PREVENT_CODES = new Set([
  'Tab',
  'Space',
  'Backspace',
  'Delete',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ControlLeft',
  'NumpadAdd',
  'NumpadSubtract',
]);

const WEAPON_ACTIONS: readonly BindableAction[] = ['weapon1', 'weapon2', 'weapon3', 'weapon4', 'weapon5'];

/**
 * Tactical keyboard/mouse layer with pointer-lock camera look and rebindable actions.
 * It captures raw state only. Player movement and camera math live in main.ts.
 */
export class Input {
  readonly debug: boolean;

  private canvas: HTMLCanvasElement | null = null;
  private callbacks: InputCallbacks = {};
  private enabled = false;
  private locked = false;
  private hadLock = false;

  private bindings: KeyBindings = defaultKeyBindings();
  /** Keyboard codes currently assigned to an action; mouse codes are checked on mousedown. */
  private boundKeys = new Set<string>();

  /** Held key and mouse codes ("KeyW", "Mouse0"). */
  private readonly held = new Set<string>();
  private readonly pressed = new Set<string>();
  private lookX = 0;
  private lookY = 0;
  private wheelDelta = 0;

  constructor(debug = false) {
    this.debug = debug;
    this.refreshBoundKeys();
  }

  attach(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('pointerlockerror', this.onPointerLockError);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    canvas.addEventListener('contextmenu', this.onContextMenu);
  }

  setCallbacks(callbacks: InputCallbacks): void {
    this.callbacks = callbacks;
  }

  /** Applies a new key/mouse map. Bad, duplicate or missing entries fall back to defaults. */
  setBindings(bindings: unknown): void {
    this.bindings = sanitizeKeyBindings(bindings);
    this.refreshBoundKeys();
    this.clear();
  }

  getBindings(): KeyBindings {
    return { ...this.bindings };
  }

  private refreshBoundKeys(): void {
    this.boundKeys = new Set(
      Object.values(this.bindings).filter((code): code is string => Boolean(code) && !code.startsWith('Mouse')),
    );
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.clear();
  }

  clear(): void {
    this.held.clear();
    this.pressed.clear();
    this.lookX = 0;
    this.lookY = 0;
    this.wheelDelta = 0;
  }

  get isLocked(): boolean {
    return this.locked;
  }

  requestPointerLock(): void {
    if (this.debug || !this.canvas) return;
    try {
      const result = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (result && typeof result.catch === 'function') {
        result.catch(() => {
          if (this.enabled) this.callbacks.onLockError?.();
        });
      }
    } catch {
      if (this.enabled) this.callbacks.onLockError?.();
    }
  }

  exitPointerLock(): void {
    if (this.canvas && document.pointerLockElement === this.canvas) {
      document.exitPointerLock();
    }
  }

  /** Returns this frame's input and clears one-shot state (pressed keys and mouse look). */
  consumeFrame(): InputFrame {
    const down = (action: BindableAction): boolean => {
      const code = this.bindings[action];
      return Boolean(code) && this.held.has(code);
    };
    const hit = (action: BindableAction): boolean => {
      const code = this.bindings[action];
      return Boolean(code) && this.pressed.has(code);
    };

    // Legacy aliases: Ctrl still crouches and descends unless the player has bound Ctrl to an action.
    const ctrlAlias = !this.boundKeys.has('ControlLeft');
    const ctrlHeld = ctrlAlias && this.held.has('ControlLeft');
    const ctrlPressed = ctrlAlias && this.pressed.has('ControlLeft');

    const frame: InputFrame = {
      forward: Number(down('moveForward')) - Number(down('moveBack')),
      right: Number(down('moveRight')) - Number(down('moveLeft')),
      sprint: down('sprint'),
      jumpPressed: hit('jump'),
      jumpHeld: down('jump'),
      crouchPressed: hit('crouch') || ctrlPressed,
      crouchHeld: down('crouch') || ctrlHeld,
      pronePressed: hit('prone'),
      interactPressed: hit('interact'),
      interactHeld: down('interact'),
      mapPressed: hit('map'),
      mapFullPressed: hit('mapFull'),
      airSupportPressed: hit('airSupport'),
      firePressed: hit('fire'),
      fireHeld: down('fire'),
      aimHeld: down('aim'),
      steadyHeld: down('steady'),
      reloadPressed: hit('reload'),
      medicPressed: hit('medkit'),
      commandPressed: hit('command'),
      fireModePressed: hit('fireMode'),
      perspectivePressed: hit('perspective'),
      grenadePressed: hit('grenade'),
      inventoryPressed: hit('inventory'),
      contractsPressed: hit('contracts'),
      journalPressed: hit('journal'),
      vehiclePressed: hit('vehicle'),
      zoomInPressed: hit('zoomIn') || this.pressed.has('NumpadAdd'),
      zoomOutPressed: hit('zoomOut') || this.pressed.has('NumpadSubtract'),
      wheelDelta: this.wheelDelta,
      switchWeaponPressed: this.readWeaponSlot(),
      menuPick: this.readMenuPick(),
      lookX: this.lookX,
      lookY: this.lookY,
      pointerLocked: this.locked,
    };

    this.pressed.clear();
    this.lookX = 0;
    this.lookY = 0;
    this.wheelDelta = 0;
    return frame;
  }

  /** Weapon slots come from the bindable weapon actions. */
  private readWeaponSlot(): number | null {
    for (let i = 0; i < WEAPON_ACTIONS.length; i++) {
      const code = this.bindings[WEAPON_ACTIONS[i]];
      if (code && this.pressed.has(code)) return i;
    }
    return null;
  }

  /** Menu picks (contracts, squad orders) stay on digits 1-9 even if weapon keys are rebound. */
  private readMenuPick(): number | null {
    for (let i = 1; i <= 9; i++) {
      if (this.pressed.has(`Digit${i}`)) return i - 1;
    }
    return null;
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (!this.enabled) return;

    if (event.code === 'Escape') {
      // In pointer lock the browser releases the mouse first; Input reports that as reason 'lock'.
      if (this.debug && !this.locked) {
        event.preventDefault();
        this.callbacks.onPauseRequested?.('user');
      }
      return;
    }

    const code = normalizeBindingCode(event.code);
    if (this.boundKeys.has(code) || ALWAYS_PREVENT_CODES.has(code) || /^Digit[1-9]$/.test(code)) {
      event.preventDefault();
    }
    if (event.repeat) return;

    this.held.add(code);
    this.pressed.add(code);
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    this.held.delete(normalizeBindingCode(event.code));
  };

  private onMouseMove = (event: MouseEvent): void => {
    if (!this.enabled) return;
    if (!this.locked && !this.debug) return;
    this.lookX += event.movementX || 0;
    this.lookY += event.movementY || 0;
  };

  private onMouseDown = (event: MouseEvent): void => {
    if (!this.enabled) return;
    if (!this.locked && !this.debug) return;
    if (event.button < 0 || event.button > 4) return;
    const code = `Mouse${event.button}`;
    // Block browser back/forward on mouse buttons 3-4 and middle-click autoscroll.
    event.preventDefault();
    this.held.add(code);
    this.pressed.add(code);
  };

  private onMouseUp = (event: MouseEvent): void => {
    if (event.button < 0 || event.button > 4) return;
    this.held.delete(`Mouse${event.button}`);
  };

  private onWheel = (event: WheelEvent): void => {
    if (!this.enabled) return;
    event.preventDefault();
    this.wheelDelta += event.deltaY;
  };

  private onContextMenu = (event: Event): void => {
    if (this.enabled) event.preventDefault();
  };

  private onWindowBlur = (): void => {
    // Releases inputs but keeps lock state; pointerlockchange handles the actual pause.
    this.held.clear();
    this.pressed.clear();
    this.lookX = 0;
    this.lookY = 0;
  };

  private onPointerLockChange = (): void => {
    const nowLocked = this.canvas !== null && document.pointerLockElement === this.canvas;
    const wasLocked = this.locked;
    this.locked = nowLocked;

    if (nowLocked) {
      this.hadLock = true;
      return;
    }

    this.lookX = 0;
    this.lookY = 0;

    if (wasLocked && this.hadLock && this.enabled) {
      this.held.clear();
      this.pressed.clear();
      this.callbacks.onPauseRequested?.('lock');
    }
  };

  private onPointerLockError = (): void => {
    if (this.enabled) this.callbacks.onLockError?.();
  };

  private onVisibilityChange = (): void => {
    if (document.hidden && this.enabled) {
      this.clear();
      if (this.debug) this.callbacks.onPauseRequested?.('user');
    }
  };
}
