import { Team, type Vector3Like } from '../types';
import {
  advanceAlongPath,
  type SoundStimulus,
} from './Perception';
import {
  createMarkerTexture,
  createSoldierModel,
  type AIWorld,
  type CombatTarget,
  type SoldierModel,
  type SoldierPalette,
} from './EnemyAI';

export type SquadOrder = 'follow' | 'hold' | 'move' | 'engage';

export interface SquadMemberState {
  id: string;
  name: string;
  team: Team;
  position: Vector3Like;
  order: SquadOrder;
  alive: boolean;
  health: number;
  maxHealth: number;
  /** Short human-readable activity for the command menu. */
  status: string;
}

export type SquadEvent =
  | { type: 'shot'; memberId: string; from: Vector3Like; to: Vector3Like; hit: boolean; targetId: string }
  | { type: 'damage'; targetId: string; amount: number; memberId: string; headshot: boolean }
  | { type: 'callout'; memberId: string; name: string; position: Vector3Like; contactId: string }
  | { type: 'down'; memberId: string; name: string; position: Vector3Like };

export interface SquadPlayerView {
  feet: Vector3Like;
  yaw: number;
  forward: Vector3Like;
}

interface SquadSpawn {
  id: string;
  name: string;
  slotX: number;
  slotZ: number;
  /** Initial position offset from the player when the run starts (right, back). */
  spawnX: number;
  spawnZ: number;
}

const SQUAD_SPAWNS: SquadSpawn[] = [
  { id: 'bravo-1', name: 'BRAVO-1', slotX: -2.2, slotZ: 2.7, spawnX: -2.3, spawnZ: 57.7 },
  { id: 'bravo-2', name: 'BRAVO-2', slotX: 2.2, slotZ: 2.7, spawnX: 2.3, spawnZ: 57.7 },
  { id: 'bravo-3', name: 'BRAVO-3', slotX: 0.3, slotZ: 5.2, spawnX: 0.4, spawnZ: 59.9 },
];

const FRIENDLY_PALETTE: SoldierPalette = {
  uniform: 0x56614a,
  vest: 0x343d30,
  helmet: 0x475040,
  skin: 0x9a7e63,
  accent: 0x62d9b8,
};

interface SquadMember {
  id: string;
  name: string;
  /** Fixed roster index used to assign fireteam roles (base of fire / bounding). */
  index: number;
  slotX: number;
  slotZ: number;
  spawnX: number;
  spawnZ: number;
  model: SoldierModel;
  feet: Vector3Like;
  yaw: number;
  forward: { x: number; z: number };
  hp: number;
  maxHp: number;
  alive: boolean;
  order: SquadOrder;
  status: string;
  path: Vector3Like[];
  pathIndex: number;
  pathGoalX: number;
  pathGoalZ: number;
  repathTimer: number;
  holdPos: Vector3Like | null;
  destination: Vector3Like | null;
  threatPos: Vector3Like | null;
  coverPos: Vector3Like | null;
  inCover: boolean;
  targetId: string | null;
  lastTargetPos: Vector3Like | null;
  targetMemory: number;
  lastCalloutId: string | null;
  calloutCooldown: number;
  scanYaw: number;
  searchTimer: number;
  scanPhase: number;
  burstLeft: number;
  fireTimer: number;
  roundsLeft: number;
  reloadTimer: number;
  speedNow: number;
  walkPhase: number;
  animMove: number;
  deathT: number;
  fallSide: number;
  /** Engage-order bound objective inside the squad-level flank plan. */
  boundGoal: Vector3Like | null;
  boundRound: number;
}

