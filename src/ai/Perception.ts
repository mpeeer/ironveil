import type { Physics } from '../core/Physics';
import type { Vector3Like } from '../types';

export interface SoundStimulus {
  position: Vector3Like;
  /** Base hearing radius in metres. */
  radius: number;
  /** 0..1 multiplier applied to the radius. */
  loudness: number;
  kind?: 'gunfire' | 'footstep' | 'explosion';
}

export interface NavConfig {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Grid spacing in metres. */
  cellSize: number;
  heightAt: (x: number, z: number) => number;
}

interface CoverPoint {
  x: number;
  z: number;
  /** Direction from the cover cell toward the blocking obstacle. */
  bx: number;
  bz: number;
}

interface HeapNode {
  index: number;
  f: number;
}

class MinHeap {
  private readonly items: HeapNode[] = [];

  get size(): number {
    return this.items.length;
  }

  push(node: HeapNode): void {
    const items = this.items;
    items.push(node);
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (items[parent].f <= items[i].f) break;
      [items[parent], items[i]] = [items[i], items[parent]];
      i = parent;
    }
  }

  pop(): HeapNode | undefined {
    const items = this.items;
    if (items.length === 0) return undefined;
    const top = items[0];
    const last = items.pop() as HeapNode;
    if (items.length > 0) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const left = i * 2 + 1;
        const right = left + 1;
        let smallest = i;
        if (left < items.length && items[left].f < items[smallest].f) smallest = left;
        if (right < items.length && items[right].f < items[smallest].f) smallest = right;
        if (smallest === i) break;
        [items[i], items[smallest]] = [items[smallest], items[i]];
        i = smallest;
      }
    }
    return top;
  }
}

const DIRS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

/**
 * Navigation grid for AI movement.
 *
 * The valley is a procedural heightfield with cover, containers and trees placed
 * at runtime, so the runtime builds a coarse walkable grid from downward physics
 * rays once at load. Every cell knows its ground height; obstacles are cells whose
 * ground is blocked. A* with string-pulling returns smoothed paths, and cells next
 * to obstacles become cached cover points for tactical movement.
 */
export class NavMeshRuntime {
  private readonly cols: number;
  private readonly rows: number;
  private readonly cellSize: number;
  private readonly minX: number;
  private readonly maxX: number;
  private readonly minZ: number;
  private readonly maxZ: number;
  private readonly heightAt: (x: number, z: number) => number;

  private walkable = new Uint8Array(0);
  private blockedByObstacle = new Uint8Array(0);
  private coverPoints: CoverPoint[] = [];
  private ready = false;

  // Reusable A* buffers.
  private gScore = new Float32Array(0);
  private cameFrom = new Int32Array(0);
  private stamp = new Int32Array(0);
  private closed = new Int32Array(0);
  private currentStamp = 0;
  private readonly heap = new MinHeap();

  constructor(
    private readonly physics: Physics,
    config: NavConfig,
  ) {
    this.minX = config.minX;
    this.maxX = config.maxX;
    this.minZ = config.minZ;
    this.maxZ = config.maxZ;
    this.cellSize = config.cellSize;
    this.heightAt = config.heightAt;
    this.cols = Math.floor((this.maxX - this.minX) / this.cellSize) + 1;
    this.rows = Math.floor((this.maxZ - this.minZ) / this.cellSize) + 1;
  }

  get isReady(): boolean {
    return this.ready;
  }

  get coverPointCount(): number {
    return this.coverPoints.length;
  }

