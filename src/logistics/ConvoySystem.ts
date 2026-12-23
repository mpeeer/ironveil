import type { FactionId, ResourceKind, ResourceStock, Vector3Like } from '../types';
import type { WorldModel } from '../campaign/WorldGen';
import type { VehicleSystem } from '../vehicles/Vehicles';
import { RESOURCE_KINDS, SupplyGraph, type ConvoyEvent, type ConvoyToken, type SupplySaveState } from './SupplyGraph';

/**
 * Connects the abstract supply graph to live vehicles (milestone M1).
 *
 * A convoy token within the live radius is materialized as hostile escort
 * vehicles that drive the same route. While an escort fights, the token holds.
 * When every escort vehicle is destroyed, the convoy is cancelled: the
 * delivery never reaches its destination and the caller gets a 'destroyed'
 * event to write to the journal.
 */

export interface ConvoyView {
  id: string;
  label: string;
  owner: FactionId;
  destinationName: string;
  routeId: string;
  x: number;
  z: number;
  yaw: number;
  cargo: string;
  live: boolean;
  state: 'moving' | 'halted';
}

function cargoSummary(manifest: ResourceStock): string {
  const parts: string[] = [];
  for (const res of RESOURCE_KINDS) {
    if (manifest[res] > 0) parts.push(`${res.toUpperCase()} ${Math.round(manifest[res])}`);
  }
  return parts.join(' · ');
}

export class ConvoySystem {
  readonly graph: SupplyGraph;
  private readonly liveRadius: number;
  private readonly trailSpacing: number;
  private readonly bindings = new Map<string, string[]>();

  constructor(world: WorldModel, private readonly vehicles: VehicleSystem) {
    this.graph = new SupplyGraph(
      world.nodes,
      world.convoys,
      world.resources,
      world.campaign.campaignDaySeconds / 24,
    );
    this.liveRadius = world.convoys.defaults.liveRadiusM;
    this.trailSpacing = world.convoys.defaults.trailSpacingM;
  }

  reset(saved?: SupplySaveState | null): void {
    this.bindings.clear();
    this.graph.reset(saved ?? null);
  }

  restore(state: SupplySaveState | null): void {
    this.bindings.clear();
    if (state) this.graph.restore(state);
    else this.graph.reset();
  }

  serialize(campaignHours: number): SupplySaveState {
    return this.graph.serialize(campaignHours);
  }

  isLive(convoyId: string): boolean {
    return this.bindings.has(convoyId);
  }

  getLiveVehicleIds(convoyId: string): string[] {
    return [...(this.bindings.get(convoyId) ?? [])];
  }

  getViews(): ConvoyView[] {
    return this.graph.getConvoys().map((token) => ({
      id: token.id,
      label: token.label,
      owner: token.owner,
      destinationName: token.destinationName,
      routeId: token.routeId,
      x: token.x,
      z: token.z,
      yaw: token.yaw,
      cargo: cargoSummary(token.manifest),
      live: this.bindings.has(token.id),
      state: token.state,
    }));
  }

  /**
   * Advances the supply graph, materializes convoys near the player, holds a
   * convoy while its escort fights, and cancels a convoy whose escort is lost.
   */
  update(campaignHours: number, playerPos: Vector3Like): ConvoyEvent[] {
    const events = this.graph.update(campaignHours);

    // Arrived convoys despawn their live vehicles; destroyed ones leave wrecks.
    for (const event of events) {
      if (event.type === 'arrived') {
        this.releaseBinding(event.convoyId, true);
      } else if (event.type === 'destroyed') {
        this.releaseBinding(event.convoyId, false);
      }
    }

    const enemyStates = this.vehicles.getEnemyStates();
    const enemyById = new Map(enemyStates.map((state) => [state.id, state]));

    for (const [convoyId, ids] of [...this.bindings]) {
      const token = this.graph.getConvoy(convoyId);
      if (!token) {
        // The convoy left the active list without an event (external cancel).
        this.releaseBinding(convoyId, true);
        continue;
      }
      const states = ids.map((id) => enemyById.get(id)).filter((state) => state !== undefined);
      const alive = states.filter((state) => !state.destroyed);
      if (states.length > 0 && alive.length === 0) {
        const destroyed = this.graph.destroyConvoy(convoyId, campaignHours);
        if (destroyed) events.push(destroyed);
        // Keep the burning wrecks in the world; drop the binding.
        this.bindings.delete(convoyId);
        continue;
      }
      const engaged = alive.some((state) => state.aiState === 'alerted');
      this.graph.setHalted(convoyId, engaged);
    }

    // Materialize hostile tokens inside the live radius that do not have live vehicles yet.
    // Friendly (Halcyon) convoys stay abstract so they always deliver to the FOB.
    for (const token of this.graph.getConvoys()) {
      if (token.owner === 'halcyon') continue;
      if (this.bindings.has(token.id)) continue;
      const dist = Math.hypot(token.x - playerPos.x, token.z - playerPos.z);
      if (dist <= this.liveRadius) this.materialize(token);
    }

    return events;
  }

  private materialize(token: ConvoyToken): void {
    const route = this.graph.getRoute(token.routeId);
    if (!route || route.length === 0) return;
    const kinds: string[] = token.escortVehicles.length > 0 ? token.escortVehicles.slice(0, 3) : ['truck'];
    const ids: string[] = [];
    let index = 0;
    for (const kind of kinds) {
      if (kind !== 'ltv' && kind !== 'truck' && kind !== 'apc') continue;
      const id = `${token.id}-v${index}`;
      const pos =
        index === 0
          ? { x: token.x, z: token.z, yaw: token.yaw }
          : this.graph.getTrailPoint(token.routeId, token.progress, index * this.trailSpacing);
      const troops = kind === 'truck' ? 2 : 0;
      const spawned = this.vehicles.spawnEnemyVehicle(id, kind, pos.x, pos.z, pos.yaw, route, this.graph.speed, troops);
      if (spawned) {
        ids.push(id);
        index++;
      }
    }
    if (ids.length > 0) this.bindings.set(token.id, ids);
  }

  private releaseBinding(convoyId: string, removeVehicles: boolean): void {
    const ids = this.bindings.get(convoyId);
    if (!ids) return;
    if (removeVehicles) {
      for (const id of ids) this.vehicles.removeVehicle(id);
    }
    this.bindings.delete(convoyId);
  }
}

export type { ConvoyEvent, ConvoyToken, SupplySaveState };
export type { ResourceKind };
