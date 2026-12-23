import type { CSSProperties } from 'react';
import { Heart, Skull, Target, Users, Zap } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Kbd } from '@/components/ui/kbd';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import type { HudSnapshot, HudVehicleSnapshot, HudWeaponSnapshot, Stance, ThreatLevel } from '@/types';
import { useHudState, type HitMarkerEvent, type KillFeedItem, type ToastItem } from '../store';

const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
const THREAT_LABELS: Record<ThreatLevel, string> = {
  clear: 'UNDETECTED',
  suspicious: 'SUSPICIOUS',
  combat: 'CONTACT',
};
const STANCE_LABELS: Record<Stance, string> = {
  stand: 'STANDING',
  crouch: 'CROUCHED',
  prone: 'PRONE',
};

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Top-level in-play HUD. Renders only while the game is playing or paused. */
export function HudLayer() {
  const hud = useHudState();
  const snap = hud.snapshot;
  if (!snap) return null;

  const healthPct = snap.maxHealth > 0 ? (snap.health / snap.maxHealth) * 100 : 0;
  const scopeT = snap.scopeT;
  const scoped = scopeT > 0.55;
  const low = !snap.vehicle && healthPct > 0 && healthPct < 34;
  const showWeapon = !snap.vehicle || snap.vehicle.weaponName !== null;

  return (
    <div className="hud-root">
      <div className={cn('damage-vignette', low && 'is-low')} />
      {(snap.suppression ?? 0) > 0.05 && (
        <div className="suppress-vignette" style={{ opacity: Math.min(1, (snap.suppression ?? 0) * 0.9) }} aria-hidden="true" />
      )}
      {hud.damageKey > 0 && <div key={hud.damageKey} className="damage-flash" />}
      {scopeT > 0.01 && <ScopeOverlay t={scopeT} />}

      <div className={cn('hud-tactical', scoped && 'is-scoped')} aria-hidden={scoped}>
        <ObjectivePlate snap={snap} />
        <CompassThreat snap={snap} />
        <ClockBlock snap={snap} perf={hud.perf} showPerf={hud.showPerf} />
        {snap.reticleVisible && <Reticle weapon={snap.weapon} />}

        <section className={cn('hud-vitals tac-panel', low && 'is-critical')} aria-label="Operator status">
          <div className="vitals-head">
            <span className="tac-overline">
              <Heart /> HUNTER // TF-7
            </span>
            <Badge variant="outline" className="stance-badge" data-stance={snap.sprinting ? 'sprint' : snap.vehicle ? 'stand' : snap.stance}>
              {snap.vehicle ? 'IN VEHICLE' : snap.sprinting ? 'SPRINT' : STANCE_LABELS[snap.stance]}
            </Badge>
          </div>
          <div className="vital-bar">
            <span className="vital-tag">
              <Heart /> HEALTH
            </span>
            <Progress
              value={healthPct}
              className={cn('vital-progress health', healthPct < 30 ? 'is-low' : healthPct < 60 && 'is-mid')}
            />
            <b className="vital-num">{Math.round(snap.health)}</b>
          </div>
          <div className="vital-bar">
            <span className="vital-tag">
              <Zap /> STAMINA
            </span>
            <Progress value={clamp(snap.stamina, 0, 100)} className={cn('vital-progress stamina', snap.stamina < 20 && 'is-low')} />
            <b className="vital-num">{Math.round(snap.stamina)}</b>
          </div>
          <div className="vitals-foot">
            <span>
              <Kbd>H</Kbd>
              <span className="vf-text">MEDKIT</span>
              <b>{snap.medkits}</b>
            </span>
            <span className="frag-key">
              <Kbd>G</Kbd>
              <span className="vf-text">FRAG</span>
              <b>{snap.grenades}</b>
            </span>
            <span>
              <Users />
              <span className="vf-text">BRAVO</span>
              <b>
                {snap.squadAlive}/{snap.squadTotal}
              </b>
            </span>
          </div>
          <div className="vitals-foot m2-vitals">
            <span>
              <span className="vf-text">
                {(snap.bleedRate ?? 0) > 0
                  ? `BLEEDING ${(snap.bleedRate ?? 0).toFixed(1)}/MIN ${snap.bleedLabel ?? ''}`
                  : snap.bleedLabel
                    ? `WOUNDED ${snap.bleedLabel}`
                    : 'NO WOUNDS'}
              </span>
            </span>
            <span>
              <span className="vf-text">{snap.comms === 'out_of_contact' ? 'NO CONTACT' : 'RADIO OK'}</span>
            </span>
            <span>
              <span className="vf-text">LOAD</span>
              <b>{Math.round(snap.loadKg ?? 0)} KG</b>
            </span>
          </div>
          {(snap.treatment ?? 0) > 0 && (
            <div className="vital-bar">
              <span className="vital-tag">
                <span className="vf-text">TREAT</span>
              </span>
              <Progress value={(snap.treatment ?? 0) * 100} className="vital-progress stamina" />
              <b className="vital-num">{Math.round((snap.treatment ?? 0) * 100)}%</b>
            </div>
          )}
        </section>

        <div className="hud-bottom-right">
          {snap.vehicle && <VehicleBlock vehicle={snap.vehicle} />}
          {showWeapon && <WeaponBlock weapon={snap.weapon} />}
        </div>

        <div className="hud-prompts">
          {snap.vehiclePrompt && !snap.vehicle && (
            <div className="prompt-chip is-vehicle">
              <span className="prompt-key">F</span>
              <span className="prompt-body">
                <small>Enter vehicle</small>
                <strong>{snap.vehiclePrompt}</strong>
              </span>
            </div>
          )}
          {hud.prompt && <InteractPrompt prompt={hud.prompt} />}
        </div>
      </div>

      <HitMarker hit={hud.hit} />
      <div className="hud-feeds">
        <KillFeed items={hud.killFeed} />
        <Toasts items={hud.toasts} />
      </div>
    </div>
  );
}

