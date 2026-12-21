import { useEffect, useState } from 'react';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Kbd } from '@/components/ui/kbd';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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

export function OperationsPanel() {
  const { operations } = useUiState();
  useEscapeBack();
  return (
    <section className="screen screen-modal" role="dialog" aria-modal="true" aria-labelledby="panel-title">
      <div className="modal-card is-wide">
        <PanelHeader overline="DUSKWATCH VALLEY // MISSION SELECT" title="OPERATIONS" />
        <div className="op-grid">
          {operations.map((op, index) => (
            <Card key={op.id} className="tac-card op-card" size="sm">
              <CardHeader className="op-head p-0">
                <span className="op-index">{String(index + 1).padStart(2, '0')}</span>
                <CardTitle className="p-0">
                  <h3>{op.title}</h3>
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-2 p-0">
                <CardDescription className="text-[14.5px] leading-[1.34] text-[var(--sand-dim)]">{op.summary}</CardDescription>
                <ul>
                  {op.objectives.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </CardContent>
              <CardFooter className="op-foot p-0">
                <Button className="menu-btn menu-btn-primary op-start" onClick={() => uiActions.selectOperation(op.id)}>
                  DEPLOY
                  <ChevronRight data-icon="inline-end" />
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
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

export function SettingsPanel() {
  const ui = useUiState();
  useEscapeBack();
  const settings = ui.settings ?? DEFAULT_PLAYER_SETTINGS;
  const [draft, setDraft] = useState<PlayerSettings>({ ...settings });

  useEffect(() => {
    setDraft({ ...settings });
  }, [settings]);

  const update = (patch: Partial<PlayerSettings>): void => {
    const next = { ...draft, ...patch };
    setDraft(next);
    uiActions.settingsChange(next);
  };

  return (
    <section className="screen screen-modal" role="dialog" aria-modal="true" aria-labelledby="panel-title">
      <div className="modal-card">
        <PanelHeader overline="OPERATOR PREFERENCES" title="SETTINGS" />
        <Tabs defaultValue="combat" className="settings-tabs">
          <TabsList className="settings-tablist">
            <TabsTrigger value="combat" className="settings-tab">
              COMBAT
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

const CONTROL_ROWS: Array<{ keys: string[]; text: string }> = [
  { keys: ['W', 'A', 'S', 'D'], text: 'Move on foot. Vehicles: throttle, brake and steer. Helicopter: forward, back, yaw; Space climbs, C / Ctrl descends.' },
  { keys: ['Mouse'], text: 'Look and aim. On the tactical map the mouse moves the target cursor.' },
  { keys: ['LMB', 'RMB'], text: 'Fire / aim down sights. Gunner seat: fire the turret. On the map: LMB sets a waypoint.' },
  { keys: ['Shift', 'Space'], text: 'Sprint / jump. Space also climbs in the helicopter.' },
  { keys: ['C', 'Z'], text: 'Crouch / go prone. Crouching and prone tighten spread; prone steadies the M249.' },
  { keys: ['R', 'B'], text: 'Reload / cycle fire mode. The MP5 also has a 3-round burst setting.' },
  { keys: ['1', '2', '3', '4', '5'], text: 'MK18 carbine, MP5 SMG, M249 support gun, M40 marksman rifle, M9 sidearm.' },
  { keys: ['V'], text: 'First-person / third-person camera. Aiming always uses the sights.' },
  { keys: ['G'], text: 'Throw a fragmentation grenade.' },
  { keys: ['H'], text: 'Use a medkit.' },
  { keys: ['E'], text: 'Hold to interact with the generator, terminal or supply cache.' },
  { keys: ['F'], text: 'Enter or exit the nearest vehicle. Land the helicopter before exiting.' },
  { keys: ['Q'], text: 'Squad orders on foot (then 1–4). In a vehicle: switch seat.' },
  { keys: ['Tab', 'M'], text: 'Tactical map: Tab opens on the player, M opens the full valley. Wheel or minus / plus zooms.' },
  { keys: ['T'], text: 'Task a Viper 1 gun run on the map cursor, or re-task the waypoint outside the map. Stay 22 m clear.' },
  { keys: ['I'], text: 'Inventory: switch weapons with 1–5, check ammunition, medical supplies and grenades.' },
  { keys: ['Esc'], text: 'Pause menu: resume, restart, settings, main menu.' },
];

export function ControlsPanel() {
  useEscapeBack();
  return (
    <section className="screen screen-modal" role="dialog" aria-modal="true" aria-labelledby="panel-title">
      <div className="modal-card is-wide">
        <PanelHeader overline="FIELD MANUAL // INPUT" title="CONTROLS" />
        <div className="controls-grid">
          {CONTROL_ROWS.map((row) => (
            <div key={row.text} className="control-row">
              <span className="keys">
                {row.keys.map((key) => (
                  <Kbd key={key}>{key}</Kbd>
                ))}
              </span>
              <p>{row.text}</p>
            </div>
          ))}
        </div>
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
