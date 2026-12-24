/**
 * Bindable game actions and their default keys.
 *
 * A binding is a browser key code ("KeyW", "Digit1", "ShiftLeft", "Space") or a
 * mouse button ("Mouse0" = left, "Mouse2" = right, "Mouse3" = back, "Mouse4" = forward).
 * Actions are stored in PlayerSettings and read by Input; the Settings panel edits them.
 */

export type BindableAction =
  | 'moveForward'
  | 'moveBack'
  | 'moveLeft'
  | 'moveRight'
  | 'sprint'
  | 'jump'
  | 'crouch'
  | 'prone'
  | 'fire'
  | 'aim'
  | 'steady'
  | 'reload'
  | 'fireMode'
  | 'grenade'
  | 'medkit'
  | 'weapon1'
  | 'weapon2'
  | 'weapon3'
  | 'weapon4'
  | 'weapon5'
  | 'interact'
  | 'command'
  | 'vehicle'
  | 'perspective'
  | 'map'
  | 'mapFull'
  | 'airSupport'
  | 'inventory'
  | 'contracts'
  | 'journal'
  | 'zoomIn'
  | 'zoomOut';

export type KeyBindings = Record<BindableAction, string>;
export type KeyActionGroup = 'MOVEMENT' | 'COMBAT' | 'WEAPONS' | 'INTERFACE';

export interface KeyActionDef {
  action: BindableAction;
  label: string;
  hint: string;
  group: KeyActionGroup;
  defaultCode: string;
}

export const KEY_ACTION_GROUPS: readonly KeyActionGroup[] = ['MOVEMENT', 'COMBAT', 'WEAPONS', 'INTERFACE'];

