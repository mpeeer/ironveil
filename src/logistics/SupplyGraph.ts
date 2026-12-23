import type { FactionId, ResourceKind, ResourceStock } from '../types';
import type {
  ConvoyContent,
  ConvoyRouteDef,
  ConvoyTemplateDef,
  ResourceDef,
  SupplyNodeDef,
} from '../campaign/WorldGen';

/**
 * Pure supply graph for the campaign layer (milestone M1).
 *
 * It owns node stocks, route state and abstract convoy tokens. No Three.js,
 * Rapier or DOM imports, so it runs in Node checks and in the browser.
 *
 * Rules (docs/01, docs/02):
 * - stock is clamped to node capacity;
 * - a convoy deducts its manifest from the origin at dispatch;
 * - the manifest reaches the destination only when the convoy arrives;
 * - destroying a convoy cancels the delivery and raises route threat.
 */

export const RESOURCE_KINDS: readonly ResourceKind[] = [
  'fuel',
  'ammo',
  'meds',
  'parts',
  'replacements',
];

export interface ConvoyEvent {
  type: 'dispatched' | 'arrived' | 'destroyed';
  convoyId: string;
  templateId: string;
  label: string;
  owner: FactionId;
  origin: string;
  originName: string;
  destination: string;
  destinationName: string;
  manifest: ResourceStock;
  denied?: ResourceStock;
  x: number;
  z: number;
  campaignHours: number;
}

export interface ConvoyToken {
  id: string;
  templateId: string;
  label: string;
  owner: FactionId;
  origin: string;
  originName: string;
  destination: string;
  destinationName: string;
  routeId: string;
  manifest: ResourceStock;
  escortVehicles: string[];
  escortSoldiers: number;
  progress: number;
  x: number;
  z: number;
  yaw: number;
  state: 'moving' | 'halted';
  dispatchedAtHours: number;
}

export interface SupplyNodeState {
  id: string;
  kind: string;
  name: string;
  sector: string;
  owner: FactionId;
  pos: [number, number];
  capacity: ResourceStock;
  stock: ResourceStock;
  productionPerHour: ResourceStock;
  consumptionPerHour: ResourceStock;
  operational: boolean;
}

export interface SupplySaveState {
  nodes: Record<string, { owner: FactionId; operational: boolean; stock: ResourceStock }>;
  convoys: ConvoyToken[];
  routes: Record<string, { blocked: boolean; threat: Record<string, number> }>;
  nextConvoyNumber: number;
  templateTimers: Record<string, number>;
  campaignHours: number;
}

interface RouteGeom {
  def: ConvoyRouteDef;
  points: Array<{ x: number; z: number }>;
  cumulative: number[];
  total: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function emptyStock(): ResourceStock {
  return { fuel: 0, ammo: 0, meds: 0, parts: 0, replacements: 0 };
}

function copyStock(stock: ResourceStock): ResourceStock {
  return { ...stock };
}

function buildGeom(def: ConvoyRouteDef): RouteGeom {
  const points = def.points.map(([x, z]) => ({ x, z }));
  const cumulative: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    const dx = points[i].x - points[i - 1].x;
    const dz = points[i].z - points[i - 1].z;
    cumulative.push(cumulative[i - 1] + Math.hypot(dx, dz));
  }
  return { def, points, cumulative, total: cumulative[cumulative.length - 1] ?? 0 };
}

function pointAt(geom: RouteGeom, progress: number): { x: number; z: number; yaw: number } {
  if (geom.points.length === 0) return { x: 0, z: 0, yaw: 0 };
  if (geom.points.length === 1 || geom.total <= 0) {
    return { x: geom.points[0].x, z: geom.points[0].z, yaw: 0 };
  }
  const dist = clamp(progress, 0, 1) * geom.total;
  let i = 1;
  while (i < geom.points.length - 1 && geom.cumulative[i] < dist) i++;
  const a = geom.points[i - 1];
  const b = geom.points[i];
  const segLen = geom.cumulative[i] - geom.cumulative[i - 1];
  const t = segLen > 0 ? clamp((dist - geom.cumulative[i - 1]) / segLen, 0, 1) : 0;
  return {
    x: a.x + (b.x - a.x) * t,
    z: a.z + (b.z - a.z) * t,
    yaw: Math.atan2(b.x - a.x, b.z - a.z),
  };
}

