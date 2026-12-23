import { ChevronRight, Gamepad2, ListChecks, RotateCcw, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { Separator } from '@/components/ui/separator';
import { uiActions, useUiState } from '../store';

const FALLBACK_NOTE =
  'New in build 0.7: a full tactical HUD, redesigned menus and a reworked weapon system. Every gun has its own recoil, spread, reload sequence and damage falloff. Watch the crosshair bloom, tap fire for accuracy, and use cover.';

export function StartScreen() {
  const ui = useUiState();
  const briefing = ui.briefing;
  const opCount = ui.operations.length;

  return (
    <section className="screen screen-start" aria-label="Main menu">
      <div className="start-grid">
        <div className="start-main">
          <div className="start-kicker">
            <span className="diamond" />
            TASK FORCE 7 // TACTICAL REBUILD 0.7
          </div>
          <h1 className="start-title">
            IRON<span>VEIL</span>
          </h1>
          <p className="start-lede">
            A browser tactical sandbox in Duskwatch Valley. Lead Bravo squad through relay stations, armoured convoys and
            dusk ridges with five reworked weapons, armour, helicopters and Viper 1 close air support on call.
          </p>

          <div className="start-actions">
            {ui.saveAvailable && (
              <Button size="lg" variant="outline" className="menu-btn menu-btn-ghost" onClick={() => uiActions.continueRun()}>
                <RotateCcw data-icon="inline-start" />
                <span>{ui.continueLabel}</span>
              </Button>
            )}
            <Button size="lg" className="menu-btn menu-btn-primary" onClick={() => uiActions.deploy()}>
              <span className="btn-tag">01</span>
              <span>{briefing?.deployLabel ?? 'DEPLOY // VALLEY RELAY'}</span>
              <ChevronRight data-icon="inline-end" />
            </Button>
            <div className="start-actions-row">
              <Button variant="outline" className="menu-btn menu-btn-ghost" onClick={() => uiActions.openPanel('operations')}>
                <ListChecks data-icon="inline-start" />
                OPERATIONS
              </Button>
              <Button variant="outline" className="menu-btn menu-btn-ghost" onClick={() => uiActions.openPanel('settings')}>
                <Settings data-icon="inline-start" />
                SETTINGS
              </Button>
              <Button variant="outline" className="menu-btn menu-btn-ghost" onClick={() => uiActions.openPanel('controls')}>
                <Gamepad2 data-icon="inline-start" />
                CONTROLS
              </Button>
            </div>
          </div>

          <div className="start-keys" aria-label="Quick controls">
            <span>
              <span className="kbd-row">
                <Kbd>WASD</Kbd>
              </span>
              MOVE / DRIVE
            </span>
            <span>
              <span className="kbd-row">
                <Kbd>LMB</Kbd>
                <Kbd>RMB</Kbd>
              </span>
              FIRE / AIM
            </span>
            <span>
              <span className="kbd-row">
                <Kbd>R</Kbd>
                <Kbd>B</Kbd>
              </span>
              RELOAD / FIRE MODE
            </span>
            <span>
              <span className="kbd-row">
                <Kbd>1</Kbd>–<Kbd>5</Kbd>
              </span>
              WEAPONS
            </span>
            <span>
              <span className="kbd-row">
                <Kbd>Tab</Kbd>
                <Kbd>I</Kbd>
              </span>
              MAP / INVENTORY
            </span>
            <span>
              <span className="kbd-row">
                <Kbd>Q</Kbd>
              </span>
              SQUAD ORDERS
            </span>
          </div>
          <p className="start-fine">
            Desktop only · mouse and keyboard · WebGL 2 · Latest build 0.7 with HUD, reworked menus and weapons
          </p>
        </div>

        <aside className="start-aside tac-panel" aria-label="Situation report">
          <div className="aside-head">
            <span className="pulse-dot" />
            SITREP // DUSKWATCH VALLEY
          </div>
          <div className="aside-op">
            <small>ACTIVE OPERATION{opCount > 1 ? ` // ${opCount} AVAILABLE` : ''}</small>
            <b>{briefing?.title ?? 'Valley Relay'}</b>
          </div>
          <dl className="aside-grid">
            <div>
              <dt>PRIMARY</dt>
              <dd>{briefing?.primary ?? 'Restore the relay'}</dd>
            </div>
            <div>
              <dt>EXFIL</dt>
              <dd>{briefing?.exfil ?? 'West ridge pickup'}</dd>
            </div>
            <div>
              <dt>HOSTILES</dt>
              <dd>Garrison + convoy</dd>
            </div>
            <div>
              <dt>SQUAD</dt>
              <dd>Bravo · 3 operators</dd>
            </div>
          </dl>
          <Separator />
          <p className="aside-note">{briefing?.note ?? FALLBACK_NOTE}</p>
          <div className="aside-foot">
            <span>
              BRAVO <b>3/3</b>
            </span>
            <span>
              VIPER 1 <b>2 SORTIES</b>
            </span>
            <span>
              WEAPONS <b>5/5</b>
            </span>
          </div>
        </aside>
      </div>

      <footer className="start-footer">
        <span>IRONVEIL // TF-7</span>
        <span>BUILD 0.7 // THREE.JS · REACT · TAILWIND · SHADCN/UI</span>
      </footer>
    </section>
  );
}