function ObjectivePlate({ snap }: { snap: HudSnapshot }) {
  const index = Math.min(snap.objectiveIndex + 1, Math.max(snap.objectiveTotal, 1));
  const total = Math.max(snap.objectiveTotal, 1);
  return (
    <section className="hud-objective" aria-label="Current objective">
      <div className="tac-overline">
        <Target />
        <span className="accent">CURRENT OBJECTIVE</span>
        <span className="obj-index">
          {String(index).padStart(2, '0')} / {String(total).padStart(2, '0')}
        </span>
      </div>
      <h2>{snap.objectiveTitle}</h2>
      <p>{snap.objectiveDetail}</p>
      <div className="obj-meta">
        <span className="obj-dist">{snap.objectiveDistance === null ? '— M' : `${Math.max(0, Math.round(snap.objectiveDistance))} M`}</span>
        <span>TO OBJECTIVE</span>
      </div>
    </section>
  );
}

function CompassThreat({ snap }: { snap: HudSnapshot }) {
  const heading = ((snap.heading % 360) + 360) % 360;
  const pxPerDeg = 2.15;
  const start = Math.floor((heading - 84) / 15) * 15;
  const ticks = [];
  for (let deg = start; deg <= heading + 84; deg += 15) {
    const dx = (deg - heading) * pxPerDeg;
    const norm = ((deg % 360) + 360) % 360;
    const cardinal = norm % 90 === 0;
    const major = norm % 45 === 0;
    const label = major ? CARDINALS[norm / 45] : norm % 30 === 0 ? String(norm) : '';
    ticks.push(
      <span
        key={deg}
        className={cn('compass-tick', cardinal && 'is-cardinal', major && !cardinal && 'is-major')}
        style={{ left: `calc(50% + ${dx.toFixed(1)}px)` }}
      >
        {label && <em>{label}</em>}
        <i />
      </span>,
    );
  }
  return (
    <div className="hud-compass-wrap">
      <div className="compass-ribbon" aria-label={`Compass heading ${Math.round(heading)} degrees`}>
        <span className="compass-needle" />
        {ticks}
      </div>
      <div className="compass-readout">
        <b>{String(Math.round(heading) % 360).padStart(3, '0')}°</b>
        <span>{CARDINALS[Math.round(heading / 45) % 8]}</span>
      </div>
      <div className="hud-threat" data-level={snap.threat} aria-live="polite">
        <span className="threat-dot" />
        <b>{THREAT_LABELS[snap.threat]}</b>
        <span className="threat-detail">{snap.threatDetail}</span>
      </div>
    </div>
  );
}

