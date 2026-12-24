import { cn } from '@/lib/utils';
import { useHudState } from '../store';

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/**
 * In-play overlay layer. Zero-HUD: the field of view holds only the world, the
 * weapon viewmodel, the sniper optic and the hurt vignette. No panels, reticle,
 * prompts or text are drawn while playing.
 */
export function HudLayer() {
  const hud = useHudState();
  const snap = hud.snapshot;
  if (!snap) return null;

  const healthPct = snap.maxHealth > 0 ? (snap.health / snap.maxHealth) * 100 : 0;
  const scopeT = snap.scopeT;
  const low = !snap.inVehicle && healthPct > 0 && healthPct < 34;

  return (
    <div className="hud-root">
      <div className={cn('damage-vignette', low && 'is-low')} />
      {(snap.suppression ?? 0) > 0.05 && (
        <div className="suppress-vignette" style={{ opacity: Math.min(1, (snap.suppression ?? 0) * 0.9) }} aria-hidden="true" />
      )}
      {hud.damageKey > 0 && <div key={hud.damageKey} className="damage-flash" />}
      {scopeT > 0.01 && <ScopeOverlay t={scopeT} />}
    </div>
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
