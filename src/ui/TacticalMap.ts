export interface MapContact {
  x: number;
  z: number;
  /** Seconds since the hostile was last seen. */
  age: number;
  alerted: boolean;
}

export interface MapSquadMember {
  name: string;
  x: number;
  z: number;
  alive: boolean;
  health: number;
}

export interface MapPlace {
  name: string;
  x: number;
  z: number;
  tone: 'station' | 'exfil' | 'insert';
}

export interface MapVehicle {
  x: number;
  z: number;
  yaw: number;
  kind: string;
  occupied: boolean;
  destroyed: boolean;
  enemy: boolean;
}

export interface MapConvoy {
  x: number;
  z: number;
  yaw: number;
  label: string;
  cargo: string;
  owner: 'halcyon' | 'cinder' | 'other';
  live: boolean;
}

export interface MapNode {
  x: number;
  z: number;
  name: string;
  kind: string;
  owner: 'halcyon' | 'cinder' | 'other';
  /** Empty when intel is below the stock-reveal band. */
  stock: string;
  /** M3: enemy garrison count, shown at intel 40+; empty below that band. */
  garrison?: string;
}

export interface MapState {
  playerX: number;
  playerZ: number;
  playerYaw: number;
  contacts: MapContact[];
  squad: MapSquadMember[];
  objective: { x: number; z: number } | null;
  places: MapPlace[];
  elapsed: number;
  waypoint: { x: number; z: number } | null;
  vehicles: MapVehicle[];
  /** Supply nodes revealed under intel limits. */
  nodes: MapNode[];
  /** Convoys revealed under intel limits. */
  convoys: MapConvoy[];
  /** Latest journal entries (oldest first), shown as a signal log. */
  journal: string[];
  cursor: { x: number; z: number };
  /** 1 = full map, up to 3 = zoomed in on the player. */
  zoom: number;
}

// Map bounds match the playable valley. North (-Z) is up.
export const MAP_BOUNDS = { minX: -58, maxX: 58, minZ: -56, maxZ: 82 } as const;
export const MAP_CANVAS = { width: 700, height: 800 } as const;
const CANVAS_W = MAP_CANVAS.width;
const CANVAS_H = MAP_CANVAS.height;
const GRID_STEP = 20;
const COLUMN_LETTERS = 'ABCDEFGH';

const COLORS = {
  low: [62, 76, 58] as const,
  mid: [104, 106, 80] as const,
  high: [146, 132, 98] as const,
  grid: 'rgba(236, 229, 212, 0.12)',
  gridStrong: 'rgba(236, 229, 212, 0.24)',
  label: 'rgba(236, 229, 212, 0.62)',
  you: '#f5efe0',
  friend: '#7fe0b0',
  hostile: '#ff6a4d',
  amber: '#f2a541',
  cyan: '#4fd1ff',
  vehicle: '#c9c2a8',
  wreck: '#6f6f6a',
};