export const KEY_ACTIONS: readonly KeyActionDef[] = [
  { action: 'moveForward', label: 'MOVE FORWARD', hint: 'Walk forward. Vehicles: throttle.', group: 'MOVEMENT', defaultCode: 'KeyW' },
  { action: 'moveBack', label: 'MOVE BACK', hint: 'Walk back. Vehicles: brake and reverse.', group: 'MOVEMENT', defaultCode: 'KeyS' },
  { action: 'moveLeft', label: 'MOVE LEFT', hint: 'Strafe left. Vehicles: steer left.', group: 'MOVEMENT', defaultCode: 'KeyA' },
  { action: 'moveRight', label: 'MOVE RIGHT', hint: 'Strafe right. Vehicles: steer right.', group: 'MOVEMENT', defaultCode: 'KeyD' },
  { action: 'sprint', label: 'SPRINT', hint: 'Hold to sprint. Aiming cancels the sprint.', group: 'MOVEMENT', defaultCode: 'ShiftLeft' },
  { action: 'jump', label: 'JUMP / CLIMB', hint: 'Jump on foot. Helicopter: climb.', group: 'MOVEMENT', defaultCode: 'Space' },
  { action: 'crouch', label: 'CROUCH / DESCEND', hint: 'Toggle crouch. Helicopter: descend. Ctrl also crouches when it is not bound.', group: 'MOVEMENT', defaultCode: 'KeyC' },
  { action: 'prone', label: 'PRONE', hint: 'Toggle prone. The lowest, quietest stance.', group: 'MOVEMENT', defaultCode: 'KeyZ' },

  { action: 'fire', label: 'FIRE', hint: 'Semi: one round per press. Burst: a set count per press. Auto: fire while held.', group: 'COMBAT', defaultCode: 'Mouse0' },
  { action: 'aim', label: 'AIM DOWN SIGHTS', hint: 'Hold to aim. Gunner seat: fire the turret is on Fire.', group: 'COMBAT', defaultCode: 'Mouse2' },
  { action: 'steady', label: 'STEADY AIM', hint: 'Hold with aim to steady the weapon: less sway, faster bloom recovery and a tighter cone.', group: 'COMBAT', defaultCode: 'KeyX' },
  { action: 'reload', label: 'RELOAD', hint: 'Swap magazines. An empty gun reloads on the next trigger pull.', group: 'COMBAT', defaultCode: 'KeyR' },
  { action: 'fireMode', label: 'FIRE MODE', hint: 'Cycle the fire selector through the modes this weapon has.', group: 'COMBAT', defaultCode: 'KeyB' },
  { action: 'grenade', label: 'GRENADE', hint: 'Throw a fragmentation grenade.', group: 'COMBAT', defaultCode: 'KeyG' },
  { action: 'medkit', label: 'MEDKIT', hint: 'Use a medkit to treat a wound.', group: 'COMBAT', defaultCode: 'KeyH' },

  { action: 'weapon1', label: 'WEAPON 1', hint: 'MK18 carbine. AUTO, SEMI or 3-round burst.', group: 'WEAPONS', defaultCode: 'Digit1' },
  { action: 'weapon2', label: 'WEAPON 2', hint: 'MP5 submachine gun. AUTO, 3-round burst or SEMI.', group: 'WEAPONS', defaultCode: 'Digit2' },
  { action: 'weapon3', label: 'WEAPON 3', hint: 'M249 light machine gun. AUTO or SEMI.', group: 'WEAPONS', defaultCode: 'Digit3' },
  { action: 'weapon4', label: 'WEAPON 4', hint: 'M40 marksman rifle. Bolt-action SEMI.', group: 'WEAPONS', defaultCode: 'Digit4' },
  { action: 'weapon5', label: 'WEAPON 5', hint: 'M9 sidearm. SEMI.', group: 'WEAPONS', defaultCode: 'Digit5' },

  { action: 'interact', label: 'INTERACT', hint: 'Hold to use the generator, terminal, supply cache or FOB site.', group: 'INTERFACE', defaultCode: 'KeyE' },
  { action: 'command', label: 'SQUAD ORDERS / SEAT', hint: 'Open squad orders on foot. In a vehicle: switch seat.', group: 'INTERFACE', defaultCode: 'KeyQ' },
  { action: 'vehicle', label: 'VEHICLE', hint: 'Enter or exit the nearest vehicle.', group: 'INTERFACE', defaultCode: 'KeyF' },
  { action: 'perspective', label: 'CAMERA', hint: 'Switch first-person and third-person on foot.', group: 'INTERFACE', defaultCode: 'KeyV' },
  { action: 'map', label: 'TACTICAL MAP', hint: 'Open the map on the player.', group: 'INTERFACE', defaultCode: 'Tab' },
  { action: 'mapFull', label: 'MAP OVERVIEW', hint: 'Open the map on the full valley.', group: 'INTERFACE', defaultCode: 'KeyM' },
  { action: 'airSupport', label: 'AIR SUPPORT', hint: 'Task a Viper 1 gun run on the map or at the waypoint.', group: 'INTERFACE', defaultCode: 'KeyT' },
  { action: 'inventory', label: 'INVENTORY', hint: 'Open the loadout, ammunition and fire modes.', group: 'INTERFACE', defaultCode: 'KeyI' },
  { action: 'contracts', label: 'CONTRACT BOARD', hint: 'Open the contract board.', group: 'INTERFACE', defaultCode: 'KeyJ' },
  { action: 'journal', label: 'FIELD JOURNAL', hint: 'Open the field journal.', group: 'INTERFACE', defaultCode: 'KeyL' },
  { action: 'zoomIn', label: 'MAP ZOOM IN', hint: 'Zoom the tactical map in. Numpad + also zooms in.', group: 'INTERFACE', defaultCode: 'Equal' },
  { action: 'zoomOut', label: 'MAP ZOOM OUT', hint: 'Zoom the tactical map out. Numpad - also zooms out.', group: 'INTERFACE', defaultCode: 'Minus' },
];

/** Maps the right-hand modifier keys to their left twin so one binding covers both. */
export function normalizeBindingCode(code: string): string {
  if (code === 'ShiftRight') return 'ShiftLeft';
  if (code === 'ControlRight') return 'ControlLeft';
  if (code === 'AltRight') return 'AltLeft';
  return code;
}

const BINDING_PATTERN =
  /^(Key[A-Z]|Digit[0-9]|F([1-9]|1[0-2])|Numpad[0-9]|Numpad(Add|Subtract|Multiply|Divide|Decimal|Enter)|ShiftLeft|ControlLeft|AltLeft|MetaLeft|MetaRight|Space|Tab|Enter|Backspace|Delete|Insert|Home|End|PageUp|PageDown|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|CapsLock|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Comma|Period|Slash|IntlBackslash|Mouse[0-4])$/;