export class SupplyGraph {
  private readonly nodes = new Map<string, SupplyNodeState>();
  private readonly geoms = new Map<string, RouteGeom>();
  private readonly routes: Record<string, { blocked: boolean; threat: Record<string, number> }> = {};
  private readonly templates = new Map<string, ConvoyTemplateDef>();
  private readonly lossRates: Record<string, number> = {};
  private readonly content: ConvoyContent;
  private readonly secondsPerHour: number;
  private readonly maxActive: number;
  private readonly speedMps: number;

  private convoys: ConvoyToken[] = [];
  private templateTimers: Record<string, number> = {};
  private nextConvoyNumber = 1;
  private lastCampaignHours = 0;

  constructor(nodes: SupplyNodeDef[], content: ConvoyContent, resources: ResourceDef[], secondsPerHour: number) {
    this.content = content;
    this.secondsPerHour = Math.max(1, secondsPerHour);
    this.maxActive = Math.max(1, content.defaults.maxActiveConvoys);
    this.speedMps = Math.max(0.1, content.defaults.speedMps);
    for (const res of resources) this.lossRates[res.id] = clamp(res.lossRate, 0, 1);
    for (const def of content.routes) {
      this.geoms.set(def.id, buildGeom(def));
      const threat: Record<string, number> = {};
      for (const [faction, value] of Object.entries(def.threat)) threat[faction] = clamp(value, 0, 1);
      this.routes[def.id] = { blocked: def.blocked, threat };
    }
    for (const tpl of content.templates) this.templates.set(tpl.id, tpl);
    this.worldNodesSource = nodes;
    this.reset();
  }

  get speed(): number {
    return this.speedMps;
  }

  /** Fresh baseline nodes, routes and timers. */
  reset(saved?: SupplySaveState | null): void {
    this.nodes.clear();
    for (const raw of this.worldNodesSource) {
      this.nodes.set(raw.id, {
        id: raw.id,
        kind: raw.kind,
        name: raw.name,
        sector: raw.sector,
        owner: raw.owner,
        pos: [raw.pos[0], raw.pos[1]],
        capacity: copyStock(raw.capacity),
        stock: copyStock(raw.stock),
        productionPerHour: copyStock(raw.productionPerHour),
        consumptionPerHour: copyStock(raw.consumptionPerHour),
        operational: raw.operational,
      });
    }
    for (const def of this.content.routes) {
      const threat: Record<string, number> = {};
      for (const [faction, value] of Object.entries(def.threat)) threat[faction] = clamp(value, 0, 1);
      this.routes[def.id] = { blocked: def.blocked, threat };
    }
    this.convoys = [];
    this.nextConvoyNumber = 1;
    this.templateTimers = {};
    for (const tpl of this.content.templates) this.templateTimers[tpl.id] = tpl.initialDelayHours;
    // NaN means the first update() only syncs the clock (no catch-up tick).
    this.lastCampaignHours = Number.NaN;

    if (saved) {
      for (const [id, node] of Object.entries(saved.nodes)) {
        const target = this.nodes.get(id);
        if (!target) continue;
        target.owner = node.owner;
        target.operational = node.operational;
        target.stock = copyStock(node.stock);
        for (const res of RESOURCE_KINDS) target.stock[res] = clamp(target.stock[res], 0, target.capacity[res]);
      }
      for (const [id, route] of Object.entries(saved.routes)) {
        if (this.routes[id]) {
          this.routes[id].blocked = route.blocked;
          this.routes[id].threat = { ...route.threat };
        }
      }
      this.convoys = saved.convoys.map((token) => ({
        ...token,
        manifest: copyStock(token.manifest),
        escortVehicles: [...token.escortVehicles],
      }));
      this.nextConvoyNumber = Math.max(1, Math.floor(saved.nextConvoyNumber));
      this.templateTimers = { ...this.templateTimers, ...saved.templateTimers };
      this.lastCampaignHours = saved.campaignHours;
    }
  }