  /** Samples the physics world to mark walkable cells and cover candidates. */
  build(): void {
    if (this.ready) return;
    const total = this.cols * this.rows;
    this.walkable = new Uint8Array(total);
    this.blockedByObstacle = new Uint8Array(total);

    for (let cz = 0; cz < this.rows; cz++) {
      for (let cx = 0; cx < this.cols; cx++) {
        const x = this.minX + cx * this.cellSize;
        const z = this.minZ + cz * this.cellSize;
        const ground = this.heightAt(x, z);
        const hit = this.physics.castRay({ x, y: ground + 1.5, z }, { x: 0, y: -1, z: 0 }, 2.6);
        const idx = cz * this.cols + cx;
        if (hit && Math.abs(hit.point.y - ground) < 0.5) {
          this.walkable[idx] = 1;
        } else {
          this.blockedByObstacle[idx] = 1;
        }
      }
    }

    // Cover: a walkable cell beside at least one blocked cell.
    this.coverPoints = [];
    for (let cz = 1; cz < this.rows - 1; cz++) {
      for (let cx = 1; cx < this.cols - 1; cx++) {
        const idx = cz * this.cols + cx;
        if (!this.walkable[idx]) continue;
        let bx = 0;
        let bz = 0;
        for (let d = 0; d < 4; d++) {
          const [dx, dz] = DIRS[d];
          const n = (cz + dz) * this.cols + (cx + dx);
          if (this.blockedByObstacle[n]) {
            bx += dx;
            bz += dz;
          }
        }
        if (bx !== 0 || bz !== 0) {
          const len = Math.hypot(bx, bz);
          this.coverPoints.push({
            x: this.minX + cx * this.cellSize,
            z: this.minZ + cz * this.cellSize,
            bx: bx / len,
            bz: bz / len,
          });
        }
      }
    }

    this.gScore = new Float32Array(total);
    this.cameFrom = new Int32Array(total);
    this.stamp = new Int32Array(total);
    this.closed = new Int32Array(total);
    this.currentStamp = 0;
    this.ready = true;
  }

  private inBounds(cx: number, cz: number): boolean {
    return cx >= 0 && cz >= 0 && cx < this.cols && cz < this.rows;
  }

  private toCell(x: number, z: number): [number, number] {
    return [
      Math.min(this.cols - 1, Math.max(0, Math.round((x - this.minX) / this.cellSize))),
      Math.min(this.rows - 1, Math.max(0, Math.round((z - this.minZ) / this.cellSize))),
    ];
  }

  private cellCenter(cx: number, cz: number): Vector3Like {
    const x = this.minX + cx * this.cellSize;
    const z = this.minZ + cz * this.cellSize;
    return { x, y: this.heightAt(x, z), z };
  }

  private cellWalkable(cx: number, cz: number): boolean {
    return this.inBounds(cx, cz) && this.walkable[cz * this.cols + cx] === 1;
  }

  isWalkableAt(x: number, z: number): boolean {
    if (!this.ready) return false;
    const [cx, cz] = this.toCell(x, z);
    return this.cellWalkable(cx, cz);
  }

