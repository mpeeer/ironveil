import type {
  MissionDefinition,
  MissionObjectiveDefinition,
  MissionObjectiveView,
  MissionSnapshot,
  MissionStatus,
  Vector3Like,
} from '../types';
import type { Environment } from './Environment';

/**
 * Owns the objective chain and win/fail state for one operation.
 * It enables only the interactable that belongs to the active objective,
 * so the world stays in sync without main.ts reaching into every prop.
 *
 * Objectives can be reached by area ('move'), interaction ('interact'),
 * kills ('eliminate') or destroying marked props ('destroy').
 */
/** Read-only vehicle queries the mission uses for convoy objectives. */
export interface MissionVehicleHooks {
  isVehicleDestroyed(id: string): boolean;
  getVehiclePosition?(id: string): Vector3Like | null;
}

export interface MissionStateSnapshot {
  activeIndex: number;
  elapsed: number;
  status: MissionStatus;
  reason: string | null;
  completedIds: string[];
}

export class MissionManager {
  private readonly objectives: MissionObjectiveView[] = [];
  private activeIndex = 0;
  private status: MissionStatus = 'active';
  private elapsed = 0;
  private reason: string | null = null;
  private revision = 0;

  constructor(
    private readonly environment: Environment,
    private definition: MissionDefinition,
    private readonly vehicles?: MissionVehicleHooks,
  ) {
    this.reset();
  }

  /** Switches the active operation and restarts its objective chain. */
  load(definition: MissionDefinition): void {
    this.definition = definition;
    this.reset();
  }

  reset(): void {
    this.status = 'active';
    this.activeIndex = 0;
    this.elapsed = 0;
    this.reason = null;
    this.revision++;
    this.objectives.length = 0;

    for (const def of this.definition.objectives) {
      this.objectives.push({
        id: def.id,
        title: def.title,
        detail: def.detail,
        kind: def.kind,
        target: this.resolveTarget(def),
        radius: def.radius ?? 0,
        interactableId: def.interactableId ?? null,
        count: def.count ?? 0,
        targetIds: def.targetIds ? [...def.targetIds] : [],
        targetVehicles: def.targetVehicles ? [...def.targetVehicles] : [],
        completed: false,
      });

      if (def.kind === 'interact' && def.interactableId) {
        this.environment.setInteractableEnabled(def.interactableId, false);
      }
    }

    this.activateCurrent();
  }

  private resolveTarget(def: MissionObjectiveDefinition): Vector3Like | null {
    if (def.kind === 'interact' && def.interactableId) {
      const item = this.environment.getInteractable(def.interactableId);
      return item ? { ...item.position } : null;
    }
    if (def.kind === 'destroy' && def.targetIds && def.targetIds.length > 0) {
      // Aim the marker at the centroid of the targets so a cluster is easy to find.
      let sx = 0;
      let sy = 0;
      let sz = 0;
      let found = 0;
      for (const id of def.targetIds) {
        const prop = this.environment.getProp(id);
        if (!prop) continue;
        sx += prop.position.x;
        sy += prop.position.y;
        sz += prop.position.z;
        found++;
      }
      if (found > 0) return { x: sx / found, y: sy / found, z: sz / found };
    }
    if (def.kind === 'destroy' && def.targetVehicles && def.targetVehicles.length > 0 && this.vehicles?.getVehiclePosition) {
      let sx = 0;
      let sy = 0;
      let sz = 0;
      let found = 0;
      for (const id of def.targetVehicles) {
        const pos = this.vehicles.getVehiclePosition(id);
        if (!pos) continue;
        sx += pos.x;
        sy += pos.y;
        sz += pos.z;
        found++;
      }
      if (found > 0) return { x: sx / found, y: sy / found, z: sz / found };
    }
    return def.target ? { ...def.target } : null;
  }

  private get currentObjective(): MissionObjectiveView | null {
    return this.status === 'active' ? (this.objectives[this.activeIndex] ?? null) : null;
  }

  private activateCurrent(): void {
    const objective = this.currentObjective;
    if (!objective) {
      this.status = 'complete';
      this.reason = 'All objectives complete.';
      this.revision++;
      return;
    }
    if (objective.kind === 'interact' && objective.interactableId) {
      this.environment.setInteractableEnabled(objective.interactableId, true);
    }
  }

  private advance(): void {
    const finished = this.currentObjective;
    if (!finished) return;

    finished.completed = true;
    if (finished.kind === 'interact' && finished.interactableId) {
      const item = this.environment.getInteractable(finished.interactableId);
      // Repeatable hardware (the generator power switch) stays usable after its objective.
      if (!item?.repeatable) this.environment.setInteractableEnabled(finished.interactableId, false);
    }

    this.activeIndex++;
    this.revision++;

    if (!this.currentObjective) {
      this.status = 'complete';
      this.reason = 'All objectives complete.';
      return;
    }
    this.activateCurrent();
  }

