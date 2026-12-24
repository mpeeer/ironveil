import { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  KEY_ACTIONS,
  KEY_ACTION_GROUPS,
  assignBinding,
  bindingLabel,
  defaultKeyBindings,
  type BindableAction,
  type KeyBindings,
} from '@/core/keybinds';
import { DEFAULT_PLAYER_SETTINGS, type PlayerSettings } from '@/types';
import { uiActions, useUiState } from '../store';

function useEscapeBack(): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      uiActions.closePanel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

function PanelHeader({ overline, title }: { overline: string; title: string }) {
  return (
    <>
      <div className="tac-overline">
        <span className="accent">{overline}</span>
      </div>
      <h2 className="modal-title" id="panel-title">
        {title}
      </h2>
    </>
  );
}

function SettingSlider({
  label,
  value,
  display,
  min,
  max,
  step,
  hint,
  onChange,
}: {
  label: string;
  value: number;
  display: string;
  min: number;
  max: number;
  step: number;
  hint: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="setting-row">
      <div className="setting-label">
        <span>{label}</span>
        <b>{display}</b>
      </div>
      <Slider
        value={[value]}
        min={min}
        max={max}
        step={step}
        onValueChange={(vals) => onChange(Array.isArray(vals) ? (vals[0] ?? value) : vals)}
        aria-label={label}
      />
      <p className="setting-hint">{hint}</p>
    </div>
  );
}

function SettingSwitch({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="setting-check">
      <div>
        <span>{label}</span>
        <p className="setting-hint">{hint}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </div>
  );
}

/**
 * Press-to-bind list. While armed, the next key or mouse button (0-4) becomes the
 * binding. If another action already uses that code, the two actions swap codes.
 * Escape cancels the capture; it is reserved for pause. The capture state is owned
 * by SettingsPanel so other controls (RESET DEFAULTS) can lock while it is armed.
 */
