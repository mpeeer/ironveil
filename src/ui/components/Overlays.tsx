import { useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Kbd } from '@/components/ui/kbd';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { SQUAD_ORDERS } from '../CommandMenu';
import { getMapHeightAt, gridRef, MAP_CANVAS, MapRenderer } from '../mapRenderer';
import { uiHandlers, useUiState } from '../store';

export function InventoryOverlay() {
  const { inventoryOpen, inventoryState } = useUiState();
  const [tab, setTab] = useState('weapons');
  if (!inventoryOpen || !inventoryState) return null;
  const state = inventoryState;
  const weaponCount = state.weapons.length;

  return (
    <div className="overlay-dim" role="dialog" aria-modal="true" aria-label="Inventory">
      <div className="inv-shell">
        <div className="tac-overline">
          <span className="accent">FIELD LOADOUT // OPERATOR HUNTER</span>
        </div>
        <div className="inv-head">
          <h2 className="inv-title">INVENTORY</h2>
          <Badge variant="outline" className="stance-badge">
            {state.vehicle ? state.vehicle : `${weaponCount} WEAPON SLOTS`}
          </Badge>
        </div>
        <Tabs value={tab} onValueChange={setTab} className="inv-tabs">
          <TabsList className="inv-tablist">
            <TabsTrigger value="weapons" className="inv-tab">
              WEAPONS
            </TabsTrigger>
            <TabsTrigger value="equipment" className="inv-tab">
              EQUIPMENT
            </TabsTrigger>
          </TabsList>
          <TabsContent value="weapons">
            <div className="inv-list">
              {state.weapons.map((weapon, index) => {
                const slot = weapon.slot || index + 1;
                const meta = [weapon.role, weapon.caliber, weapon.fireMode].filter(Boolean).join(' · ') || 'VEHICLE WEAPON';
                return (
                  <div key={slot} className={cn('inv-weapon', weapon.equipped && 'is-equipped')}>
                    <span className="inv-key">{slot}</span>
                    <div className="inv-weapon-main">
                      <b>{weapon.name}</b>
                      <small>
                        {meta} · SLOT {slot}
                      </small>
                    </div>
                    <div className="inv-ammo">
                      <b>{weapon.ammoInMag}</b>
                      <span>/ {weapon.reserve < 0 ? '∞' : weapon.reserve}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </TabsContent>
          <TabsContent value="equipment">
            <div className="inv-stats">
              <div className="inv-stat">
                <span>FRAG GRENADES</span>
                <b>
                  {state.grenades} / {state.maxGrenades}
                </b>
              </div>
              <div className="inv-stat">
                <span>MEDKITS</span>
                <b>
                  {state.medkits} / {state.maxMedkits}
                </b>
              </div>
              <div className="inv-stat">
                <span>HEALTH</span>
                <b>
                  {Math.round(state.health)} / {Math.round(state.maxHealth)}
                </b>
              </div>
              <div className="inv-stat">
                <span>VEHICLE</span>
                <b>{state.vehicle ?? 'ON FOOT'}</b>
              </div>
            </div>
          </TabsContent>
        </Tabs>
        <p className="inv-note">
          {state.vehicle
            ? 'Vehicle systems take over while you are seated. Press I to close.'
            : 'Weapon slots 1–5 switch the active weapon. Press I to close.'}
        </p>
        <div className="inv-foot">
          <span className="kbd-row">
            <Kbd>1</Kbd>–<Kbd>5</Kbd>
          </span>
          <span>SWITCH WEAPON</span>
          <span className="push kbd-row">
            <Kbd>I</Kbd> CLOSE
          </span>
        </div>
      </div>
    </div>
  );
}

export function CommandOverlay() {
  const { commandOpen, commandStates, commandOrder } = useUiState();
  if (!commandOpen) return null;
  return (
    <aside className="cmd-panel" aria-label="Squad orders">
      <div className="cmd-head">
        <span>SQUAD ORDERS // BRAVO</span>
        <Kbd>Q</Kbd>
      </div>
      <div className="cmd-orders">
        {SQUAD_ORDERS.map((option) => (
          <button
            key={option.id}
            type="button"
            className={cn('cmd-order', commandOrder === option.order && 'is-current')}
            onClick={() => uiHandlers.onSquadOrder(option.order, option.side ? { side: option.side } : undefined)}
          >
            <Kbd>{option.key}</Kbd>
            <span className="cmd-order-body">
              <b>{option.title}</b>
              <em>{option.note}</em>
            </span>
          </button>
        ))}
      </div>
      <div className="cmd-roster" aria-live="polite">
        {commandStates.map((member) => {
          const hp = Math.max(0, Math.min(member.health, member.maxHealth));
          const pct = member.maxHealth > 0 ? (hp / member.maxHealth) * 100 : 0;
          return (
            <div
              key={member.id}
              className={cn('cmd-member', !member.alive && 'is-down', member.alive && hp < 35 && 'is-hurt')}
            >
              <span className="cmd-name">{member.name}</span>
              <span className="cmd-status">{member.alive ? member.status : 'DOWN'}</span>
              <span className="cmd-bar">
                <i style={{ width: `${pct.toFixed(0)}%` }} />
              </span>
            </div>
          );
        })}
      </div>
    </aside>
  );
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export function MapOverlay() {
  const { mapOpen, mapState } = useUiState();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<MapRenderer | null>(null);

  useEffect(() => {
    if (!mapOpen || !mapState) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (!rendererRef.current) rendererRef.current = new MapRenderer(getMapHeightAt());
    rendererRef.current.draw(ctx, mapState);
  }, [mapOpen, mapState]);

  if (!mapOpen || !mapState) return null;
  const state = mapState;
  const zoom = Math.max(1, Math.min(3, state.zoom));
  const support = state.airSupport;
  const sortiesText =
    support.sortiesLeft > 0
      ? `${support.sortiesLeft} ${support.sortiesLeft === 1 ? 'SORTIE' : 'SORTIES'}`
      : 'NO SORTIES';
  let stateText: string;
  let stateKey: 'busy' | 'cooldown' | 'ready' | 'empty';
  if (support.busy) {
    stateText = support.phase === 'strafe' ? 'STRAFING' : support.phase === 'egress' ? 'EGRESSING' : 'INBOUND';
    stateKey = 'busy';
  } else if (support.cooldown > 0) {
    stateText = `READY IN ${Math.ceil(support.cooldown)}S`;
    stateKey = 'cooldown';
  } else if (support.sortiesLeft > 0) {
    stateText = 'READY';
    stateKey = 'ready';
  } else {
    stateText = 'WINCHESTER';
    stateKey = 'empty';
  }
  const supportPct =
    clamp01(
      support.busy
        ? support.progress
        : support.cooldown > 0
          ? 1 - support.cooldown / Math.max(support.cooldownTotal, 1)
          : 1,
    ) * 100;
  const supportCopy = support.busy
    ? 'Gun run in progress. Close the map to watch the valley.'
    : support.sortiesLeft <= 0
      ? 'All sorties are spent for this operation.'
      : 'Move the cursor to a hostile position and press T to task an A-10 gun run. Keep 22 m clear of the target.';
  const squadAlive = state.squad.filter((m) => m.alive).length;
  const pos = `${String(Math.round(state.playerX)).padStart(3, ' ')} ${String(Math.round(-state.playerZ)).padStart(3, ' ')}`;

  return (
    <div className="map-overlay" role="dialog" aria-modal="true" aria-label="Tactical map">
      <div className="map-shell">
        <header className="map-head">
          <div>
            <span className="map-kicker">TACTICAL MAP // DUSKWATCH VALLEY</span>
            <h3>RELAY STATION SECTOR</h3>
          </div>
          <div className="map-meta">
            <span>GRID 20 M</span>
            <span>
              ZOOM <b>{zoom.toFixed(1)}×</b>
            </span>
            <span>
              CLOCK <b>{formatClock(state.elapsed)}</b>
            </span>
          </div>
        </header>
        <div className="map-body">
          <div className="map-canvas-wrap">
            <canvas
              ref={canvasRef}
              className="map-canvas"
              width={MAP_CANVAS.width}
              height={MAP_CANVAS.height}
              aria-label="Overhead map of the valley"
            />
            <div className="map-readout">
              <span>
                POS <b>{pos}</b>
              </span>
              <span>
                CURSOR <b>{gridRef(state.cursor.x, state.cursor.z)}</b>
              </span>
              <span>
                WP <b>{state.waypoint ? gridRef(state.waypoint.x, state.waypoint.z) : '—'}</b>
              </span>
              <span>
                HOSTILES <b>{state.contacts.length}</b>
              </span>
            </div>
          </div>
          <aside className="map-side">
            <section className="map-side-block">
              <span className="map-side-label">CLOSE AIR SUPPORT // VIPER 1</span>
              <div className="map-support-row">
                <b>{sortiesText}</b>
                <span data-state={stateKey}>{stateText}</span>
              </div>
              <Progress value={supportPct} className="map-support-track" />
              <p className="map-side-copy">{supportCopy}</p>
            </section>
            <section className="map-side-block">
              <span className="map-side-label">FORCE STATUS</span>
              <div className="map-stat">
                <span>HOSTILE CONTACTS</span>
                <b>{state.contacts.length}</b>
              </div>
              <div className="map-stat">
                <span>BRAVO SQUAD</span>
                <b>
                  {squadAlive} / {state.squad.length}
                </b>
              </div>
              <div className="map-stat">
                <span>ACTIVE OBJECTIVE</span>
                <b>{state.objective ? gridRef(state.objective.x, state.objective.z) : '—'}</b>
              </div>
            </section>
            {state.journal && state.journal.length > 0 && (
              <section className="map-side-block">
                <span className="map-side-label">SIGNAL LOG</span>
                <p className="map-side-copy">{state.journal[state.journal.length - 1]}</p>
              </section>
            )}
            <section className="map-side-block">
              <span className="map-side-label">MAP LEGEND</span>
              <div className="map-legend">
                <span>
                  <i className="lg-you" />
                  YOU
                </span>
                <span>
                  <i className="lg-friend" />
                  BRAVO
                </span>
                <span>
                  <i className="lg-hostile" />
                  HOSTILE
                </span>
                <span>
                  <i className="lg-obj" />
                  OBJECTIVE
                </span>
                <span>
                  <i className="lg-veh" />
                  VEHICLE
                </span>
                <span>
                  <i className="lg-wp" />
                  WAYPOINT
                </span>
                <span>
                  <i className="lg-veh" />
                  CONVOY
                </span>
                <span>
                  <i className="lg-obj" />
                  SUPPLY
                </span>
              </div>
            </section>
          </aside>
        </div>
        <footer className="map-foot">
          <span>MOVE MOUSE CURSOR</span>
          <span>
            <Kbd>LMB</Kbd> WAYPOINT
          </span>
          <span>
            <Kbd>T</Kbd> AIR SUPPORT
          </span>
          <span>
            WHEEL / <Kbd>-</Kbd>
            <Kbd>+</Kbd> ZOOM
          </span>
          <span>
            <Kbd>Tab</Kbd> CLOSE
          </span>
        </footer>
      </div>
    </div>
  );
}
