import type { InputFrame } from '../types';

export type InputPauseReason = 'user' | 'lock';

export interface InputCallbacks {
  onPauseRequested?: (reason: InputPauseReason) => void;
  onLockError?: () => void;
}

const PREVENT_DEFAULT_CODES = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyC',
  'KeyZ',
  'KeyE',
  'KeyF',
  'KeyR',
  'KeyQ',
  'KeyH',
  'KeyB',
  'KeyG',
  'KeyV',
  'KeyM',
  'KeyT',
  'KeyI',
  'KeyJ',
  'KeyL',
  'Space',
  'Tab',
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'Minus',
  'Equal',
  'Digit1',
  'Digit2',
  'Digit3',
  'Digit4',
  'Digit5',
  'Digit6',
  'Digit7',
  'Digit8',
  'Digit9',
]);

/**
 * Tactical keyboard/mouse layer with pointer-lock camera look.
 * It captures raw state only. Player movement and camera math live in main.ts.
 */
export class Input {
  readonly debug: boolean;

  private canvas: HTMLCanvasElement | null = null;
  private callbacks: InputCallbacks = {};
  private enabled = false;
  private locked = false;
  private hadLock = false;

  private readonly keys = new Set<string>();
  private readonly pressed = new Set<string>();
  private lookX = 0;
  private lookY = 0;
  private fireHeld = false;
  private firePressedFlag = false;
  private aimHeld = false;
  private wheelDelta = 0;

  constructor(debug = false) {
    this.debug = debug;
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

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.clear();
  }

  clear(): void {
    this.keys.clear();
    this.pressed.clear();
    this.lookX = 0;
    this.lookY = 0;
    this.fireHeld = false;
    this.firePressedFlag = false;
    this.aimHeld = false;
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
    const frame: InputFrame = {
      forward: Number(this.keys.has('KeyW')) - Number(this.keys.has('KeyS')),
      right: Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA')),
      sprint: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
      jumpPressed: this.pressed.has('Space'),
      crouchPressed: this.pressed.has('KeyC') || this.pressed.has('ControlLeft') || this.pressed.has('ControlRight'),
      crouchHeld: this.keys.has('KeyC') || this.keys.has('ControlLeft') || this.keys.has('ControlRight'),
      pronePressed: this.pressed.has('KeyZ'),
      interactPressed: this.pressed.has('KeyE'),
      interactHeld: this.keys.has('KeyE'),
      mapPressed: this.pressed.has('Tab'),
      mapFullPressed: this.pressed.has('KeyM'),
      airSupportPressed: this.pressed.has('KeyT'),
      firePressed: this.firePressedFlag,
      fireHeld: this.fireHeld,
      aimHeld: this.aimHeld,
      reloadPressed: this.pressed.has('KeyR'),
      medicPressed: this.pressed.has('KeyH'),
      commandPressed: this.pressed.has('KeyQ'),
      fireModePressed: this.pressed.has('KeyB'),
      perspectivePressed: this.pressed.has('KeyV'),
      grenadePressed: this.pressed.has('KeyG'),
      inventoryPressed: this.pressed.has('KeyI'),
      contractsPressed: this.pressed.has('KeyJ'),
      journalPressed: this.pressed.has('KeyL'),
      vehiclePressed: this.pressed.has('KeyF'),
      zoomInPressed: this.pressed.has('Equal') || this.pressed.has('NumpadAdd'),
      zoomOutPressed: this.pressed.has('Minus') || this.pressed.has('NumpadSubtract'),
      wheelDelta: this.wheelDelta,
      jumpHeld: this.keys.has('Space'),
      switchWeaponPressed: this.readWeaponSlot(),
      lookX: this.lookX,
      lookY: this.lookY,
      pointerLocked: this.locked,
    };

    this.pressed.clear();
    this.lookX = 0;
    this.lookY = 0;
    this.firePressedFlag = false;
    this.wheelDelta = 0;
    return frame;
  }

  private readWeaponSlot(): number | null {
    // Digits 1-5 change weapon slots; 6-9 are used by the squad order menu (M2).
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

    if (PREVENT_DEFAULT_CODES.has(event.code)) event.preventDefault();
    if (event.repeat) return;

    this.keys.add(event.code);
    this.pressed.add(event.code);
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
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
    if (event.button === 0) {
      this.fireHeld = true;
      this.firePressedFlag = true;
    } else if (event.button === 2) this.aimHeld = true;
    if (event.button === 0 || event.button === 2) event.preventDefault();
  };

  private onMouseUp = (event: MouseEvent): void => {
    if (event.button === 0) this.fireHeld = false;
    else if (event.button === 2) this.aimHeld = false;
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
    // Releases keys but keeps lock state; pointerlockchange handles the actual pause.
    this.keys.clear();
    this.pressed.clear();
    this.fireHeld = false;
    this.firePressedFlag = false;
    this.aimHeld = false;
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
    this.fireHeld = false;
    this.firePressedFlag = false;
    this.aimHeld = false;

    if (wasLocked && this.hadLock && this.enabled) {
      this.keys.clear();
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