function ClockBlock({
  snap,
  perf,
  showPerf,
}: {
  snap: HudSnapshot;
  perf: { fps: number; tris: number; calls: number } | null;
  showPerf: boolean;
}) {
  const tris = perf ? (perf.tris >= 1000 ? `${(perf.tris / 1000).toFixed(1)}K TRIS` : `${perf.tris} TRIS`) : '';
  return (
    <aside className="hud-clock" aria-label="Mission clock">
      <div className="tac-overline">MISSION CLOCK</div>
      <div className="clock-time">{formatTime(snap.elapsed)}</div>
      <div className="clock-sub">
        BRAVO <b>{snap.squadAlive}/{snap.squadTotal}</b> // TF-7
      </div>
      {showPerf && perf && (
        <div className="hud-perf" title={`${perf.tris.toLocaleString()} triangles · ${perf.calls} draw calls · ${Math.round(perf.fps)} fps`}>
          {Math.round(perf.fps)} FPS · {tris} · {perf.calls} CALLS
        </div>
      )}
    </aside>
  );
}

function Reticle({ weapon }: { weapon: HudWeaponSnapshot }) {
  const gap = clamp(3 + weapon.spread * 3.6, 3, 24);
  const tight = weapon.ads && weapon.spread < 0.6;
  return (
    <div
      className={cn('reticle', weapon.ads && 'is-ads', tight && 'is-tight')}
      style={{ '--gap': `${gap.toFixed(1)}px` } as CSSProperties}
      aria-hidden="true"
    >
      <i className="ret-dot" />
      <i className="ret-t" />
      <i className="ret-b" />
      <i className="ret-l" />
      <i className="ret-r" />
    </div>
  );
}

function HitMarker({ hit }: { hit: HitMarkerEvent }) {
  if (hit.key === 0) return null;
  return (
    <div key={hit.key} className={cn('hitmarker', hit.headshot && 'is-head', hit.kill && 'is-kill')} aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
      {hit.kill && <span className="hitmarker-label">{hit.headshot ? 'HEADSHOT // DOWN' : 'HOSTILE DOWN'}</span>}
    </div>
  );
}

function KillFeed({ items }: { items: KillFeedItem[] }) {
  if (items.length === 0) return null;
  return (
    <div className="kill-feed" aria-live="polite">
      {items.map((item) => (
        <div key={item.id} className={cn('kill-chip', item.headshot && 'is-head')}>
          <Skull />
          {item.label}
        </div>
      ))}
    </div>
  );
}

function Toasts({ items }: { items: ToastItem[] }) {
  if (items.length === 0) return null;
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {items.map((item) => (
        <div key={item.id} className="toast-chip" data-tone={item.tone}>
          <i />
          <span>{item.message}</span>
        </div>
      ))}
    </div>
  );
}

function InteractPrompt({ prompt }: { prompt: { label: string; hint: string; progress: number } }) {
  const progress = clamp(prompt.progress, 0, 1);
  return (
    <div className={cn('prompt-chip', progress > 0.01 && 'is-active')} aria-live="polite">
      <span className="prompt-key">E</span>
      <span className="prompt-body">
        <small>{prompt.hint.toUpperCase()}</small>
        <strong>{prompt.label.toUpperCase()}</strong>
        <span className="prompt-track">
          <i style={{ width: `${(progress * 100).toFixed(1)}%` }} />
        </span>
      </span>
    </div>
  );
}