const ORDER_LABELS: Record<SquadOrder, string> = {
  follow: 'FOLLOWING',
  hold: 'HOLDING',
  move: 'MOVING',
  engage: 'ENGAGING',
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function turnYaw(current: number, target: number, dt: number, rate: number): number {
  let delta = target - current;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return current + delta * (1 - Math.exp(-rate * dt));
}

/**
 * Friendly squad (call sign BRAVO).
 *
 * Each member follows the player in formation by default and auto-engages
 * hostiles it can see. Orders from the command menu change the behaviour:
 *   follow - keep formation on the player, fight when a target is close.
 *   hold   - stay at the current spot and watch the player's facing.
 *   move   - navigate to a destination, then hold there.
 *   engage - take cover near the threat, advance on the last known contact,
 *            search, then fall back to follow when the area is quiet.
 * Events (shots, damage dealt, call-outs, casualties) are queued for main.ts.
 */
export class SquadManager {
  private readonly members: SquadMember[] = [];
  private readonly pendingEvents: SquadEvent[] = [];
  private knownContact: Vector3Like | null = null;
  // Engage-order bounding overwatch: one member is the base of fire while the
  // others bound to flank cover; the base role rotates so the whole team advances.
  private engageClock = 0;
  private engageBase = 0;
  private engageRound = 0;

  constructor(private readonly world: AIWorld) {
    const texture = createMarkerTexture('#7fe0b0');
    for (let i = 0; i < SQUAD_SPAWNS.length; i++) {
      const spawn = SQUAD_SPAWNS[i];
      const model = createSoldierModel(FRIENDLY_PALETTE, texture);
      this.world.scene.add(model.group);
      this.members.push({
        id: spawn.id,
        name: spawn.name,
        index: i,
        slotX: spawn.slotX,
        slotZ: spawn.slotZ,
        spawnX: spawn.spawnX,
        spawnZ: spawn.spawnZ,
        model,
        feet: { x: spawn.spawnX, y: this.world.heightAt(spawn.spawnX, spawn.spawnZ), z: spawn.spawnZ },
        yaw: Math.PI,
        forward: { x: 0, z: -1 },
        hp: 100,
        maxHp: 100,
        alive: true,
        order: 'follow',
        status: ORDER_LABELS.follow,
        path: [],
        pathIndex: 0,
        pathGoalX: Number.NaN,
        pathGoalZ: Number.NaN,
        repathTimer: 0,
        holdPos: null,
        destination: null,
        threatPos: null,
        coverPos: null,
        inCover: false,
        targetId: null,
        lastTargetPos: null,
        targetMemory: 0,
        lastCalloutId: null,
        calloutCooldown: 0,
        scanYaw: Math.PI,
        searchTimer: 0,
        scanPhase: Math.random() * 6,
        burstLeft: 0,
        fireTimer: 0,
        roundsLeft: 30,
        reloadTimer: 0,
        speedNow: 0,
        walkPhase: Math.random() * 6,
        animMove: 0,
        deathT: 0,
        fallSide: Math.random() < 0.5 ? -1 : 1,
        boundGoal: null,
        boundRound: -1,
      });
    }
    this.reset({ x: 0, y: this.world.heightAt(0, 56), z: 56 }, 0);
  }

  get aliveCount(): number {
    let n = 0;
    for (const m of this.members) if (m.alive) n++;
    return n;
  }

  get totalCount(): number {
    return this.members.length;
  }

  getStates(): SquadMemberState[] {
    return this.members.map((m) => ({
      id: m.id,
      name: m.name,
      team: Team.Friendly,
      position: { ...m.feet },
      order: m.order,
      alive: m.alive,
      health: Math.max(0, Math.round(m.hp)),
      maxHealth: m.maxHp,
      status: m.alive ? m.status : 'DOWN',
    }));
  }

  getCombatTargets(): CombatTarget[] {
    const list: CombatTarget[] = [];
    for (const m of this.members) {
      if (!m.alive) continue;
      list.push({
        id: m.id,
        team: Team.Friendly,
        feet: { ...m.feet },
        eye: { x: m.feet.x, y: m.feet.y + 1.55, z: m.feet.z },
        stance: 'stand',
        speed: m.speedNow,
        sprinting: m.speedNow > 5.5,
      });
    }
    return list;
  }

  drainEvents(): SquadEvent[] {
    if (this.pendingEvents.length === 0) return [];
    return this.pendingEvents.splice(0, this.pendingEvents.length);
  }

  /** The latest position where any hostile was seen; "engage" advances on it. */
  setKnownContact(position: Vector3Like | null): void {
    this.knownContact = position ? { ...position } : null;
  }

  reset(playerFeet: Vector3Like, playerYaw: number): void {
    this.pendingEvents.length = 0;
    this.knownContact = null;
    this.engageClock = 0;
    this.engageBase = 0;
    this.engageRound = 0;
    const rightX = Math.cos(playerYaw);
    const rightZ = -Math.sin(playerYaw);
    const backX = Math.sin(playerYaw);
    const backZ = Math.cos(playerYaw);

    for (const m of this.members) {
      // Spawn offsets are expressed in the player's frame so restart works from any yaw.
      const sx = playerFeet.x + rightX * m.spawnX + backX * (m.spawnZ - 56);
      const sz = playerFeet.z + rightZ * m.spawnX + backZ * (m.spawnZ - 56);
      m.feet = { x: sx, y: this.world.heightAt(sx, sz), z: sz };
      m.yaw = playerYaw + Math.PI;
      m.forward = { x: Math.sin(m.yaw), z: Math.cos(m.yaw) };
      m.hp = m.maxHp;
      m.alive = true;
      m.order = 'follow';
      m.status = ORDER_LABELS.follow;
      m.path = [];
      m.pathIndex = 0;
      m.pathGoalX = Number.NaN;
      m.pathGoalZ = Number.NaN;
      m.repathTimer = 0;
      m.holdPos = null;
      m.destination = null;
      m.threatPos = null;
      m.coverPos = null;
      m.inCover = false;
      m.targetId = null;
      m.lastTargetPos = null;
      m.targetMemory = 0;
      m.lastCalloutId = null;
      m.calloutCooldown = 0;
      m.scanYaw = m.yaw;
      m.searchTimer = 0;
      m.burstLeft = 0;
      m.fireTimer = 0;
      m.roundsLeft = 30;
      m.reloadTimer = 0;
      m.speedNow = 0;
      m.animMove = 0;
      m.deathT = 0;
      m.fallSide = Math.random() < 0.5 ? -1 : 1;
      m.boundGoal = null;
      m.boundRound = -1;
      m.model.group.visible = true;
      m.model.group.rotation.z = 0;
      m.model.group.position.set(m.feet.x, m.feet.y, m.feet.z);
      m.model.group.rotation.y = m.yaw;
      if (m.model.marker) m.model.marker.visible = true;
    }
  }

  issueOrder(order: SquadOrder, destination?: Vector3Like | null): void {
    for (const m of this.members) {
      if (!m.alive) continue;
      m.burstLeft = 0;
      m.path = [];
      m.pathIndex = 0;
      m.repathTimer = 0;
      m.pathGoalX = Number.NaN;
      m.pathGoalZ = Number.NaN;
      m.inCover = false;
      m.coverPos = null;
      m.boundGoal = null;
      m.boundRound = -1;
      m.searchTimer = 0;

      if (order === 'move' && !destination) {
        m.order = 'hold';
        m.holdPos = { ...m.feet };
        m.destination = null;
        m.status = ORDER_LABELS.hold;
        continue;
      }

      m.order = order;
      if (order === 'follow') {
        m.holdPos = null;
        m.destination = null;
        m.threatPos = null;
        m.lastTargetPos = null;
        m.targetId = null;
      } else if (order === 'hold') {
        m.holdPos = { ...m.feet };
        m.destination = null;
        m.scanYaw = m.yaw;
      } else if (order === 'move') {
        m.destination = destination ? { ...destination } : null;
        m.holdPos = null;
      } else if (order === 'engage') {
        m.threatPos = this.knownContact ? { ...this.knownContact } : m.lastTargetPos ? { ...m.lastTargetPos } : null;
        m.destination = null;
        m.holdPos = null;
        m.scanYaw = m.yaw;
      }
      m.status = ORDER_LABELS[order];
    }
    if (order === 'engage') {
      const first = this.members.find((m) => m.alive);
      this.engageBase = first ? first.index : 0;
      this.engageClock = 0;
      this.engageRound++;
    }
  }

  /** Picks the next living member as base of fire when the current one is down. */
  private ensureEngageBase(): void {
    const base = this.members.find((m) => m.index === this.engageBase);
    if (base && base.alive) return;
    const next = this.members.find((m) => m.alive);
    if (next) this.engageBase = next.index;
  }

  /** Rotates who lays down base of fire and starts a fresh round of bounds. */
  private rotateEngageBase(): void {
    const alive = this.members.filter((m) => m.alive);
    if (alive.length === 0) return;
    const cur = alive.findIndex((m) => m.index === this.engageBase);
    this.engageBase = alive[(cur + 1) % alive.length].index;
    this.engageRound++;
    this.engageClock = 0;
    for (const m of alive) {
      m.boundGoal = null;
      m.boundRound = -1;
      m.coverPos = null;
      m.inCover = false;
      m.path = [];
      m.pathIndex = 0;
      m.repathTimer = 0;
      m.burstLeft = 0;
    }
  }

  /** Nearby squad members react to loud noises by turning toward them. */
  hearSound(stimulus: SoundStimulus): void {
    if (stimulus.kind === 'footstep') return;
    for (const m of this.members) {
      if (!m.alive || m.targetId) continue;
      if (!this.world.perception.hear(m.feet, stimulus)) continue;
      m.scanYaw = Math.atan2(stimulus.position.x - m.feet.x, stimulus.position.z - m.feet.z);
    }
  }

  takeDamage(id: string, amount: number): 'hit' | 'killed' | 'ignored' {
    const m = this.members.find((u) => u.id === id);
    if (!m || !m.alive || amount <= 0) return 'ignored';
    m.hp -= amount;
    if (m.hp > 0) return 'hit';
    m.hp = 0;
    m.alive = false;
    m.deathT = 0;
    m.burstLeft = 0;
    m.speedNow = 0;
    if (m.model.marker) m.model.marker.visible = false;
    this.pendingEvents.push({ type: 'down', memberId: m.id, name: m.name, position: { ...m.feet } });
    return 'killed';
  }

  applyAreaDamage(position: Vector3Like, radius: number, damage: number): void {
    const from = { x: position.x, y: position.y + 0.6, z: position.z };
    for (const m of this.members) {
      if (!m.alive) continue;
      const dist = Math.hypot(m.feet.x - position.x, m.feet.y + 0.9 - from.y, m.feet.z - position.z);
      if (dist > radius) continue;
      if (!this.world.physics.hasLineOfSight(from, { x: m.feet.x, y: m.feet.y + 0.9, z: m.feet.z })) continue;
      const falloff = 1 - dist / radius;
      this.takeDamage(m.id, damage * (0.35 + 0.65 * falloff));
    }
  }

  // -------------------------------------------------------------------------
  // Frame update
  // -------------------------------------------------------------------------

  update(dt: number, time: number, player: SquadPlayerView, hostileTargets: CombatTarget[]): void {
    // Rotate the base-of-fire role while the squad is executing an engage order.
    let engaging = false;
    let engageContact = false;
    for (const m of this.members) {
      if (!m.alive || m.order !== 'engage') continue;
      engaging = true;
      if (m.targetId) engageContact = true;
    }
    if (engaging) {
      this.ensureEngageBase();
      this.engageClock += dt;
      if (this.engageClock > 7.5) {
        if (engageContact) this.rotateEngageBase();
        else this.engageClock = 0;
      }
    } else {
      this.engageClock = 0;
    }

    for (const m of this.members) {
      if (!m.alive) {
        this.updateDeath(m, dt);
        continue;
      }
      m.speedNow = 0;
      m.forward.x = Math.sin(m.yaw);
      m.forward.z = Math.cos(m.yaw);
      m.reloadTimer = Math.max(0, m.reloadTimer - dt);
      m.fireTimer -= dt;
      m.calloutCooldown = Math.max(0, m.calloutCooldown - dt);

      // --- perception ------------------------------------------------------
      const eye = { x: m.feet.x, y: m.feet.y + 1.58, z: m.feet.z };
      let visible: CombatTarget | null = null;
      let bestDist = Infinity;
      for (const t of hostileTargets) {
        const dist = Math.hypot(t.feet.x - m.feet.x, t.feet.z - m.feet.z);
        if (dist > 36 || dist > bestDist) continue;
        if (!this.world.perception.canSee(eye, m.forward, t.eye, { fovDeg: 124, maxRange: 36 })) continue;
        visible = t;
        bestDist = dist;
      }

      if (visible) {
        m.targetId = visible.id;
        m.lastTargetPos = { x: visible.feet.x, y: visible.feet.y, z: visible.feet.z };
        m.targetMemory = 5;
        if (m.lastCalloutId !== visible.id && m.calloutCooldown <= 0) {
          m.lastCalloutId = visible.id;
          m.calloutCooldown = 4.5;
          this.pendingEvents.push({
            type: 'callout',
            memberId: m.id,
            name: m.name,
            position: { x: visible.feet.x, y: visible.feet.y, z: visible.feet.z },
            contactId: visible.id,
          });
        }
      } else {
        m.targetMemory -= dt;
        if (m.targetMemory <= 0) {
          m.targetId = null;
          m.lastCalloutId = null;
        }
      }

      switch (m.order) {
        case 'follow':
          this.followBehavior(m, dt, time, player, visible);
          break;
        case 'hold':
          this.holdBehavior(m, dt, time, player, visible);
          break;
        case 'move':
          this.moveBehavior(m, dt, visible);
          break;
        case 'engage':
          this.engageBehavior(m, dt, time, visible);
          break;
      }

      this.updateAnimation(m, dt, time);
    }
    this.separate();
  }

  private setStatus(m: SquadMember, status: string): void {
    m.status = status;
  }

  private slotFor(m: SquadMember, player: SquadPlayerView): Vector3Like {
    const rightX = Math.cos(player.yaw);
    const rightZ = -Math.sin(player.yaw);
    const backX = Math.sin(player.yaw);
    const backZ = Math.cos(player.yaw);
    const x = player.feet.x + rightX * m.slotX + backX * m.slotZ;
    const z = player.feet.z + rightZ * m.slotX + backZ * m.slotZ;
    const ground = this.world.heightAt(x, z);
    return this.world.nav.nearestWalkable({ x, y: ground, z }, 2.4) ?? { x, y: ground, z };
  }

  private followBehavior(m: SquadMember, dt: number, time: number, player: SquadPlayerView, visible: CombatTarget | null): void {
    const slot = this.slotFor(m, player);
    const dSlot = Math.hypot(slot.x - m.feet.x, slot.z - m.feet.z);

    if (visible && dSlot < 9.5) {
      this.holdAndShoot(m, dt, visible);
      this.setStatus(m, 'CONTACT');
      return;
    }

    if (dSlot > 1.7) {
      this.moveToward(m, slot, dSlot > 16 ? 6.3 : dSlot > 5 ? 4.9 : 3.7, dt);
      if (visible) {
        // Keep the rifle pointed at a target while catching up.
        m.yaw = turnYaw(m.yaw, Math.atan2(visible.feet.x - m.feet.x, visible.feet.z - m.feet.z), dt, 4);
      }
      this.setStatus(m, dSlot > 16 ? 'CATCHING UP' : 'MOVING');
      return;
    }

    if (visible) {
      this.holdAndShoot(m, dt, visible);
      this.setStatus(m, 'CONTACT');
      return;
    }

    const playerYaw = Math.atan2(player.forward.x, player.forward.z);
    m.yaw = turnYaw(m.yaw, playerYaw + Math.sin(time * 0.6 + m.scanPhase) * 0.16, dt, 3.2);
    this.setStatus(m, 'FOLLOWING');
  }

  private holdBehavior(m: SquadMember, dt: number, time: number, player: SquadPlayerView, visible: CombatTarget | null): void {
    if (m.holdPos) {
      const dist = Math.hypot(m.holdPos.x - m.feet.x, m.holdPos.z - m.feet.z);
      if (dist > 1.5) {
        this.moveToward(m, m.holdPos, 4.2, dt);
        this.setStatus(m, 'MOVING');
        return;
      }
    }

    if (visible) {
      this.holdAndShoot(m, dt, visible);
      this.setStatus(m, 'CONTACT');
      return;
    }

    if (m.lastTargetPos && m.targetMemory > 0) {
      m.yaw = turnYaw(m.yaw, Math.atan2(m.lastTargetPos.x - m.feet.x, m.lastTargetPos.z - m.feet.z), dt, 3);
      this.setStatus(m, 'WATCHING');
      return;
    }

    const playerYaw = Math.atan2(player.forward.x, player.forward.z);
    m.yaw = turnYaw(m.yaw, playerYaw + Math.sin(time * 0.7 + m.scanPhase) * 0.22, dt, 2.6);
    this.setStatus(m, 'HOLDING');
  }

  private moveBehavior(m: SquadMember, dt: number, visible: CombatTarget | null): void {
    if (!m.destination) {
      m.order = 'hold';
      m.holdPos = { ...m.feet };
      this.setStatus(m, 'HOLDING');
      return;
    }

    const dist = Math.hypot(m.destination.x - m.feet.x, m.destination.z - m.feet.z);
    if (dist < 1.8) {
      m.order = 'hold';
      m.holdPos = { ...m.destination };
      m.path = [];
      m.destination = null;
      this.setStatus(m, 'HOLDING');
      return;
    }

    if (visible) {
      this.holdAndShoot(m, dt, visible);
      this.setStatus(m, 'CONTACT');
      return;
    }

    this.moveToward(m, m.destination, 4.8, dt);
    this.setStatus(m, 'MOVING');
  }

  private engageBehavior(m: SquadMember, dt: number, time: number, visible: CombatTarget | null): void {
    const threat: Vector3Like | null =
      (visible ? visible.feet : null) ?? this.knownContact ?? m.threatPos ?? m.lastTargetPos ?? null;

    if (visible) m.searchTimer = 0;

    if (threat) {
      const dist = Math.hypot(threat.x - m.feet.x, threat.z - m.feet.z);
      const isBase = m.index === this.engageBase;

      if (isBase) {
        // Base of fire: hold cover with a line of fire, suppress the threat.
        if (!m.coverPos) {
          const cover = this.world.nav.findCover(m.feet, threat, 12);
          if (cover) {
            m.coverPos = cover;
            m.inCover = Math.hypot(cover.x - m.feet.x, cover.z - m.feet.z) < 1.2;
            m.path = [];
            m.repathTimer = 0;
          }
        }
        if (m.coverPos && !m.inCover) {
          const arrived = this.moveToward(m, m.coverPos, 4.8, dt);
          this.setStatus(m, 'TAKING COVER');
          if (arrived || Math.hypot(m.coverPos.x - m.feet.x, m.coverPos.z - m.feet.z) < 1.2) {
            m.feet.x = m.coverPos.x;
            m.feet.z = m.coverPos.z;
            m.feet.y = this.world.heightAt(m.feet.x, m.feet.z);
            m.inCover = true;
            m.path = [];
            m.pathIndex = 0;
            m.repathTimer = 0.3;
            m.speedNow = 0;
          }
          return;
        }
        m.speedNow = 0;
        m.inCover = Boolean(m.coverPos);
        m.yaw = turnYaw(m.yaw, Math.atan2(threat.x - m.feet.x, threat.z - m.feet.z), dt, 9);
        if (visible) {
          this.tryShoot(m, visible);
          this.setStatus(m, 'SUPPRESSING');
        } else if (dist < 44) {
          this.trySuppress(m, dt, threat);
          this.setStatus(m, 'BASE OF FIRE');
        } else {
          this.setStatus(m, 'HOLDING');
        }
        return;
      }

      // Maneuver element: bound to close flank cover around the threat.
      if (!m.boundGoal || m.boundRound !== this.engageRound) {
        const goal = this.flankGoalFor(m, threat);
        m.boundGoal = goal;
        m.boundRound = this.engageRound;
        m.coverPos = goal;
        m.inCover = Math.hypot(goal.x - m.feet.x, goal.z - m.feet.z) < 1.2;
        m.path = [];
        m.pathIndex = 0;
        m.repathTimer = 0;
        m.burstLeft = 0;
        if (m.inCover) {
          m.feet.x = goal.x;
          m.feet.z = goal.z;
          m.feet.y = this.world.heightAt(goal.x, goal.z);
        }
      }

      if (!m.inCover && m.coverPos) {
        const arrived = this.moveToward(m, m.coverPos, 5.2, dt);
        if (arrived || Math.hypot(m.coverPos.x - m.feet.x, m.coverPos.z - m.feet.z) < 1.2) {
          m.feet.x = m.coverPos.x;
          m.feet.z = m.coverPos.z;
          m.feet.y = this.world.heightAt(m.feet.x, m.feet.z);
          m.inCover = true;
          m.path = [];
          m.pathIndex = 0;
          m.repathTimer = 0.3;
          m.speedNow = 0;
        }
        m.burstLeft = 0;
        this.setStatus(m, 'FLANKING');
        if (!m.inCover) return;
      }

      m.speedNow = 0;
      m.yaw = turnYaw(m.yaw, Math.atan2(threat.x - m.feet.x, threat.z - m.feet.z), dt, 9);
      if (visible) {
        this.tryShoot(m, visible);
        this.setStatus(m, 'FLANK FIRE');
      } else if (dist < 44) {
        this.trySuppress(m, dt, threat);
        this.setStatus(m, 'BOUND AT COVER');
      } else {
        this.setStatus(m, 'SEARCHING');
      }
      return;
    }

    // No contact at all: search the area, then relax back to formation.
    m.coverPos = null;
    m.inCover = false;
    m.boundGoal = null;
    m.boundRound = -1;
    m.searchTimer += dt;
    const sweep = m.scanYaw + Math.sin(time * 1.4 + m.scanPhase) * 0.8;
    m.yaw = turnYaw(m.yaw, sweep, dt, 2.6);
    this.setStatus(m, 'SEARCHING');

    if (m.searchTimer > 7.5) {
      // Area is quiet: relax back to formation.
      m.order = 'follow';
      m.threatPos = null;
      m.lastTargetPos = null;
      m.targetId = null;
      m.lastCalloutId = null;
      m.targetMemory = 0;
      m.searchTimer = 0;
      m.path = [];
      m.pathIndex = 0;
      m.repathTimer = 0;
      m.scanYaw = m.yaw;
      this.setStatus(m, 'FOLLOWING');
    }
  }

  /** Flank cover for a bounding squad member: a cover cell off the threat's shoulder. */
  private flankGoalFor(m: SquadMember, threat: Vector3Like): Vector3Like {
    const dx = m.feet.x - threat.x;
    const dz = m.feet.z - threat.z;
    const dist = Math.hypot(dx, dz);
    const baseAngle = Math.atan2(dz, dx);
    const side = ((m.index % 2 === 0 ? 1 : -1) * (this.engageRound % 2 === 0 ? 1 : -1));
    const theta = baseAngle + side * (0.68 + Math.min(this.engageRound, 3) * 0.12);
    const reach = clamp((dist > 1 ? dist * 0.9 : 12) - Math.min(this.engageRound, 3) * 2, 6, 19);
    const gx = clamp(threat.x + Math.cos(theta) * reach, -48, 48);
    const gz = clamp(threat.z + Math.sin(theta) * reach, -42, 64);
    const raw = { x: gx, y: this.world.heightAt(gx, gz), z: gz };
    const snapped = this.world.nav.nearestWalkable(raw, 8) ?? raw;
    const cover = this.world.nav.findCover(snapped, threat, 8);
    return cover ?? snapped;
  }

  /** Area-suppression bursts at the last known threat; no damage is applied. */
  private trySuppress(m: SquadMember, dt: number, point: Vector3Like): void {
    if (m.reloadTimer > 0) return;
    m.fireTimer -= dt;
    const aimPoint = { x: point.x, y: point.y + 1.08, z: point.z };
    const eye = { x: m.feet.x, y: m.feet.y + 1.58, z: m.feet.z };
    if (m.burstLeft <= 0) {
      if (m.fireTimer > 0) return;
      if (!this.world.perception.hasLineOfSight(eye, aimPoint)) return;
      m.burstLeft = 3 + Math.floor(Math.random() * 2);
      m.fireTimer = 0.06;
      return;
    }
    if (m.fireTimer > 0) return;
    const s = Math.sin(m.yaw);
    const c = Math.cos(m.yaw);
    const muzzle = { x: m.feet.x + s * 0.6 + c * 0.2, y: m.feet.y + 1.42, z: m.feet.z + c * 0.6 - s * 0.2 };
    if (!this.world.perception.hasLineOfSight(muzzle, aimPoint)) {
      m.burstLeft = 0;
      return;
    }
    m.burstLeft--;
    m.fireTimer = m.burstLeft > 0 ? 0.12 + Math.random() * 0.04 : 0.6 + Math.random() * 0.6;
    m.roundsLeft--;
    if (m.roundsLeft <= 0) {
      m.roundsLeft = 30;
      m.reloadTimer = 2.4;
      m.burstLeft = 0;
    }
    const aim: Vector3Like = {
      x: aimPoint.x + (Math.random() - 0.5) * 2.6,
      y: aimPoint.y + (Math.random() * 1.1 - 0.25),
      z: aimPoint.z + (Math.random() - 0.5) * 2.6,
    };
    this.pendingEvents.push({ type: 'shot', memberId: m.id, from: muzzle, to: aim, hit: false, targetId: '' });
  }

  private holdAndShoot(m: SquadMember, dt: number, target: CombatTarget): void {
    m.yaw = turnYaw(m.yaw, Math.atan2(target.feet.x - m.feet.x, target.feet.z - m.feet.z), dt, 9);
    this.tryShoot(m, target);
    this.setStatus(m, 'CONTACT');
  }

  private tryShoot(m: SquadMember, target: CombatTarget): void {
    if (m.reloadTimer > 0) return;

    const eye = { x: m.feet.x, y: m.feet.y + 1.58, z: m.feet.z };
    const targetChest = { x: target.feet.x, y: target.feet.y + 1.16, z: target.feet.z };

    if (m.burstLeft <= 0) {
      if (m.fireTimer > 0) return;
      if (!this.world.perception.hasLineOfSight(eye, targetChest)) return;
      m.burstLeft = 2 + Math.floor(Math.random() * 2);
      m.fireTimer = 0.06;
      return;
    }

    if (m.fireTimer > 0) return;

    const s = Math.sin(m.yaw);
    const c = Math.cos(m.yaw);
    const muzzle = {
      x: m.feet.x + s * 0.6 + c * 0.2,
      y: m.feet.y + 1.42,
      z: m.feet.z + c * 0.6 - s * 0.2,
    };
    if (!this.world.perception.hasLineOfSight(muzzle, targetChest)) {
      m.burstLeft = 0;
      return;
    }

    m.burstLeft--;
    m.fireTimer = 0.13 + Math.random() * 0.045;
    m.roundsLeft--;
    if (m.roundsLeft <= 0) {
      m.roundsLeft = 30;
      m.reloadTimer = 2.4;
      m.burstLeft = 0;
    }

    const dist = Math.hypot(target.feet.x - m.feet.x, target.feet.z - m.feet.z);
    let hitChance = 0.5 * clamp(1 - dist / 100, 0.2, 1);
    if (m.speedNow > 0.5) hitChance *= 0.45;
    if (target.speed > 1.2) hitChance *= 0.82;
    if (target.sprinting) hitChance *= 0.85;
    if (m.inCover) hitChance *= 1.12;
    hitChance = clamp(hitChance, 0.05, 0.7);

    const hit = Math.random() < hitChance;
    const headshot = hit && Math.random() < 0.07;
    const aim: Vector3Like = hit
      ? { x: targetChest.x, y: targetChest.y + 0.35, z: targetChest.z }
      : {
          x: targetChest.x + (Math.random() - 0.5) * 2.4,
          y: targetChest.y + (Math.random() * 1.1 - 0.2),
          z: targetChest.z + (Math.random() - 0.5) * 2.4,
        };

    this.pendingEvents.push({ type: 'shot', memberId: m.id, from: muzzle, to: aim, hit, targetId: target.id });
    if (hit) {
      const base = 22 + Math.random() * 7;
      this.pendingEvents.push({
        type: 'damage',
        targetId: target.id,
        amount: headshot ? base * 1.7 : base,
        memberId: m.id,
        headshot,
      });
    }
  }

  // -------------------------------------------------------------------------
  // Movement, animation, separation
  // -------------------------------------------------------------------------

  private moveToward(m: SquadMember, goal: Vector3Like, speed: number, dt: number): boolean {
    m.repathTimer -= dt;
    m.speedNow = speed;

    const goalMoved = !Number.isFinite(m.pathGoalX) || Math.hypot(goal.x - m.pathGoalX, goal.z - m.pathGoalZ) > 1.4;
    if (m.path.length === 0 || m.pathIndex >= m.path.length || m.repathTimer <= 0 || goalMoved) {
      m.path = this.world.nav.findPath(m.feet, goal);
      m.pathIndex = 0;
      m.pathGoalX = goal.x;
      m.pathGoalZ = goal.z;
      m.repathTimer = m.path.length > 0 ? 0.9 : 0.4;
    }

    if (m.path.length === 0 || m.pathIndex >= m.path.length) {
      m.speedNow = 0;
      return Math.hypot(goal.x - m.feet.x, goal.z - m.feet.z) < 1.8;
    }

    const step = advanceAlongPath(m.feet, m.path, m.pathIndex, speed, dt, this.world.heightAt, 0.45);
    m.pathIndex = step.index;
    if (step.moved) {
      m.yaw = turnYaw(m.yaw, Math.atan2(step.dx, step.dz), dt, 8);
    } else {
      m.speedNow = 0;
    }
    if (step.arrived) {
      m.path = [];
      m.pathIndex = 0;
      m.repathTimer = 0.35;
      m.speedNow = 0;
      return true;
    }
    return false;
  }

  private updateAnimation(m: SquadMember, dt: number, time: number): void {
    const group = m.model.group;
    group.position.set(m.feet.x, m.feet.y, m.feet.z);
    group.rotation.y = m.yaw;
    group.rotation.z = 0;
    const target = m.speedNow > 0.25 ? 1 : 0;
    m.animMove += (target - m.animMove) * (1 - Math.exp(-10 * dt));
    m.walkPhase += dt * (1.6 + m.speedNow * 2.4) * (target > 0 ? 1 : 0);
    const swing = Math.sin(m.walkPhase) * 0.62 * m.animMove;
    m.model.legL.rotation.x = swing;
    m.model.legR.rotation.x = -swing;
    if (m.model.marker) {
      m.model.marker.visible = true;
      m.model.marker.position.y = 2.18 + Math.sin(time * 2.6 + m.scanPhase) * 0.035;
    }
  }

  private updateDeath(m: SquadMember, dt: number): void {
    m.deathT = Math.min(m.deathT + dt, 0.6);
    const k = Math.min(1, m.deathT / 0.42);
    const eased = k * k * (3 - 2 * k);
    const group = m.model.group;
    group.position.set(m.feet.x, m.feet.y + 0.05 * eased, m.feet.z);
    group.rotation.y = m.yaw;
    group.rotation.z = m.fallSide * 1.46 * eased;
    if (m.model.marker) m.model.marker.visible = false;
  }

  private separate(): void {
    const alive = this.members.filter((m) => m.alive);
    for (let i = 0; i < alive.length; i++) {
      for (let j = i + 1; j < alive.length; j++) {
        const a = alive[i];
        const b = alive[j];
        let dx = b.feet.x - a.feet.x;
        let dz = b.feet.z - a.feet.z;
        const dist = Math.hypot(dx, dz);
        if (dist >= 0.85) continue;
        if (dist < 0.001) {
          dx = 1;
          dz = 0;
        } else {
          dx /= dist;
          dz /= dist;
        }
        const push = (0.85 - Math.min(dist, 0.85)) * 0.5;
        a.feet.x -= dx * push;
        a.feet.z -= dz * push;
        b.feet.x += dx * push;
        b.feet.z += dz * push;
        a.feet.y = this.world.heightAt(a.feet.x, a.feet.z);
        b.feet.y = this.world.heightAt(b.feet.x, b.feet.z);
      }
    }
  }
}