const VEHICLE_LETTERS: Record<string, string> = {
  ltv: 'L',
  truck: 'T',
  apc: 'A',
  tank: 'K',
  heli: 'H',
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

function mix(a: readonly [number, number, number], b: readonly [number, number, number], t: number): string {
  const r = Math.round(a[0] + (b[0] - a[0]) * t);
  const g = Math.round(a[1] + (b[1] - a[1]) * t);
  const bl = Math.round(a[2] + (b[2] - a[2]) * t);
  return `rgb(${r},${g},${bl})`;
}

function gridRef(x: number, z: number): string {
  const col = clamp(Math.floor((x - MAP_BOUNDS.minX) / GRID_STEP), 0, 11);
  const row = clamp(Math.floor((z - MAP_BOUNDS.minZ) / GRID_STEP) + 1, 1, 9);
  return `${String.fromCharCode(65 + col)}${row}`;
}

/**
 * Tab / M tactical map.
 *
 * The static layer (terrain relief, road, station pad, helipad, grid references)
 * is rendered once into an offscreen canvas from the world height function. The
 * dynamic layer redraws the player arrow, squad, last-known hostiles, vehicles,
 * objective, waypoint and the map cursor while the map is open. Zoom focuses on
 * the player and the mouse moves a cursor; LMB places a waypoint at the cursor.
 */
export class TacticalMap {
  readonly element: HTMLElement;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly base: HTMLCanvasElement;
  private readonly timeLabel: HTMLElement;
  private readonly playerLabel: HTMLElement;
  private readonly contactLabel: HTMLElement;
  private readonly zoomLabel: HTMLElement;
  private readonly cursorLabel: HTMLElement;
  private readonly wpLabel: HTMLElement;
  private readonly journalLabel: HTMLElement;
  private open = false;
  private readonly heightAt: (x: number, z: number) => number;

  constructor(root: HTMLElement, heightAt: (x: number, z: number) => number) {
    this.heightAt = heightAt;

    const wrapper = document.createElement('div');
    wrapper.innerHTML = /* html */ `
      <div id="tactical-map" class="map-overlay hidden" aria-label="Tactical map">
        <div class="map-shell">
          <header class="map-head">
            <div>
              <span class="map-kicker">TACTICAL MAP // DUSKWATCH VALLEY</span>
              <h3>RELAY STATION SECTOR</h3>
            </div>
            <div class="map-meta">
              <span>GRID ${GRID_STEP} M</span>
              <span>ZOOM <b id="map-zoom">1.0×</b></span>
              <span>CLOCK <b id="map-time">00:00</b></span>
            </div>
          </header>
          <div class="map-canvas-wrap">
            <canvas id="map-canvas" width="${CANVAS_W}" height="${CANVAS_H}" aria-label="Overhead map of the valley"></canvas>
            <div class="map-readout">
              <span>POS <b id="map-player-pos">000 000</b></span>
              <span>CURSOR <b id="map-cursor-grid">—</b></span>
              <span>WP <b id="map-wp-grid">—</b></span>
              <span>HOSTILES <b id="map-contact-count">0</b></span>
            </div>
          </div>
          <div id="map-journal" class="map-journal">SIGNAL LOG // NO REPORTS</div>
          <footer class="map-foot">
            <div class="map-legend">
              <span><i class="lg lg-you"></i>YOU</span>
              <span><i class="lg lg-friend"></i>BRAVO</span>
              <span><i class="lg lg-hostile"></i>HOSTILE</span>
              <span><i class="lg lg-obj"></i>OBJECTIVE</span>
              <span><i class="lg lg-vehicle"></i>VEHICLE</span>
              <span><i class="lg lg-wp"></i>WAYPOINT</span>
              <span><i class="lg lg-convoy"></i>CONVOY</span>
              <span><i class="lg lg-node"></i>SUPPLY</span>
            </div>
            <div class="map-hint">MOVE MOUSE CURSOR · <kbd>LMB</kbd> WAYPOINT · WHEEL / <kbd>-</kbd><kbd>+</kbd> ZOOM · <kbd>TAB</kbd> CLOSE</div>
          </footer>
        </div>
      </div>
    `;
    const node = wrapper.firstElementChild as HTMLElement;
    this.element = node;
    root.appendChild(node);

    this.canvas = node.querySelector('#map-canvas') as HTMLCanvasElement;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('The tactical map needs a 2D canvas context.');
    this.ctx = ctx;
    this.timeLabel = node.querySelector('#map-time') as HTMLElement;
    this.playerLabel = node.querySelector('#map-player-pos') as HTMLElement;
    this.contactLabel = node.querySelector('#map-contact-count') as HTMLElement;
    this.zoomLabel = node.querySelector('#map-zoom') as HTMLElement;
    this.cursorLabel = node.querySelector('#map-cursor-grid') as HTMLElement;
    this.wpLabel = node.querySelector('#map-wp-grid') as HTMLElement;
    this.journalLabel = node.querySelector('#map-journal') as HTMLElement;

    this.base = document.createElement('canvas');
    this.base.width = CANVAS_W;
    this.base.height = CANVAS_H;
    this.renderBase();
  }

  get isOpen(): boolean {
    return this.open;
  }

  show(): void {
    this.open = true;
    this.element.classList.remove('hidden');
  }

  hide(): void {
    this.open = false;
    this.element.classList.add('hidden');
  }

  toggle(): void {
    if (this.open) this.hide();
    else this.show();
  }

  // -------------------------------------------------------------------------
  // Coordinate mapping (base map pixels)
  // -------------------------------------------------------------------------

  private mapX(x: number): number {
    return ((x - MAP_BOUNDS.minX) / (MAP_BOUNDS.maxX - MAP_BOUNDS.minX)) * CANVAS_W;
  }

  private mapY(z: number): number {
    return ((z - MAP_BOUNDS.minZ) / (MAP_BOUNDS.maxZ - MAP_BOUNDS.minZ)) * CANVAS_H;
  }

  private metersPerPixelX(): number {
    return (MAP_BOUNDS.maxX - MAP_BOUNDS.minX) / CANVAS_W;
  }

  // -------------------------------------------------------------------------
  // Static base layer
  // -------------------------------------------------------------------------

  private renderBase(): void {
    const ctx = this.base.getContext('2d');
    if (!ctx) return;

    const step = 4;
    ctx.fillStyle = '#20261f';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    const cellW = Math.ceil((step / (MAP_BOUNDS.maxX - MAP_BOUNDS.minX)) * CANVAS_W) + 1;
    const cellH = Math.ceil((step / (MAP_BOUNDS.maxZ - MAP_BOUNDS.minZ)) * CANVAS_H) + 1;
    for (let wz = MAP_BOUNDS.minZ; wz < MAP_BOUNDS.maxZ; wz += step) {
      for (let wx = MAP_BOUNDS.minX; wx < MAP_BOUNDS.maxX; wx += step) {
        const x0 = this.mapX(wx);
        const y0 = this.mapY(wz);
        const cx = wx + step * 0.5;
        const cz = wz + step * 0.5;
        const h = this.heightAt(cx, cz);
        // Simple relief shading from the slope toward a north-west light.
        const hx = this.heightAt(cx - step, cz) - this.heightAt(cx + step, cz);
        const hz = this.heightAt(cx, cz - step) - this.heightAt(cx, cz + step);
        const shade = 0.5 + (hx * 0.16 + hz * 0.1);
        const elev = clamp01((h + 8) / 26);
        const col = elev < 0.5 ? mix(COLORS.low, COLORS.mid, elev * 2) : mix(COLORS.mid, COLORS.high, (elev - 0.5) * 2);
        const shadeK = 0.62 + clamp01(shade) * 0.5;
        ctx.globalAlpha = 1;
        ctx.fillStyle = col;
        ctx.fillRect(x0, y0, cellW, cellH);
        if (shadeK < 1) {
          ctx.fillStyle = `rgba(0,0,0,${(1 - shadeK).toFixed(3)})`;
          ctx.fillRect(x0, y0, cellW, cellH);
        } else if (shadeK > 1) {
          ctx.fillStyle = `rgba(255,244,220,${((shadeK - 1) * 0.6).toFixed(3)})`;
          ctx.fillRect(x0, y0, cellW, cellH);
        }
      }
    }

    // Valley road (drawn from the same curve as Environment.buildRoad).
    ctx.strokeStyle = 'rgba(214, 196, 160, 0.42)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const z = 64 + (2 - 64) * t;
      const x = Math.sin(t * Math.PI * 1.15) * 0.85;
      const px = this.mapX(x);
      const py = this.mapY(z);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Station pad and command post footprint.
    const padX = this.mapX(0 - 21);
    const padY = this.mapY(-31);
    const padW = this.mapX(21) - padX;
    const padH = this.mapY(2) - padY;
    ctx.fillStyle = 'rgba(205, 198, 178, 0.2)';
    ctx.fillRect(padX, padY, padW, padH);
    ctx.strokeStyle = 'rgba(236, 229, 212, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(padX, padY, padW, padH);

    const postX = this.mapX(-7.6);
    const postY = this.mapY(-31);
    const postW = this.mapX(7.6) - postX;
    const postH = this.mapY(-23.5) - postY;
    ctx.fillStyle = 'rgba(12, 16, 17, 0.6)';
    ctx.fillRect(postX, postY, postW, postH);
    ctx.strokeStyle = 'rgba(242, 165, 65, 0.65)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(postX, postY, postW, postH);

    // Helipad circle west of the pad.
    const hx = this.mapX(-26);
    const hy = this.mapY(-6);
    ctx.strokeStyle = 'rgba(214, 196, 160, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(hx, hy, 8.5 / this.metersPerPixelX(), 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(214, 196, 160, 0.55)';
    ctx.font = '600 10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('H', hx, hy);

    // Grid lines every 20 m.
    ctx.lineWidth = 1;
    for (let x = -40; x <= 40; x += GRID_STEP) {
      const px = Math.round(this.mapX(x)) + 0.5;
      ctx.strokeStyle = x === 0 ? COLORS.gridStrong : COLORS.grid;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, CANVAS_H);
      ctx.stroke();
    }
    for (let z = -40; z <= 80; z += GRID_STEP) {
      const py = Math.round(this.mapY(z)) + 0.5;
      ctx.strokeStyle = z === 0 ? COLORS.gridStrong : COLORS.grid;
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(CANVAS_W, py);
      ctx.stroke();
    }

    // Grid references: columns A.. along the top, rows 1.. down the left edge.
    ctx.font = '600 13px "IBM Plex Mono", monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillStyle = COLORS.label;
    for (let i = 0; i < COLUMN_LETTERS.length && i < 7; i++) {
      const left = MAP_BOUNDS.minX + i * GRID_STEP;
      const px = this.mapX(left + GRID_STEP * 0.5);
      if (px > CANVAS_W - 14) break;
      ctx.fillText(COLUMN_LETTERS[i], px, 18);
    }
    for (let i = 0; i < 8; i++) {
      const top = MAP_BOUNDS.minZ + i * GRID_STEP;
      const py = this.mapY(top + GRID_STEP * 0.5);
      if (py > CANVAS_H - 14) break;
      ctx.fillText(String(i + 1), 14, py);
    }

    // Corner frame.
    ctx.strokeStyle = 'rgba(236, 229, 212, 0.4)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, CANVAS_W - 2, CANVAS_H - 2);

    // Station and command post captions belong on the static layer.
    ctx.font = '600 14px "Barlow Condensed", sans-serif';
    ctx.fillStyle = 'rgba(242, 165, 65, 0.85)';
    ctx.textAlign = 'left';
    ctx.fillText('CMD POST', this.mapX(8.4), this.mapY(-28));
    ctx.fillStyle = 'rgba(236, 229, 212, 0.55)';
    ctx.fillText('HELIPAD', this.mapX(-21), this.mapY(-26));
  }

  // -------------------------------------------------------------------------
  // Dynamic frame
  // -------------------------------------------------------------------------

  draw(state: MapState): void {
    if (!this.open) return;
    const ctx = this.ctx;
    const zoom = clamp(state.zoom, 1, 3);
    const k = 1 / zoom; // keeps labels, line widths and markers constant on screen

    const playerX = this.mapX(state.playerX);
    const playerY = this.mapY(state.playerZ);
    const focusX = zoom > 1.001 ? playerX : CANVAS_W / 2;
    const focusY = zoom > 1.001 ? playerY : CANVAS_H / 2;

    ctx.save();
    ctx.fillStyle = '#0f130f';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.translate(CANVAS_W / 2, CANVAS_H / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-focusX, -focusY);
    ctx.drawImage(this.base, 0, 0);

    const font = (px: number, weight: number, family: 'mono' | 'display'): string =>
      `${weight} ${(px * k).toFixed(2)}px ${family === 'mono' ? '"IBM Plex Mono", monospace' : '"Barlow Condensed", sans-serif'}`;
    ctx.textBaseline = 'middle';

    // Route lines: objective (amber) and waypoint (cyan).
    const px = playerX;
    const py = playerY;
    if (state.objective) {
      const ox = this.mapX(state.objective.x);
      const oy = this.mapY(state.objective.z);
      ctx.save();
      ctx.strokeStyle = 'rgba(242, 165, 65, 0.55)';
      ctx.lineWidth = 2 * k;
      ctx.setLineDash([9 * k, 8 * k]);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(ox, oy);
      ctx.stroke();
      ctx.restore();
    }
    if (state.waypoint) {
      const wx = this.mapX(state.waypoint.x);
      const wy = this.mapY(state.waypoint.z);
      ctx.save();
      ctx.strokeStyle = 'rgba(79, 209, 255, 0.6)';
      ctx.lineWidth = 2 * k;
      ctx.setLineDash([4 * k, 7 * k]);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(wx, wy);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(Math.PI / 4);
      ctx.strokeStyle = COLORS.cyan;
      ctx.fillStyle = 'rgba(79, 209, 255, 0.2)';
      ctx.lineWidth = 2.5 * k;
      const s = 8 * k;
      ctx.fillRect(-s, -s, s * 2, s * 2);
      ctx.strokeRect(-s, -s, s * 2, s * 2);
      ctx.restore();
      ctx.fillStyle = COLORS.cyan;
      ctx.font = font(13, 600, 'display');
      ctx.textAlign = 'center';
      ctx.fillText('WAYPOINT', wx, wy - 18 * k);
    }

    // Places (objective, exfil, insertion).
    for (const place of state.places) {
      const x = this.mapX(place.x);
      const y = this.mapY(place.z);
      const color = place.tone === 'exfil' ? COLORS.friend : place.tone === 'insert' ? COLORS.you : COLORS.amber;
      ctx.save();
      if (place.tone === 'station') {
        ctx.translate(x, y);
        ctx.rotate(Math.PI / 4);
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.5 * k;
        ctx.strokeRect(-8 * k, -8 * k, 16 * k, 16 * k);
        ctx.restore();
        ctx.fillStyle = color;
        ctx.font = font(14, 600, 'display');
        ctx.textAlign = 'center';
        ctx.fillText(place.name, x, y + 24 * k);
      } else {
        ctx.strokeStyle = color;
        ctx.lineWidth = 2 * k;
        ctx.beginPath();
        ctx.arc(x, y, 7 * k, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x - 11 * k, y);
        ctx.lineTo(x + 11 * k, y);
        ctx.moveTo(x, y - 11 * k);
        ctx.lineTo(x, y + 11 * k);
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = color;
        ctx.font = font(13, 600, 'display');
        ctx.textAlign = 'center';
        ctx.fillText(place.name, x, y + 22 * k);
      }
    }

    if (state.objective) {
      const ox = this.mapX(state.objective.x);
      const oy = this.mapY(state.objective.z);
      const pulse = 1 + 0.18 * Math.sin(state.elapsed * 5);
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(Math.PI / 4);
      ctx.strokeStyle = COLORS.amber;
      ctx.lineWidth = 3 * k;
      const s = 7 * k * pulse;
      ctx.strokeRect(-s, -s, s * 2, s * 2);
      ctx.restore();
      ctx.fillStyle = COLORS.amber;
      ctx.font = font(14, 600, 'display');
      ctx.textAlign = 'center';
      ctx.fillText('OBJECTIVE', ox, oy + 24 * k);
    }

    // Supply nodes (revealed under intel limits).
    for (const n of state.nodes) {
      const x = this.mapX(n.x);
      const y = this.mapY(n.z);
      const color = n.owner === 'halcyon' ? COLORS.friend : n.owner === 'cinder' ? COLORS.hostile : '#c9c2a8';
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2 * k;
      ctx.strokeRect(x - 6 * k, y - 6 * k, 12 * k, 12 * k);
      ctx.fillStyle = 'rgba(10, 14, 14, 0.5)';
      ctx.fillRect(x - 6 * k, y - 6 * k, 12 * k, 12 * k);
      ctx.restore();
      ctx.fillStyle = color;
      ctx.font = font(11, 600, 'display');
      ctx.textAlign = 'center';
      ctx.fillText(n.name.toUpperCase(), x, y - 14 * k);
      if (n.stock) {
        ctx.fillStyle = 'rgba(236, 229, 212, 0.72)';
        ctx.font = font(9.5, 500, 'mono');
        ctx.fillText(n.stock, x, y + 17 * k);
      }
      if (n.garrison) {
        ctx.fillStyle = 'rgba(255, 138, 92, 0.85)';
        ctx.font = font(9.5, 500, 'mono');
        ctx.fillText(n.garrison, x, y + (n.stock ? 28 : 17) * k);
      }
    }

    // Convoys (revealed under intel limits).
    for (const c of state.convoys) {
      const x = this.mapX(c.x);
      const y = this.mapY(c.z);
      const color = c.owner === 'halcyon' ? COLORS.friend : c.owner === 'cinder' ? COLORS.hostile : COLORS.vehicle;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = color;
      const s = 6.5 * k;
      ctx.fillRect(-s, -s, s * 2, s * 2);
      ctx.strokeStyle = 'rgba(7, 11, 12, 0.9)';
      ctx.lineWidth = 2 * k;
      ctx.strokeRect(-s, -s, s * 2, s * 2);
      ctx.restore();
      ctx.fillStyle = color;
      ctx.font = font(11, 600, 'display');
      ctx.textAlign = 'center';
      ctx.fillText(`CONVOY · ${c.label.toUpperCase()}`, x, y - 16 * k);
      ctx.fillStyle = 'rgba(236, 229, 212, 0.75)';
      ctx.font = font(9.5, 500, 'mono');
      ctx.fillText(`${c.cargo}${c.live ? ' · LIVE' : ''}`, x, y + 18 * k);
    }

    // Vehicles: rotated hull outline with a class letter.
    for (const v of state.vehicles) {
      const x = this.mapX(v.x);
      const y = this.mapY(v.z);
      const w = (v.kind === 'heli' ? 5 : v.kind === 'bike' ? 3 : 6) * k;
      const len = (v.kind === 'tank' || v.kind === 'heli' ? 13 : 10) * k;
      const color = v.destroyed ? COLORS.wreck : v.enemy ? COLORS.hostile : v.occupied ? COLORS.cyan : COLORS.vehicle;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI - v.yaw);
      ctx.strokeStyle = color;
      ctx.fillStyle = v.destroyed ? 'rgba(111,111,106,0.3)' : 'rgba(10,14,14,0.55)';
      ctx.lineWidth = 1.8 * k;
      ctx.fillRect(-w, -len, w * 2, len * 2);
      ctx.strokeRect(-w, -len, w * 2, len * 2);
      if (v.kind === 'heli') {
        ctx.beginPath();
        ctx.moveTo(-len * 0.7, 0);
        ctx.lineTo(len * 0.7, 0);
        ctx.stroke();
      }
      ctx.restore();
      ctx.fillStyle = color;
      ctx.font = font(10, 600, 'mono');
      ctx.textAlign = 'center';
      ctx.fillText(VEHICLE_LETTERS[v.kind] ?? 'V', x, y + len + 8 * k);
    }

    // Last-known hostile contacts: brighter and ringed while fresh.
    for (const c of state.contacts) {
      const x = this.mapX(c.x);
      const y = this.mapY(c.z);
      const fresh = Math.max(0, 1 - c.age / 14);
      const alpha = 0.35 + 0.65 * fresh;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = COLORS.hostile;
      const s = 6 * k;
      ctx.fillRect(-s, -s, s * 2, s * 2);
      ctx.restore();
      if (c.age < 3.5) {
        const ring = (state.elapsed * 1.6) % 1;
        ctx.save();
        ctx.globalAlpha = (1 - ring) * 0.7;
        ctx.strokeStyle = COLORS.hostile;
        ctx.lineWidth = 2 * k;
        ctx.beginPath();
        ctx.arc(x, y, (10 + ring * 16) * k, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = COLORS.hostile;
      ctx.font = font(11, 600, 'mono');
      ctx.textAlign = 'left';
      ctx.fillText(c.alerted ? 'HOSTILE' : 'UNKNOWN', x + 11 * k, y - 10 * k);
      ctx.restore();
    }

    // Friendly squad.
    for (const m of state.squad) {
      const x = this.mapX(m.x);
      const y = this.mapY(m.z);
      ctx.save();
      ctx.globalAlpha = m.alive ? 1 : 0.4;
      ctx.fillStyle = m.alive ? COLORS.friend : '#7d8378';
      ctx.beginPath();
      ctx.arc(x, y, 5.5 * k, 0, Math.PI * 2);
      ctx.fill();
      if (m.alive && m.health < 60) {
        ctx.strokeStyle = m.health < 25 ? COLORS.hostile : COLORS.amber;
        ctx.lineWidth = 2 * k;
        ctx.beginPath();
        ctx.arc(x, y, 8.5 * k, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      ctx.fillStyle = m.alive ? COLORS.friend : 'rgba(160,165,155,0.7)';
      ctx.font = font(11, 600, 'mono');
      ctx.textAlign = 'center';
      ctx.fillText(m.name.replace('BRAVO-', 'B'), x, y + 18 * k);
    }

    // Player arrow.
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-state.playerYaw);
    ctx.fillStyle = COLORS.you;
    ctx.strokeStyle = 'rgba(7, 11, 12, 0.9)';
    ctx.lineWidth = 2 * k;
    ctx.beginPath();
    ctx.moveTo(0, -13 * k);
    ctx.lineTo(8 * k, 9 * k);
    ctx.lineTo(0, 4 * k);
    ctx.lineTo(-8 * k, 9 * k);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Map cursor (mouse controlled while the map is open).
    const cx = this.mapX(clamp(state.cursor.x, MAP_BOUNDS.minX, MAP_BOUNDS.maxX));
    const cy = this.mapY(clamp(state.cursor.z, MAP_BOUNDS.minZ, MAP_BOUNDS.maxZ));
    ctx.save();
    ctx.strokeStyle = 'rgba(245, 239, 224, 0.9)';
    ctx.lineWidth = 1.6 * k;
    ctx.beginPath();
    ctx.arc(cx, cy, 9 * k, 0, Math.PI * 2);
    ctx.moveTo(cx - 15 * k, cy);
    ctx.lineTo(cx - 4 * k, cy);
    ctx.moveTo(cx + 4 * k, cy);
    ctx.lineTo(cx + 15 * k, cy);
    ctx.moveTo(cx, cy - 15 * k);
    ctx.lineTo(cx, cy - 4 * k);
    ctx.moveTo(cx, cy + 4 * k);
    ctx.lineTo(cx, cy + 15 * k);
    ctx.stroke();
    ctx.restore();

    ctx.restore(); // end zoom transform

    // Screen-space overlays: north arrow, scale bar and zoom badge.
    ctx.save();
    ctx.fillStyle = COLORS.label;
    ctx.font = '600 13px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('N', CANVAS_W - 26, 34);
    ctx.beginPath();
    ctx.moveTo(CANVAS_W - 26, 42);
    ctx.lineTo(CANVAS_W - 31, 58);
    ctx.lineTo(CANVAS_W - 21, 58);
    ctx.closePath();
    ctx.fill();

    const scalePx = (40 / this.metersPerPixelX()) * zoom;
    ctx.strokeStyle = COLORS.label;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(24, CANVAS_H - 22);
    ctx.lineTo(24 + scalePx, CANVAS_H - 22);
    ctx.moveTo(24, CANVAS_H - 27);
    ctx.lineTo(24, CANVAS_H - 17);
    ctx.moveTo(24 + scalePx, CANVAS_H - 27);
    ctx.lineTo(24 + scalePx, CANVAS_H - 17);
    ctx.stroke();
    ctx.font = '500 11px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('40 M', 24 + scalePx + 8, CANVAS_H - 22);
    ctx.restore();

    // DOM readouts.
    const total = Math.max(0, Math.floor(state.elapsed));
    const clock = `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    if (this.timeLabel.textContent !== clock) this.timeLabel.textContent = clock;
    const grid = `${String(Math.round(state.playerX)).padStart(3, ' ')} ${String(Math.round(-state.playerZ)).padStart(3, ' ')}`;
    if (this.playerLabel.textContent !== grid) this.playerLabel.textContent = grid;
    const count = String(state.contacts.length);
    if (this.contactLabel.textContent !== count) this.contactLabel.textContent = count;
    const zoomText = `${zoom.toFixed(1)}×`;
    if (this.zoomLabel.textContent !== zoomText) this.zoomLabel.textContent = zoomText;
    const cursorText = gridRef(state.cursor.x, state.cursor.z);
    if (this.cursorLabel.textContent !== cursorText) this.cursorLabel.textContent = cursorText;
    const wpText = state.waypoint ? gridRef(state.waypoint.x, state.waypoint.z) : '—';
    if (this.wpLabel.textContent !== wpText) this.wpLabel.textContent = wpText;
    const latest = state.journal.length > 0 ? state.journal[state.journal.length - 1] : 'NO REPORTS';
    const journalText = `SIGNAL LOG // ${latest}`;
    if (this.journalLabel.textContent !== journalText) this.journalLabel.textContent = journalText;
  }
}