  // Kept separately so reset() never loses the baseline definitions.
  private worldNodesSource: SupplyNodeDef[] = [];

  /** Advances production, dispatch timers and convoy movement to campaignHours. */
  update(campaignHours: number): ConvoyEvent[] {
    const events: ConvoyEvent[] = [];
    if (!Number.isFinite(this.lastCampaignHours)) {
      this.lastCampaignHours = campaignHours;
      return events;
    }
    const dtHours = campaignHours - this.lastCampaignHours;
    if (!(dtHours > 0)) {
      this.lastCampaignHours = Math.max(this.lastCampaignHours, campaignHours);
      return events;
    }
    this.lastCampaignHours = campaignHours;

    // Production and consumption for operational nodes.
    for (const node of this.nodes.values()) {
      if (!node.operational) continue;
      for (const res of RESOURCE_KINDS) {
        const rate = node.productionPerHour[res] - node.consumptionPerHour[res];
        if (rate === 0) continue;
        node.stock[res] = clamp(node.stock[res] + rate * dtHours, 0, node.capacity[res]);
      }
    }

    // Dispatch timers. A blocked node or route leaves the timer waiting.
    for (const tpl of this.content.templates) {
      if (!tpl.enabled) continue;
      let timer = (this.templateTimers[tpl.id] ?? tpl.initialDelayHours) - dtHours;
      let guard = 0;
      while (timer <= 0 && guard++ < 4) {
        if (this.convoys.length < this.maxActive) this.dispatchInternal(tpl, campaignHours, events);
        timer += Math.max(0.01, tpl.intervalHours);
      }
      this.templateTimers[tpl.id] = Math.min(timer, Math.max(0.01, tpl.intervalHours));
    }

    // Move moving convoys along their route.
    const realSeconds = dtHours * this.secondsPerHour;
    for (const token of [...this.convoys]) {
      if (token.state !== 'moving') continue;
      const geom = this.geoms.get(token.routeId);
      if (!geom) continue;
      token.progress = Math.min(1, token.progress + (this.speedMps * realSeconds) / Math.max(geom.total, 0.001));
      const pos = pointAt(geom, token.progress);
      token.x = pos.x;
      token.z = pos.z;
      token.yaw = pos.yaw;
      if (token.progress >= 1) this.arrive(token, campaignHours, events);
    }

    return events;
  }

  /**
   * Public dispatch for scripts, contracts and tests. Returns the dispatch
   * event or null. With `force`, the destination capacity check is skipped
   * (delivery still clamps to capacity on arrival); contract targets use it so
   * a convoy can leave even when the destination is full.
   */
  dispatch(templateId: string, campaignHours: number, force = false): ConvoyEvent | null {
    const tpl = this.templates.get(templateId);
    if (!tpl) return null;
    const events: ConvoyEvent[] = [];
    this.dispatchInternal(tpl, campaignHours, events, force);
    return events[0] ?? null;
  }

