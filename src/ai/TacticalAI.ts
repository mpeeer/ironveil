/**
 * Tactical AI helpers (M2, docs/03 §7): cover scoring, flank planning and
 * lean-out fire windows. Pure geometry so SquadAI can call it without Three.js.
 */
import type { Vector3Like } from '../types';

export interface CoverPoint2D {
  x: number;
  z: number;
  /** Unit-ish direction from the cover cell toward the adjacent obstacle. */
  bx: number;
  bz: number;
}

export interface CoverScoreContext {
  from: Vector3Like;
  target: Vector3Like;
  /** Preferred flank side point (shorter distance is better). */
  preferred?: Vector3Like | null;
  /** Other known threats that could see this cover point. */
  otherThreats?: Vector3Like[];
  squadPositions?: Vector3Like[];
  occupiedPositions?: Vector3Like[];
}

export interface FlankPlan {
  side: 'left' | 'right';
  flankPos: Vector3Like;
  approachPos: Vector3Like;
}

export interface FlankMember {
  id: string;
  position: Vector3Like;
}

export interface FlankRole {
  id: string;
  role: 'base' | 'flanker';
  flankPos: Vector3Like | null;
  approachPos: Vector3Like | null;
}

export interface FlankOptions {
  angleDeg: number;
  minDistanceM: number;
  maxDistanceM: number;
}

function flatDistance(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/**
 * Score a cover candidate (docs/03 §7.1). Higher is better:
 *   blocks the nearest threat, is not exposed to other threats, stays close
 *   to the preferred side, keeps a safe distance from the threat, offers flank
 *   potential, stays near squad mates, and is not already occupied.
 */
export function scoreCover(candidate: CoverPoint2D, ctx: CoverScoreContext, dangerRadius = 14): number {
  const toThreatX = ctx.target.x - candidate.x;
  const toThreatZ = ctx.target.z - candidate.z;
  const distThreat = Math.hypot(toThreatX, toThreatZ) || 1;
  const facing = (candidate.bx * toThreatX + candidate.bz * toThreatZ) / distThreat;
  const blocksLine = facing >= 0.25 ? 1 : 0;

  const blocksOther = (ctx.otherThreats ?? []).filter((threat) => {
    const dx = threat.x - candidate.x;
    const dz = threat.z - candidate.z;
    const dist = Math.hypot(dx, dz) || 1;
    return (candidate.bx * dx + candidate.bz * dz) / dist >= 0.25;
  }).length;
  const exposedOther = Math.min(1, blocksOther * 0.5);

  const preferredDist = ctx.preferred ? flatDistance(candidate, ctx.preferred) : flatDistance(candidate, ctx.from);
  const closer = 1 - Math.min(1, preferredDist / 30);

  const safe = 1 - Math.min(1, Math.abs(distThreat - dangerRadius) / dangerRadius);

  // Flanking potential: angle off the shooter-to-target axis, 30-60 degrees is ideal.
  const fromX = ctx.from.x - candidate.x;
  const fromZ = ctx.from.z - candidate.z;
  const fromLen = Math.hypot(fromX, fromZ) || 1;
  const cos = Math.max(-1, Math.min(1, (fromX * toThreatX + fromZ * toThreatZ) / (fromLen * distThreat)));
  const angle = (Math.acos(cos) * 180) / Math.PI;
  const flank = Math.max(0, 1 - Math.abs(angle - 45) / 45);

  const nearMate = (ctx.squadPositions ?? []).some((mate) => flatDistance(mate, candidate) <= 6 && flatDistance(mate, ctx.from) > 0.5) ? 1 : 0;
  const occupied = (ctx.occupiedPositions ?? []).some((pos) => flatDistance(pos, candidate) < 1.2) ? 1 : 0;

  return (
    1.0 * blocksLine -
    0.8 * exposedOther +
    0.6 * closer +
    0.5 * safe -
    0.5 * (distThreat / 48) -
    0.5 * (distThreat / dangerRadius) +
    0.5 * flank +
    0.4 * nearMate -
    1.0 * occupied
  );
}

/** Picks the best cover point from a candidate list. */
export function chooseCover(candidates: CoverPoint2D[], ctx: CoverScoreContext): CoverPoint2D | null {
  let best: CoverPoint2D | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const candidate of candidates) {
    const score = scoreCover(candidate, ctx);
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

/**
 * Computes a flanking position 30-60 degrees off the target-to-shooter axis,
 * clamped to the configured distance band. Left and right mirror each other.
 */
export function planFlank(from: Vector3Like, target: Vector3Like, side: 'left' | 'right', opts: FlankOptions): FlankPlan {
  const dx = from.x - target.x;
  const dz = from.z - target.z;
  const baseAngle = Math.atan2(dx, dz);
  const offset = (opts.angleDeg * Math.PI) / 180;
  const angle = side === 'left' ? baseAngle + offset : baseAngle - offset;
  const wanted = Math.min(opts.maxDistanceM, Math.max(opts.minDistanceM, Math.hypot(dx, dz)));
  // Use two thirds of the max band so the flanker closes in rather than circling wide.
  const distance = Math.min(opts.maxDistanceM, Math.max(opts.minDistanceM, (opts.minDistanceM + opts.maxDistanceM) / 2 + (wanted - opts.minDistanceM) * 0.15));
  const flankX = target.x + Math.sin(angle) * distance;
  const flankZ = target.z + Math.cos(angle) * distance;

  // Approach point: halfway, pushed outward from the direct line for a curved path.
  const midX = (from.x + flankX) / 2;
  const midZ = (from.z + flankZ) / 2;
  const outX = flankX - target.x;
  const outZ = flankZ - target.z;
  const outLen = Math.hypot(outX, outZ) || 1;
  const approachX = midX + (outX / outLen) * 3.5;
  const approachZ = midZ + (outZ / outLen) * 3.5;

  const y = target.y;
  return {
    side,
    flankPos: { x: flankX, y, z: flankZ },
    approachPos: { x: approachX, y, z: approachZ },
  };
}

/**
 * Assigns a base of fire and flankers for a squad of 2-3 soldiers.
 * The soldier nearest the target holds as base of fire; the others flank.
 */
export function assignFlankRoles(
  members: FlankMember[],
  target: Vector3Like,
  side: 'left' | 'right',
  opts: FlankOptions,
): FlankRole[] {
  if (members.length === 0) return [];
  const sorted = [...members].sort((a, b) => flatDistance(a.position, target) - flatDistance(b.position, target));
  const base = sorted[0];
  const roles: FlankRole[] = members.map((m) => ({ id: m.id, role: m === base ? 'base' : 'flanker', flankPos: null, approachPos: null }));
  let flankerIndex = 0;
  for (const role of roles) {
    if (role.role !== 'flanker') continue;
    const member = members.find((m) => m.id === role.id);
    if (!member) continue;
    // Spread multiple flankers slightly apart along the arc.
    const spreadOpts: FlankOptions =
      flankerIndex === 0 ? opts : { ...opts, angleDeg: Math.min(60, opts.angleDeg + 14) };
    const plan = planFlank(member.position, target, side, spreadOpts);
    role.flankPos = plan.flankPos;
    role.approachPos = plan.approachPos;
    flankerIndex++;
  }
  return roles;
}

/**
 * Lean-out fire: how long a soldier exposes itself to fire. Suppression makes
 * the soldier duck sooner (shorter window) but also shoot less accurately.
 */
export function leanOutWindow(baseSec: number, suppression: number): number {
  const s = Math.min(1, Math.max(0, suppression));
  return Math.max(0.25, baseSec * (1 - 0.6 * s));
}