  /**
   * Advances area triggers and evaluates kill / destruction objectives.
   * `kills` is the number of hostiles eliminated by the player in this run.
   */
  update(playerPosition: Vector3Like, dt: number, kills = 0): MissionSnapshot {
    if (this.status !== 'active') return this.getSnapshot();

    this.elapsed += dt;
    const objective = this.currentObjective;
    if (!objective) {
      this.activateCurrent();
      return this.getSnapshot();
    }

    if (objective.kind === 'move' && objective.target) {
      const distance = Math.hypot(playerPosition.x - objective.target.x, playerPosition.z - objective.target.z);
      if (distance <= objective.radius) {
        this.advance();
        return this.getSnapshot();
      }
    } else if (objective.kind === 'eliminate') {
      if (kills >= objective.count) {
        this.advance();
        return this.getSnapshot();
      }
    } else if (objective.kind === 'destroy') {
      const propsGone = objective.targetIds.every((id) => this.environment.getProp(id)?.destroyed === true);
      const vehiclesGone = objective.targetVehicles.every(
        (id) => this.vehicles?.isVehicleDestroyed(id) === true || this.environment.getProp(id)?.destroyed === true,
      );
      const hasTargets = objective.targetIds.length > 0 || objective.targetVehicles.length > 0;
      if (hasTargets && propsGone && vehiclesGone) {
        this.advance();
        return this.getSnapshot();
      }
    }

    return this.getSnapshot();
  }

  /** Called after a hold-to-interact finishes. Returns true if it satisfied the active objective. */
  completeInteraction(interactableId: string): boolean {
    if (this.status !== 'active') return false;
    const objective = this.currentObjective;
    if (!objective || objective.kind !== 'interact' || objective.interactableId !== interactableId) return false;

    this.advance();
    return true;
  }

  /** Ends the operation as failed. */
  fail(reason: string): void {
    if (this.status !== 'active') return;
    this.status = 'failed';
    this.reason = reason;
    this.revision++;

    for (const def of this.definition.objectives) {
      if (def.kind === 'interact' && def.interactableId) {
        this.environment.setInteractableEnabled(def.interactableId, false);
      }
    }
  }

  /** Save hook: objective progress for the active operation. */
  getState(): MissionStateSnapshot {
    return {
      activeIndex: this.activeIndex,
      elapsed: this.elapsed,
      status: this.status,
      reason: this.reason,
      completedIds: this.objectives.filter((o) => o.completed).map((o) => o.id),
    };
  }

  /** Save hook: restores progress after `load(definition)` created a fresh chain. */
  restoreState(state: MissionStateSnapshot): void {
    this.elapsed = Math.max(0, Number.isFinite(state.elapsed) ? state.elapsed : 0);
    const completed = new Set(state.completedIds);
    for (const objective of this.objectives) {
      objective.completed = completed.has(objective.id);
      if (objective.kind === 'interact' && objective.interactableId) {
        // Repeatable hardware (the generator power switch) stays usable after a save load too.
        const item = this.environment.getInteractable(objective.interactableId);
        const keepEnabled = Boolean(item?.repeatable && objective.completed);
        this.environment.setInteractableEnabled(objective.interactableId, keepEnabled);
      }
    }
    const maxIndex = this.objectives.length;
    const index = Number.isFinite(state.activeIndex) ? Math.floor(state.activeIndex) : 0;
    this.activeIndex = Math.min(maxIndex, Math.max(0, index));
    this.status = state.status;
    this.reason = state.reason;
    this.revision++;
    if (this.status === 'active') this.activateCurrent();
  }

  getSnapshot(): MissionSnapshot {
    const active = this.currentObjective;
    return {
      missionId: this.definition.id,
      title: this.definition.title,
      status: this.status,
      objectives: this.objectives.map((objective) => ({
        ...objective,
        target: objective.target ? { ...objective.target } : null,
        targetIds: [...objective.targetIds],
        targetVehicles: [...objective.targetVehicles],
      })),
      activeObjective: active
        ? {
            ...active,
            target: active.target ? { ...active.target } : null,
            targetIds: [...active.targetIds],
            targetVehicles: [...active.targetVehicles],
          }
        : null,
      activeIndex: this.activeIndex,
      elapsed: this.elapsed,
      reason: this.reason,
      revision: this.revision,
    };
  }
}