function KeybindEditor({
  bindings,
  capturing,
  onCaptureChange,
  onChange,
}: {
  bindings: KeyBindings;
  capturing: BindableAction | null;
  onCaptureChange: (action: BindableAction | null) => void;
  onChange: (next: KeyBindings) => void;
}) {
  useEffect(() => {
    if (!capturing) return;

    const assign = (rawCode: string): void => {
      const next = assignBinding(bindings, capturing, rawCode);
      if (KEY_ACTIONS.some((def) => next[def.action] !== bindings[def.action])) onChange(next);
      onCaptureChange(null);
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.code === 'Escape') {
        onCaptureChange(null);
        return;
      }
      if (event.repeat) return;
      assign(event.code);
    };

    const onMouseDown = (event: MouseEvent): void => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.button < 0 || event.button > 4) return;
      assign(`Mouse${event.button}`);
    };

    const onContextMenu = (event: MouseEvent): void => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('contextmenu', onContextMenu, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('contextmenu', onContextMenu, true);
    };
  }, [capturing, bindings, onChange, onCaptureChange]);

  // Leaving the tab or closing the panel must not leave a capture armed.
  useEffect(() => () => onCaptureChange(null), [onCaptureChange]);

  return (
    <div className="keybind-groups">
      {KEY_ACTION_GROUPS.map((group) => (
        <div key={group} className="keybind-group">
          <h3 className="keybind-heading">{group}</h3>
          {KEY_ACTIONS.filter((def) => def.group === group).map((def) => {
            const active = capturing === def.action;
            return (
              <div key={def.action} className={cn('keybind-row', active && 'is-capturing')}>
                <div className="keybind-copy">
                  <span className="keybind-name">{def.label}</span>
                  <span className="keybind-hint">{def.hint}</span>
                </div>
                <button
                  type="button"
                  className="keybind-btn"
                  aria-label={`Change binding for ${def.label}`}
                  aria-pressed={active}
                  onClick={() => onCaptureChange(active ? null : def.action)}
                >
                  {active ? 'PRESS...' : bindingLabel(bindings[def.action])}
                </button>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function SettingsPanel() {
  const ui = useUiState();
  useEscapeBack();
  const settings = ui.settings ?? DEFAULT_PLAYER_SETTINGS;
  const [draft, setDraft] = useState<PlayerSettings>({ ...settings, keyBindings: { ...settings.keyBindings } });
  const [tab, setTab] = useState('combat');
  const [capturing, setCapturing] = useState<BindableAction | null>(null);

  useEffect(() => {
    setDraft({ ...settings, keyBindings: { ...settings.keyBindings } });
  }, [settings]);

  const update = (patch: Partial<PlayerSettings>): void => {
    const next = { ...draft, ...patch };
    setDraft(next);
    uiActions.settingsChange(next);
  };

  return (
    <section className="screen screen-modal" role="dialog" aria-modal="true" aria-labelledby="panel-title">
      <div className={cn('modal-card', tab === 'controls' && 'is-wide')}>
        <PanelHeader overline="OPERATOR PREFERENCES" title="SETTINGS" />
        <Tabs value={tab} onValueChange={setTab} className="settings-tabs">
          <TabsList className="settings-tablist">
            <TabsTrigger value="combat" className="settings-tab">
              COMBAT
            </TabsTrigger>
            <TabsTrigger value="controls" className="settings-tab">
              CONTROLS
            </TabsTrigger>
            <TabsTrigger value="display" className="settings-tab">
              DISPLAY
            </TabsTrigger>
            <TabsTrigger value="audio" className="settings-tab">
              AUDIO
            </TabsTrigger>
          </TabsList>
          <TabsContent value="combat">
            <SettingSlider
              label="MOUSE SENSITIVITY"
              value={draft.sensitivity}
              display={draft.sensitivity.toFixed(4)}
              min={0.0008}
              max={0.005}
              step={0.0001}
              hint="Radians of aim per mouse pixel. Lower is steadier for long-range shots."
              onChange={(sensitivity) => update({ sensitivity })}
            />
            <SettingSwitch
              label="INVERT MOUSE Y"
              hint="Push the mouse forward to look down."
              checked={draft.invertY}
              onChange={(invertY) => update({ invertY })}
            />
            <SettingSlider
              label="FIELD OF VIEW"
              value={draft.fov}
              display={`${Math.round(draft.fov)}°`}
              min={60}
              max={100}
              step={1}
              hint="Vertical base view. Aiming through the sights narrows the view per weapon."
              onChange={(fov) => update({ fov })}
            />
          </TabsContent>
          <TabsContent value="controls">
            <div className="keybind-toolbar">
              <span>
                Click a binding, then press a key or mouse button. A key already in use swaps with the old binding. Esc
                cancels the capture.
              </span>
              <Button
                variant="outline"
                className="keybind-reset"
                disabled={capturing !== null}
                onClick={() => update({ keyBindings: defaultKeyBindings() })}
              >
                RESET DEFAULTS
              </Button>
            </div>
            <KeybindEditor
              bindings={draft.keyBindings}
              capturing={capturing}
              onCaptureChange={setCapturing}
              onChange={(keyBindings) => update({ keyBindings })}
            />
            <p className="keybind-note">
              Digits 1–9 still pick options in menus, the contract board and squad orders. Mouse look, the wheel and Esc
              stay fixed. Bindings save with your other settings in this browser.
            </p>
          </TabsContent>
          <TabsContent value="display">
            <SettingSlider
              label="RENDER SCALE"
              value={draft.renderScale}
              display={`${Math.round(draft.renderScale * 100)}%`}
              min={0.5}
              max={1}
              step={0.05}
              hint="Internal resolution. Lower it for more frames on slow machines."
              onChange={(renderScale) => update({ renderScale })}
            />
            <SettingSwitch
              label="SUN SHADOWS"
              hint="Cast sun shadows from terrain and structures. Turn off for extra speed."
              checked={draft.shadows}
              onChange={(shadows) => update({ shadows })}
            />
          </TabsContent>
          <TabsContent value="audio">
            <SettingSlider
              label="MASTER VOLUME"
              value={draft.masterVolume}
              display={`${Math.round(draft.masterVolume * 100)}%`}
              min={0}
              max={1}
              step={0.05}
              hint="Gunfire, foley, engines, Viper 1 and UI cues."
              onChange={(masterVolume) => update({ masterVolume })}
            />
          </TabsContent>
        </Tabs>
        <p className="settings-note">Settings apply immediately and are saved in this browser.</p>
        <div className="modal-actions">
          <Button variant="outline" className="menu-btn menu-btn-ghost" onClick={() => uiActions.closePanel()}>
            <ArrowLeft data-icon="inline-start" />
            BACK
          </Button>
        </div>
      </div>
    </section>
  );
}

export function ControlsPanel() {
  useEscapeBack();
  const ui = useUiState();
  const bindings = ui.settings?.keyBindings ?? defaultKeyBindings();
  const key = (action: BindableAction): string => bindingLabel(bindings[action]);

  const rows: Array<{ keys: string[]; text: string }> = [
    {
      keys: [key('moveForward'), key('moveLeft'), key('moveBack'), key('moveRight')],
      text: 'Move on foot. Vehicles: throttle, brake and steer. Helicopter: forward, back, yaw; Jump climbs, Crouch descends.',
    },
    {
      keys: ['MOUSE'],
      text: 'Look and aim. On the tactical map the mouse moves the target cursor.',
    },
    {
      keys: [key('fire'), key('aim')],
      text: 'Fire / aim down sights. Gunner seat: fire the turret. On the map: LMB sets a waypoint.',
    },
    {
      keys: [key('steady'), key('sprint'), key('jump')],
      text: 'Steady aim / sprint / jump. Hold Steady with aim to cut sway, speed up bloom recovery and tighten the cone. Aiming cancels the sprint. Jump also climbs in the helicopter.',
    },
    {
      keys: [key('crouch'), key('prone')],
      text: 'Crouch / go prone. Lowers noise and visual signature; tall grass hides only a crouched or prone operator. Both tighten spread; prone steadies the M249. Ctrl also crouches and descends when Ctrl is not bound to another action.',
    },
    {
      keys: [key('reload'), key('fireMode')],
      text: 'Reload / cycle fire mode. MK18 and MP5: AUTO, SEMI, 3-round burst. M249: AUTO, SEMI. M40 and M9: SEMI. SEMI fires one round per press. Burst fires three rounds per press and needs a fresh press for the next burst. AUTO fires while held.',
    },
    {
      keys: [key('weapon1'), key('weapon2'), key('weapon3'), key('weapon4'), key('weapon5')],
      text: 'MK18 carbine, MP5 SMG, M249 support gun, M40 marksman rifle, M9 sidearm.',
    },
    {
      keys: [key('perspective')],
      text: 'First-person / third-person camera. Aiming always uses the sights.',
    },
    {
      keys: [key('grenade'), key('medkit')],
      text: 'Throw a fragmentation grenade / use a medkit.',
    },
    {
      keys: [key('interact')],
      text: 'Hold to interact with the generator, terminal or supply cache. Hold at FOB Site A to survey, build modules and repair (progress ticks, a dry click means the stock is short). The generator switch also cuts or restores station power: lit pad areas expose you, darkness conceals you.',
    },
    {
      keys: [key('vehicle')],
      text: 'Enter or exit the nearest vehicle. Land the helicopter before exiting.',
    },
    {
      keys: [key('command')],
      text: 'Squad orders on foot (then 1–9: follow, hold, move, engage, assault, suppress, flank left, flank right, treat). In a vehicle: switch seat.',
    },
    {
      keys: [key('map'), key('mapFull'), key('zoomOut'), key('zoomIn')],
      text: 'Tactical map: opens on the player or the full valley. Wheel, the map zoom keys or Numpad - / + change zoom.',
    },
    {
      keys: [key('airSupport')],
      text: 'Task a Viper 1 gun run on the map cursor, or re-task the waypoint outside the map. Stay 22 m clear.',
    },
    {
      keys: [key('inventory')],
      text: 'Inventory: switch weapons with the weapon keys, check ammunition, fire modes, medical supplies and grenades.',
    },
    {
      keys: [key('contracts'), key('journal')],
      text: 'Contract board / field journal. Use 1–4 to accept a contract offer.',
    },
    {
      keys: ['ESC'],
      text: 'Pause menu: current objective, save, resume, restart, settings, controls, main menu.',
    },
  ];

  return (
    <section className="screen screen-modal" role="dialog" aria-modal="true" aria-labelledby="panel-title">
      <div className="modal-card is-wide">
        <PanelHeader overline="FIELD MANUAL // INPUT" title="CONTROLS" />
        <div className="controls-grid">
          {rows.map((row) => (
            <div key={row.text} className="control-row">
              <span className="keys">
                {row.keys.map((label, index) => (
                  <Kbd key={`${label}-${index}`}>{label}</Kbd>
                ))}
              </span>
              <p>{row.text}</p>
            </div>
          ))}
        </div>
        <p className="settings-note">Change any binding in SETTINGS → CONTROLS. Digits 1–9, mouse look, wheel and Esc stay fixed.</p>
        <div className="modal-actions">
          <Button variant="outline" className="menu-btn menu-btn-ghost" onClick={() => uiActions.closePanel()}>
            <ArrowLeft data-icon="inline-start" />
            BACK
          </Button>
        </div>
      </div>
    </section>
  );
}