  /** Closest walkable cell centre within maxRadius metres, or null. */
  nearestWalkable(point: Vector3Like, maxRadius = 10): Vector3Like | null {
    if (!this.ready) return null;
    const [ox, oz] = this.toCell(point.x, point.z);
    const maxRing = Math.ceil(maxRadius / this.cellSize);
    if (this.cellWalkable(ox, oz)) return this.cellCenter(ox, oz);

    let best: Vector3Like | null = null;
    let bestDist = Infinity;
    for (let r = 1; r <= maxRing; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const cx = ox + dx;
          const cz = oz + dz;
          if (!this.cellWalkable(cx, cz)) continue;
          const center = this.cellCenter(cx, cz);
          const dist = Math.hypot(center.x - point.x, center.z - point.z);
          if (dist <= maxRadius && dist < bestDist) {
            bestDist = dist;
            best = center;
          }
        }
      }
      if (best) return best;
    }
    return best;
  }

  /** A random walkable point around a centre, used for search and flanks. */
  randomPointNear(center: Vector3Like, radius: number): Vector3Like | null {
    if (!this.ready) return null;
    for (let attempt = 0; attempt < 8; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = radius * (0.35 + Math.random() * 0.65);
      const x = center.x + Math.cos(angle) * dist;
      const z = center.z + Math.sin(angle) * dist;
      const snapped = this.nearestWalkable({ x, y: this.heightAt(x, z), z }, 2.5);
      if (snapped) return snapped;
    }
    return null;
  }

  /** A* path between two world points, smoothed and with ground heights. */
  findPath(from: Vector3Like, to: Vector3Like): Vector3Like[] {
    if (!this.ready) return [];
    const startSnap = this.nearestWalkable(from, 6);
    const endSnap = this.nearestWalkable(to, 6);
    if (!startSnap || !endSnap) return [];

    const [sx, sz] = this.toCell(startSnap.x, startSnap.z);
    const [ex, ez] = this.toCell(endSnap.x, endSnap.z);
    const startIdx = sz * this.cols + sx;
    const endIdx = ez * this.cols + ex;
    if (startIdx === endIdx) return [endSnap];

    const cols = this.cols;
    this.currentStamp++;
    if (this.currentStamp > 2_000_000_000) {
      this.stamp.fill(0);
      this.closed.fill(0);
      this.currentStamp = 1;
    }
    const stamp = this.currentStamp;
    const g = this.gScore;
    const came = this.cameFrom;
    const visited = this.stamp;
    const closed = this.closed;
    const heap = this.heap;
    // MinHeap has no clear(); drain leftovers from a cancelled search.
    while (heap.size > 0) heap.pop();

    const heuristic = (cx: number, cz: number): number => {
      const dx = Math.abs(cx - ex);
      const dz = Math.abs(cz - ez);
      return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
    };

    g[startIdx] = 0;
    visited[startIdx] = stamp;
    came[startIdx] = -1;
    heap.push({ index: startIdx, f: heuristic(sx, sz) });

    let found = false;
    let expansions = 0;
    while (heap.size > 0 && expansions < 6000) {
      const node = heap.pop() as HeapNode;
      const idx = node.index;
      if (closed[idx] === stamp) continue;
      closed[idx] = stamp;
      expansions++;
      if (idx === endIdx) {
        found = true;
        break;
      }
      const cx = idx % cols;
      const cz = (idx - cx) / cols;
      for (let d = 0; d < DIRS.length; d++) {
        const [dx, dz, cost] = DIRS[d];
        const nx = cx + dx;
        const nz = cz + dz;
        if (!this.inBounds(nx, nz)) continue;
        const nIdx = nz * cols + nx;
        if (this.walkable[nIdx] !== 1 || closed[nIdx] === stamp) continue;
        // No corner cutting on diagonals.
        if (dx !== 0 && dz !== 0) {
          if (!this.cellWalkable(cx + dx, cz) || !this.cellWalkable(cx, cz + dz)) continue;
        }
        const tentative = g[idx] + cost;
        if (visited[nIdx] !== stamp || tentative < g[nIdx]) {
          g[nIdx] = tentative;
          came[nIdx] = idx;
          visited[nIdx] = stamp;
          heap.push({ index: nIdx, f: tentative + heuristic(nx, nz) * 1.001 });
        }
      }
    }
    if (!found) return [];

    const cellPath: number[] = [];
    let cursor = endIdx;
    while (cursor !== -1) {
      cellPath.push(cursor);
      if (cursor === startIdx) break;
      cursor = came[cursor];
    }
    if (cellPath[cellPath.length - 1] !== startIdx) return [];
    cellPath.reverse();

    const points: Vector3Like[] = cellPath.map((idx) => {
      const cx = idx % cols;
      const cz = (idx - cx) / cols;
      return this.cellCenter(cx, cz);
    });
    if (points.length > 0) points[points.length - 1] = endSnap;

    return this.smooth(points);
  }

  private cellLineWalkable(ax: number, az: number, bx: number, bz: number): boolean {
    const dist = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(dist / (this.cellSize * 0.4)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = ax + (bx - ax) * t;
      const z = az + (bz - az) * t;
      if (!this.isWalkableAt(x, z)) return false;
    }
    return true;
  }

  private smooth(points: Vector3Like[]): Vector3Like[] {
    if (points.length <= 2) return points;
    const out: Vector3Like[] = [points[0]];
    let anchor = 0;
    while (anchor < points.length - 1) {
      let furthest = anchor + 1;
      for (let i = points.length - 1; i > anchor + 1; i--) {
        if (this.cellLineWalkable(points[anchor].x, points[anchor].z, points[i].x, points[i].z)) {
          furthest = i;
          break;
        }
      }
      out.push(points[furthest]);
      anchor = furthest;
    }
    return out;
  }

  /**
   * Picks a cover cell near `from` that lies beside an obstacle facing the threat
   * and has a clear line of fire toward the threat's eye height (shoulder peek).
   */
  findCover(from: Vector3Like, threat: Vector3Like, maxDistance = 14): Vector3Like | null {
    if (!this.ready) return null;
    const threatEye = { x: threat.x, y: threat.y + 1.45, z: threat.z };
    let best: Vector3Like | null = null;
    let bestScore = Infinity;

    for (const candidate of this.coverPoints) {
      const dxFrom = candidate.x - from.x;
      const dzFrom = candidate.z - from.z;
      const distFrom = Math.hypot(dxFrom, dzFrom);
      if (distFrom > maxDistance || distFrom < 0.4) continue;

      const dxThreat = threat.x - candidate.x;
      const dzThreat = threat.z - candidate.z;
      const distThreat = Math.hypot(dxThreat, dzThreat);
      if (distThreat < 5 || distThreat > 48) continue;

      // The obstacle should sit on the side that faces the threat.
      const facing = (candidate.bx * dxThreat + candidate.bz * dzThreat) / (distThreat || 1);
      if (facing < 0.25) continue;

      const y = this.heightAt(candidate.x, candidate.z);
      const eye = { x: candidate.x, y: y + 1.5, z: candidate.z };
      if (!this.physics.hasLineOfSight(eye, threatEye)) continue;

      // Prefer close cover, with a mild preference for medium range from the threat.
      const rangePenalty = Math.abs(distThreat - 24) * 0.06;
      const score = distFrom + rangePenalty;
      if (score < bestScore) {
        bestScore = score;
        best = { x: candidate.x, y, z: candidate.z };
      }
    }
    return best;
  }
}