function WeaponBlock({ weapon }: { weapon: HudWeaponSnapshot }) {
  const ammoState = weapon.reloading ? 'RELOADING' : weapon.ammoInMag === 0 ? 'EMPTY' : 'READY';
  const lowMag = weapon.ammoInMag > 0 && weapon.ammoInMag <= Math.max(3, Math.ceil(weapon.magazineSize * 0.2));
  const reloadPct = clamp(weapon.reloadProgress, 0, 1) * 100;
  return (
    <section className="hud-weapon tac-panel" aria-label="Weapon status">
      <div>
        <div className="weapon-head">
          <span className="weapon-name">{weapon.name}</span>
          <Badge variant="outline" className="weapon-mode-badge">
            {weapon.fireMode.toUpperCase()}
          </Badge>
        </div>
        <div className="weapon-role">
          {weapon.role || 'WEAPON'}
          {weapon.caliber ? ` · ${weapon.caliber}` : ''}
        </div>
      </div>
      <div className="weapon-ammo">
        <span className={cn('ammo-mag', weapon.ammoInMag === 0 ? 'is-empty' : lowMag && 'is-low')}>
          {String(weapon.ammoInMag).padStart(2, '0')}
        </span>
        <span className="ammo-slash">/</span>
        <span className="ammo-reserve">{weapon.reserve < 0 ? '∞' : weapon.reserve}</span>
        <span className="ammo-state" data-state={weapon.reloading ? 'reloading' : weapon.ammoInMag === 0 ? 'empty' : 'ready'}>
          {ammoState}
        </span>
      </div>
      <div className="reload-track" data-active={weapon.reloading}>
        <span>RELOAD</span>
        <Progress value={reloadPct} className="reload-progress" />
        <span>{Math.round(reloadPct)}%</span>
      </div>
      {weapon.slotLabels.length > 0 && (
        <div className="weapon-slots" aria-label="Weapon slots">
          {weapon.slotLabels.map((label, slot) => {
            const [key, ...rest] = label.split(' ');
            const active = weapon.slotIndex === slot + 1;
            return (
              <span key={label} className={cn('weapon-slot', active && 'is-active')}>
                <b>{key}</b>
                <span>{rest.join(' ')}</span>
              </span>
            );
          })}
        </div>
      )}
    </section>
  );
}

function VehicleBlock({ vehicle }: { vehicle: HudVehicleSnapshot }) {
  const hp = clamp(vehicle.healthPct, 0, 1) * 100;
  return (
    <section className="hud-vehicle tac-panel" aria-label="Vehicle status">
      <div className="veh-head">
        <b>{vehicle.name}</b>
        <span className="veh-seat">{vehicle.seatLabel}</span>
      </div>
      <div className="veh-row">
        <span className="veh-speed">{Math.round(vehicle.speedKmh)}</span>
        <span className="veh-unit">KM/H</span>
        <div className="veh-hp-wrap">
          <span>HULL {Math.round(hp)}%</span>
          <Progress value={hp} className={cn('veh-progress', vehicle.healthPct < 0.3 && 'is-low')} />
        </div>
      </div>
      <div className="veh-hint">
        {vehicle.canExit ? `F EXIT · Q SEAT ${vehicle.seatIndex + 1}/${vehicle.seatCount}` : `Q SEAT ${vehicle.seatIndex + 1}/${vehicle.seatCount} · LAND TO EXIT`}
      </div>
    </section>
  );
}

function ScopeOverlay({ t }: { t: number }) {
  const dots = [];
  for (let i = 1; i <= 3; i++) {
    const d = i * 3.4;
    dots.push(
      <span key={`l${i}`} className="scope-mil" style={{ left: `calc(50% - ${d}vmin)`, marginLeft: '-2px', marginTop: '-2px' }} />,
      <span key={`r${i}`} className="scope-mil" style={{ left: `calc(50% + ${d}vmin)`, marginLeft: '-2px', marginTop: '-2px' }} />,
      <span key={`u${i}`} className="scope-mil" style={{ top: `calc(50% - ${d}vmin)`, marginLeft: '-2px', marginTop: '-2px' }} />,
    );
  }
  for (let i = 1; i <= 4; i++) {
    const d = 15 + i * 3;
    dots.push(<span key={`d${i}`} className="scope-mil" style={{ top: `calc(50% + ${d}vmin)`, marginLeft: '-2px', marginTop: '-2px' }} />);
  }
  return (
    <div className="scope-overlay" style={{ opacity: clamp(t, 0, 1) }} aria-hidden="true">
      <div className="scope-vignette" />
      <div className="scope-ring" />
      <span className="scope-line h" />
      <span className="scope-line v" />
      <span className="scope-post left" />
      <span className="scope-post right" />
      <span className="scope-post top" />
      <span className="scope-post bottom" />
      {dots}
      <span className="scope-dot" />
      <div className="scope-readout">
        <span>M40 MARKSMAN</span>
        <b>4×</b>
        <span>MIL-DOT</span>
        <span>100 M ZERO</span>
      </div>
    </div>
  );
}