  private dispatchInternal(tpl: ConvoyTemplateDef, campaignHours: number, events: ConvoyEvent[], force = false): void {
    if (this.convoys.length >= this.maxActive) return;
    const origin = this.nodes.get(tpl.origin);
    const destination = this.nodes.get(tpl.destination);
    if (!origin || !destination) return;

    // Slice step 5: after an ambush raises route threat, a hardened template
    // switches to its alternate route with smaller cargo and a heavier escort.
    const baseRoute = this.routes[tpl.routeId];
    const routeThreat = baseRoute ? (baseRoute.threat[tpl.owner] ?? 0) : 0;
    let routeId = tpl.routeId;
    let geom = this.geoms.get(routeId);
    let route = baseRoute;
    let label = tpl.label;
    let baseManifest: Partial<ResourceStock> = tpl.manifest;
    let escortVehicles = [...tpl.escort.vehicles];
    let escortSoldiers = tpl.escort.soldiers;
    const hard = tpl.hardened;
    if (hard && tpl.alternateRouteId && routeThreat + 1e-9 >= hard.routeThreatThreshold) {
      const altRoute = this.routes[tpl.alternateRouteId];
      const altGeom = this.geoms.get(tpl.alternateRouteId);
      if (altRoute && altGeom && !altRoute.blocked) {
        routeId = tpl.alternateRouteId;
        route = altRoute;
        geom = altGeom;
        const scaled: Partial<ResourceStock> = {};
        for (const res of RESOURCE_KINDS) {
          const amount = tpl.manifest[res] ?? 0;
          if (amount > 0) scaled[res] = Math.max(1, Math.round(amount * clamp(hard.cargoMult, 0.05, 1)));
        }
        baseManifest = scaled;
        if (hard.escortVehicles && hard.escortVehicles.length > 0) escortVehicles = [...hard.escortVehicles];
        escortSoldiers += Math.max(0, hard.escortSoldiersAdd ?? 0);
        if (hard.labelSuffix) label = `${tpl.label}${hard.labelSuffix}`;
      }
    }
    if (!geom || !route) return;
    if (!origin.operational || !destination.operational || route.blocked) return;
    if (origin.owner !== tpl.owner) return;

    const manifest = emptyStock();
    for (const res of RESOURCE_KINDS) {
      const amount = baseManifest[res] ?? 0;
      if (amount <= 0) continue;
      if (origin.stock[res] < amount) return;
      if (!force && destination.stock[res] >= destination.capacity[res]) return;
      manifest[res] = amount;
    }

    for (const res of RESOURCE_KINDS) {
      if (manifest[res] > 0) origin.stock[res] = clamp(origin.stock[res] - manifest[res], 0, origin.capacity[res]);
    }

    const start = pointAt(geom, 0);
    const token: ConvoyToken = {
      id: `conv_${this.nextConvoyNumber}`,
      templateId: tpl.id,
      label,
      owner: tpl.owner,
      origin: origin.id,
      originName: origin.name,
      destination: destination.id,
      destinationName: destination.name,
      routeId,
      manifest,
      escortVehicles,
      escortSoldiers,
      progress: 0,
      x: start.x,
      z: start.z,
      yaw: start.yaw,
      state: 'moving',
      dispatchedAtHours: campaignHours,
    };
    this.nextConvoyNumber++;
    this.convoys.push(token);
    events.push({
      type: 'dispatched',
      convoyId: token.id,
      templateId: tpl.id,
      label,
      owner: tpl.owner,
      origin: token.origin,
      originName: token.originName,
      destination: token.destination,
      destinationName: token.destinationName,
      manifest: copyStock(manifest),
      x: token.x,
      z: token.z,
      campaignHours,
    });
  }

  private arrive(token: ConvoyToken, campaignHours: number, events: ConvoyEvent[]): void {
    const destination = this.nodes.get(token.destination);
    const delivered = emptyStock();
    if (destination && destination.operational) {
      for (const res of RESOURCE_KINDS) {
        const amount = token.manifest[res];
        if (amount <= 0) continue;
        const room = Math.max(0, destination.capacity[res] - destination.stock[res]);
        const moved = Math.min(amount, room);
        destination.stock[res] = clamp(destination.stock[res] + moved, 0, destination.capacity[res]);
        delivered[res] = moved;
      }
    }
    this.convoys = this.convoys.filter((item) => item.id !== token.id);
    events.push({
      type: 'arrived',
      convoyId: token.id,
      templateId: token.templateId,
      label: token.label,
      owner: token.owner,
      origin: token.origin,
      originName: token.originName,
      destination: token.destination,
      destinationName: token.destinationName,
      manifest: delivered,
      x: token.x,
      z: token.z,
      campaignHours,
    });
  }