export interface PathProgress {
  index: number;
  moved: boolean;
  arrived: boolean;
  dx: number;
  dz: number;
}

/**
 * Moves `position` along a path. Stops inside the final point and returns whether
 * the unit arrived. Terrain height follows the path point.
 */
export function advanceAlongPath(
  position: Vector3Like,
  path: Vector3Like[],
  index: number,
  speed: number,
  dt: number,
  heightAt: (x: number, z: number) => number,
  stopDistance = 0.4,
): PathProgress {
  if (index >= path.length) {
    return { index, moved: false, arrived: true, dx: 0, dz: 0 };
  }

  const target = path[index];
  let dx = target.x - position.x;
  let dz = target.z - position.z;
  let dist = Math.hypot(dx, dz);
  if (dist <= stopDistance) {
    const nextIndex = index + 1;
    if (nextIndex >= path.length) {
      return { index: nextIndex, moved: false, arrived: true, dx: 0, dz: 0 };
    }
    const next = path[nextIndex];
    dx = next.x - position.x;
    dz = next.z - position.z;
    dist = Math.hypot(dx, dz);
    index = nextIndex;
  }

  const step = speed * dt;
  const travel = Math.min(step, dist);
  const ux = dx / (dist || 1);
  const uz = dz / (dist || 1);
  const ox = position.x;
  const oz = position.z;
  position.x += ux * travel;
  position.z += uz * travel;
  position.y = heightAt(position.x, position.z);

  let arrived = false;
  if (dist - travel <= stopDistance) {
    index++;
    if (index >= path.length) arrived = true;
  }
  return { index, moved: travel > 0.0005, arrived, dx: position.x - ox, dz: position.z - oz };
}

export interface SightOptions {
  /** Horizontal field of view in degrees (full cone). */
  fovDeg: number;
  maxRange: number;
}

/**
 * Sight and sound checks shared by hostile and friendly AI.
 * Sight is a view cone plus a physics ray to the target's eye point.
 */
export class PerceptionSystem {
  constructor(private readonly physics: Physics) {}

  hasLineOfSight(from: Vector3Like, to: Vector3Like): boolean {
    return this.physics.hasLineOfSight(from, to);
  }

  canSee(observerEye: Vector3Like, forward: { x: number; z: number }, target: Vector3Like, options: SightOptions): boolean {
    const dx = target.x - observerEye.x;
    const dz = target.z - observerEye.z;
    const dist = Math.hypot(dx, dz);
    if (dist > options.maxRange) return false;
    if (dist > 0.6) {
      const fl = Math.hypot(forward.x, forward.z) || 1;
      const dot = (dx * forward.x + dz * forward.z) / (dist * fl);
      if (dot < Math.cos((options.fovDeg * Math.PI) / 360)) return false;
    }
    return this.physics.hasLineOfSight(observerEye, target);
  }

  hear(listener: Vector3Like, stimulus: SoundStimulus): boolean {
    const reach = stimulus.radius * Math.max(0, stimulus.loudness);
    if (reach <= 0) return false;
    const dx = listener.x - stimulus.position.x;
    const dy = listener.y - stimulus.position.y;
    const dz = listener.z - stimulus.position.z;
    return dx * dx + dy * dy + dz * dz <= reach * reach;
  }
}