/** True for a key or mouse code that may be bound. Escape is reserved for pause. */
export function isValidBinding(code: string): boolean {
  return code !== 'Escape' && BINDING_PATTERN.test(code);
}

export function defaultKeyBindings(): KeyBindings {
  const out = {} as KeyBindings;
  for (const def of KEY_ACTIONS) out[def.action] = def.defaultCode;
  return out;
}

/**
 * Reads a stored binding map. Invalid or duplicate codes are dropped, then each
 * dropped action falls back to its default key when that key is still free.
 */
export function sanitizeKeyBindings(raw: unknown): KeyBindings {
  const out = {} as KeyBindings;
  const used = new Set<string>();
  const pending: KeyActionDef[] = [];
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  for (const def of KEY_ACTIONS) {
    const value = source?.[def.action];
    if (typeof value === 'string') {
      const code = value === '' ? '' : normalizeBindingCode(value);
      if (code === '' || (isValidBinding(code) && !used.has(code))) {
        out[def.action] = code;
        if (code) used.add(code);
        continue;
      }
    }
    out[def.action] = '';
    pending.push(def);
  }
  for (const def of pending) {
    if (!used.has(def.defaultCode)) {
      out[def.action] = def.defaultCode;
      used.add(def.defaultCode);
    }
  }
  return out;
}

/**
 * Binds one action to a key or mouse code. If another action holds that code the
 * two swap, and a final pass clears any duplicate so two actions never share a key.
 * Pass '' to unbind the action.
 */
export function assignBinding(bindings: KeyBindings, action: BindableAction, rawCode: string): KeyBindings {
  const code = rawCode === '' ? '' : normalizeBindingCode(rawCode);
  const next = { ...bindings };
  if (code !== '' && !isValidBinding(code)) return next;
  const previous = next[action];
  if (code === previous) return next;
  const conflict = code === '' ? undefined : KEY_ACTIONS.find((def) => def.action !== action && next[def.action] === code);
  if (conflict) next[conflict.action] = previous;
  next[action] = code;
  const seen = new Set<string>();
  for (const def of KEY_ACTIONS) {
    const value = next[def.action];
    if (!value) continue;
    if (seen.has(value)) next[def.action] = '';
    else seen.add(value);
  }
  return next;
}

const KEY_LABELS: Record<string, string> = {
  ShiftLeft: 'SHIFT',
  ControlLeft: 'CTRL',
  AltLeft: 'ALT',
  MetaLeft: 'META',
  MetaRight: 'META',
  Space: 'SPACE',
  Tab: 'TAB',
  Enter: 'ENTER',
  Backspace: 'BKSP',
  Delete: 'DEL',
  Insert: 'INS',
  Home: 'HOME',
  End: 'END',
  PageUp: 'PG UP',
  PageDown: 'PG DN',
  ArrowUp: 'UP',
  ArrowDown: 'DOWN',
  ArrowLeft: 'LEFT',
  ArrowRight: 'RIGHT',
  CapsLock: 'CAPS',
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  IntlBackslash: '\\',
  NumpadAdd: 'NUM +',
  NumpadSubtract: 'NUM -',
  NumpadMultiply: 'NUM *',
  NumpadDivide: 'NUM /',
  NumpadDecimal: 'NUM .',
  NumpadEnter: 'NUM EN',
};

/** Short label for a key or mouse binding, for buttons and control lists. */
export function bindingLabel(code: string): string {
  if (!code) return 'UNBOUND';
  if (code.startsWith('Mouse')) {
    return ['LMB', 'MMB', 'RMB', 'MOUSE 4', 'MOUSE 5'][Number(code.slice(5))] ?? code.toUpperCase();
  }
  if (KEY_LABELS[code]) return KEY_LABELS[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1[0-2])$/.test(code)) return code;
  if (code.startsWith('Numpad')) return `NUM ${code.slice(6)}`;
  return code.toUpperCase();
}
