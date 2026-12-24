import { Gamepad2, Play, RotateCcw, Settings, Target } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { uiActions, useHudState, useUiState } from '../store';

function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

const KEY_STRIP: Array<{ keys: string[]; label: string }> = [
  { keys: ['WASD'], label: 'MOVE' },
  { keys: ['SHIFT'], label: 'SPRINT' },
  { keys: ['LMB'], label: 'FIRE' },
  { keys: ['RMB'], label: 'AIM' },
  { keys: ['R'], label: 'RELOAD' },
  { keys: ['B'], label: 'FIRE MODE' },
  { keys: ['G'], label: 'FRAG' },
  { keys: ['E'], label: 'INTERACT' },
  { keys: ['C', 'Z'], label: 'STANCE' },
  { keys: ['V'], label: 'VIEW' },
  { keys: ['F'], label: 'VEHICLE' },
  { keys: ['H'], label: 'MEDKIT' },
  { keys: ['Q'], label: 'ORDERS' },
  { keys: ['TAB'], label: 'MAP' },
  { keys: ['I'], label: 'INVENTORY' },
  { keys: ['J'], label: 'CONTRACTS' },
  { keys: ['L'], label: 'JOURNAL' },
  { keys: ['ESC'], label: 'PAUSE' },
];

export function PauseScreen() {
  const { pauseReason, saveStatus } = useUiState();
  const objective = useHudState().snapshot;
  const objectiveIndex = objective ? Math.min(objective.objectiveIndex + 1, Math.max(objective.objectiveTotal, 1)) : 0;
  const objectiveTotal = objective ? Math.max(objective.objectiveTotal, 1) : 0;
  const copy =
    pauseReason === 'lock'
      ? 'Mouse released. Resume to take control again.'
      : pauseReason === 'error'
        ? 'The browser did not grant mouse capture. Click Resume to try again.'
        : 'Take a breath. The valley will wait.';
  return (
    <section className="screen screen-modal" role="dialog" aria-modal="true" aria-labelledby="pause-title">
      <div className="modal-card">
        <div className="tac-overline">
          <span className="accent">OPERATION SUSPENDED</span>
        </div>
        <h2 className="modal-title" id="pause-title">
          PAUSED
        </h2>
        <p className="modal-copy">{copy}</p>

        {objective && (
          <div className="pause-objective" aria-label="Current objective">
            <span className="tac-overline">
              <Target />
              <span className="accent">CURRENT OBJECTIVE</span>
              <span className="pause-objective-index">
                {String(objectiveIndex).padStart(2, '0')} / {String(objectiveTotal).padStart(2, '0')}
              </span>
            </span>
            <b>{objective.objectiveTitle}</b>
            <p>{objective.objectiveDetail}</p>
            {objective.objectiveDistance !== null && (
              <span className="pause-objective-dist">{Math.max(0, Math.round(objective.objectiveDistance))} M TO OBJECTIVE</span>
            )}
          </div>
        )}

        <div className="modal-actions">
          <Button autoFocus className="menu-btn menu-btn-primary" onClick={() => uiActions.resume()}>
            <Play data-icon="inline-start" />
            RESUME OPERATION
          </Button>
          <Button variant="outline" className="menu-btn menu-btn-ghost" onClick={() => uiActions.saveGame()}>
            SAVE GAME
          </Button>
          <Button variant="outline" className="menu-btn menu-btn-ghost" onClick={() => uiActions.restart()}>
            <RotateCcw data-icon="inline-start" />
            RESTART
          </Button>
          <Button variant="outline" className="menu-btn menu-btn-ghost" onClick={() => uiActions.openPanel('settings')}>
            <Settings data-icon="inline-start" />
            SETTINGS
          </Button>
          <Button variant="outline" className="menu-btn menu-btn-ghost" onClick={() => uiActions.openPanel('controls')}>
            <Gamepad2 data-icon="inline-start" />
            CONTROLS
          </Button>
          <Button variant="outline" className="menu-btn menu-btn-ghost" onClick={() => uiActions.mainMenu()}>
            MAIN MENU
          </Button>
        </div>
        {saveStatus && <p className="modal-copy save-status">{saveStatus}</p>}
        <div className="keystrip">
          {KEY_STRIP.map((item) => (
            <span key={item.label}>
              <span className="kbd-row">
                {item.keys.map((key) => (
                  <Kbd key={key}>{key}</Kbd>
                ))}
              </span>
              {item.label}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

export function FailedScreen() {
  const { failedSnapshot } = useUiState();
  return (
    <section className="screen screen-modal" role="dialog" aria-modal="true" aria-labelledby="failed-title">
      <div className="modal-card is-danger">
        <div className="tac-overline">
          <span className="accent">SIGNAL LOST // AFTER-ACTION REPORT</span>
        </div>
        <h2 className="modal-title" id="failed-title">
          MISSION <span>FAILED</span>
        </h2>
        <p className="modal-copy">{failedSnapshot?.reason ?? 'The operation could not be completed.'}</p>
        <div className="modal-actions">
          <Button autoFocus className="menu-btn menu-btn-primary" onClick={() => uiActions.restart()}>
            <RotateCcw data-icon="inline-start" />
            RETRY OPERATION
          </Button>
          <Button variant="outline" className="menu-btn menu-btn-ghost" onClick={() => uiActions.mainMenu()}>
            MAIN MENU
          </Button>
        </div>
      </div>
    </section>
  );
}

export function CompleteScreen() {
  const { complete } = useUiState();
  if (!complete) return null;
  const { snapshot, stats, copy } = complete;
  const total = String(snapshot.objectives.length).padStart(2, '0');
  return (
    <section className="screen screen-modal" role="dialog" aria-modal="true" aria-labelledby="complete-title">
      <div className="modal-card is-success">
        <div className="tac-overline">
          <span className="pulse-dot" />
          <span className="accent">AFTER-ACTION REPORT</span>
        </div>
        <h2 className="modal-title" id="complete-title">
          MISSION <span>COMPLETE</span>
        </h2>
        <p className="modal-copy">{copy}</p>
        <div className="stat-grid">
          <div>
            <span>TIME IN FIELD</span>
            <b>{formatTime(snapshot.elapsed)}</b>
          </div>
          <div>
            <span>OBJECTIVES</span>
            <b className="is-amber">
              {total} / {total}
            </b>
          </div>
          <div>
            <span>HOSTILES DOWN</span>
            <b>{stats.kills}</b>
          </div>
          <div>
            <span>BRAVO</span>
            <b>
              {stats.squadAlive} / {stats.squadTotal}
            </b>
          </div>
        </div>
        <div className="modal-actions">
          <Button autoFocus className="menu-btn menu-btn-primary" onClick={() => uiActions.restart()}>
            <RotateCcw data-icon="inline-start" />
            RUN IT AGAIN
          </Button>
          <Button variant="outline" className="menu-btn menu-btn-ghost" onClick={() => uiActions.mainMenu()}>
            MAIN MENU
          </Button>
        </div>
      </div>
    </section>
  );
}