  /** Cancels a convoy: the delivery is denied and the route becomes riskier. */
  destroyConvoy(convoyId: string, campaignHours: number): ConvoyEvent | null {
    const token = this.convoys.find((item) => item.id === convoyId);
    if (!token) return null;
    this.convoys = this.convoys.filter((item) => item.id !== convoyId);

    const denied = emptyStock();
    for (const res of RESOURCE_KINDS) {
      const amount = token.manifest[res];
      if (amount <= 0) continue;
      denied[res] = amount * (1 - (this.lossRates[res] ?? 0));
    }
    const route = this.routes[token.routeId];
    if (route) route.threat[token.owner] = clamp((route.threat[token.owner] ?? 0) + 0.25, 0, 1);

    return {
      type: 'destroyed',
      convoyId: token.id,
      templateId: token.templateId,
      label: token.label,
      owner: token.owner,
      origin: token.origin,
      originName: token.originName,
      destination: token.destination,
      destinationName: token.destinationName,
      manifest: copyStock(token.manifest),
      denied,
      x: token.x,
      z: token.z,
      campaignHours,
    };
  }

  /** Adds a node at runtime (the player FOB after survey) and returns it. */
  addNode(def: SupplyNodeDef, state?: { stock?: ResourceStock; operational?: boolean }): SupplyNodeState {
    const node: SupplyNodeState = {
      id: def.id,
      kind: def.kind,
      name: def.name,
      sector: def.sector,
      owner: def.owner,
      pos: [def.pos[0], def.pos[1]],
      capacity: copyStock(def.capacity),
      stock: copyStock(state?.stock ?? def.stock),
      productionPerHour: copyStock(def.productionPerHour),
      consumptionPerHour: copyStock(def.consumptionPerHour),
      operational: state?.operational ?? def.operational,
    };
    for (const res of RESOURCE_KINDS) node.stock[res] = clamp(node.stock[res], 0, node.capacity[res]);
    this.nodes.set(node.id, node);
    return node;
  }

  removeNode(id: string): void {
    this.nodes.delete(id);
  }

  /** Stops or resumes a convoy (for example while its live escort fights). */
  setHalted(convoyId: string, halted: boolean): void {
    const token = this.convoys.find((item) => item.id === convoyId);
    if (!token) return;
    token.state = halted ? 'halted' : 'moving';
  }

  getConvoys(): ConvoyToken[] {
    return this.convoys;
  }

  getTemplates(): ConvoyTemplateDef[] {
    return [...this.templates.values()];
  }

  getConvoy(convoyId: string): ConvoyToken | null {
    return this.convoys.find((item) => item.id === convoyId) ?? null;
  }

  getNodes(): SupplyNodeState[] {
    return [...this.nodes.values()];
  }

  getNode(id: string): SupplyNodeState | null {
    return this.nodes.get(id) ?? null;
  }

  getRoute(routeId: string): Array<{ x: number; z: number }> | null {
    const geom = this.geoms.get(routeId);
    return geom ? geom.points.map((p) => ({ ...p })) : null;
  }

  routeLength(routeId: string): number {
    return this.geoms.get(routeId)?.total ?? 0;
  }

  /** Position on a route for a progress value or trailing distance behind a convoy. */
  getTrailPoint(routeId: string, tokenProgress: number, metresBehind: number): { x: number; z: number; yaw: number } {
    const geom = this.geoms.get(routeId);
    if (!geom) return { x: 0, z: 0, yaw: 0 };
    const back = geom.total > 0 ? metresBehind / geom.total : 0;
    return pointAt(geom, clamp(tokenProgress - back, 0, 1));
  }

  serialize(campaignHours: number): SupplySaveState {
    const nodes: SupplySaveState['nodes'] = {};
    for (const node of this.nodes.values()) {
      nodes[node.id] = { owner: node.owner, operational: node.operational, stock: copyStock(node.stock) };
    }
    const routes: SupplySaveState['routes'] = {};
    for (const [id, route] of Object.entries(this.routes)) {
      routes[id] = { blocked: route.blocked, threat: { ...route.threat } };
    }
    return {
      nodes,
      convoys: this.convoys.map((token) => ({
        ...token,
        manifest: copyStock(token.manifest),
        escortVehicles: [...token.escortVehicles],
      })),
      routes,
      nextConvoyNumber: this.nextConvoyNumber,
      templateTimers: { ...this.templateTimers },
      campaignHours,
    };
  }

  restore(state: SupplySaveState): void {
    this.reset(state);
  }
}
