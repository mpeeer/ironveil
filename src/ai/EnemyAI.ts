import * as THREE from 'three';
import type { Physics } from '../core/Physics';
import { Team, type AlertLevel, type Stance, type Vector3Like } from '../types';
import type { HitTarget, HitZone } from '../combat/Ballistics';
import type { SuppressionEffects } from '../combat/Suppression';

const NEUTRAL_SUPPRESSION: SuppressionEffects = { level: 0, aim: 1, move: 1, reload: 1, forcedCover: false };
import {
  advanceAlongPath,
  type NavMeshRuntime,
  type PerceptionSystem,
  type SoundStimulus,
} from './Perception';
import { getGunAsset } from '../assets/AssetLibrary';
import type { StealthSystem } from './Stealth';

/** Shared world services the AI managers need. */
export interface AIWorld {
  scene: THREE.Scene;
  nav: NavMeshRuntime;
  perception: PerceptionSystem;
  physics: Physics;
  heightAt: (x: number, z: number) => number;
  /** Light, weather, foliage, stance and muzzle-flash sight modifiers. */
  stealth: StealthSystem;
}

/** A living character as AI perception sees it. */
export interface CombatTarget {
  id: string;
  team: Team;
  feet: Vector3Like;
  eye: Vector3Like;
  stance: Stance;
  speed: number;
  sprinting: boolean;
}

export type EnemyEvent =
  | { type: 'shot'; enemyId: string; from: Vector3Like; to: Vector3Like; hit: boolean; targetId: string }
  | { type: 'damage'; targetId: string; team: Team; amount: number; enemyId: string }
  | { type: 'radio'; enemyId: string; position: Vector3Like }
  | { type: 'killed'; enemyId: string; byPlayer: boolean };

export interface ContactMarker {
  enemyId: string;
  position: Vector3Like;
  /** Seconds since the hostile last saw a target. */
  age: number;
  alerted: boolean;
}

export type FireteamId = 'assault' | 'overwatch';
export type FireteamRole = 'overwatch' | 'maneuver';

export interface EnemyUnitView {
  id: string;
  name: string;
  feet: Vector3Like;
  alert: AlertLevel;
  hp: number;
  alive: boolean;
  /** Fireteam the hostile fights with. */
  element: FireteamId;
  /** Current fireteam role: base of fire or bounding/flanking element. */
  role: FireteamRole;
  /** Short label of the current tactical action. */
  tactic: string;
  inCover: boolean;
  /** Current bound / cover destination, or null. */
  goal: { x: number; z: number } | null;
  /** Leg wounds: 0 healthy, 1 limping, 2 down on one knee. */
  legHits: number;
  /** Movement speed multiplier from leg wounds (1 = unhurt). */
  mobility: number;
}

// ---------------------------------------------------------------------------
// Low-poly soldier model (shared by EnemyManager and SquadManager)
// ---------------------------------------------------------------------------

export interface SoldierPalette {
  uniform: number;
  vest: number;
  helmet: number;
  skin: number;
  accent: number;
}

export interface SoldierModel {
  group: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  marker: THREE.Sprite | null;
  markerMaterial: THREE.SpriteMaterial | null;
}

const unitBox = new THREE.BoxGeometry(1, 1, 1);

function part(parent: THREE.Object3D, material: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(unitBox, material);
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  parent.add(mesh);
  return mesh;
}

/** Small stencil-dot texture for friendly and alerted markers. */
export function createMarkerTexture(fill: string): THREE.Texture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.translate(size / 2, size / 2);
    ctx.fillStyle = 'rgba(5, 9, 10, 0.55)';
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(20, 0);
    ctx.lineTo(0, 24);
    ctx.lineTo(-20, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = fill;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeTexturedSprite(texture: THREE.Texture | null, y: number): { sprite: THREE.Sprite | null; material: THREE.SpriteMaterial | null } {
  if (!texture) return { sprite: null, material: null };
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    sizeAttenuation: true,
    fog: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.position.set(0, y, 0);
  sprite.scale.set(0.32, 0.32, 0.32);
  sprite.renderOrder = 8;
  return { sprite, material };
}

let soldierRifleMat: THREE.MeshStandardMaterial | null = null;

/** Shared material for the Quaternius carbine carried by every soldier. */
function soldierRifleMaterial(): THREE.MeshStandardMaterial {
  if (!soldierRifleMat) {
    soldierRifleMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.62,
      metalness: 0.18,
      flatShading: true,
      emissive: 0x14181a,
      emissiveIntensity: 0.35,
    });
  }
  return soldierRifleMat;
}

/**
 * Builds a simple boxy soldier facing local +Z. The origin sits at the feet.
 * Leg groups pivot at the hips so the manager can swing them while walking.
 */
export function createSoldierModel(
  palette: SoldierPalette,
  markerTexture: THREE.Texture | null = null,
): SoldierModel {
  const group = new THREE.Group();
  const std = (color: number, roughness = 0.9, emissive = 0, emissiveIntensity = 0): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.05, flatShading: true, emissive, emissiveIntensity });

  const uniform = std(palette.uniform);
  const vest = std(palette.vest, 0.95);
  const helmet = std(palette.helmet, 0.8);
  const skin = std(palette.skin, 0.85);
  const accent = std(palette.accent, 0.5, palette.accent, 0.85);

  const legL = new THREE.Group();
  legL.position.set(-0.13, 0.9, 0);
  part(legL, uniform, 0.17, 0.86, 0.19, 0, -0.43, 0);
  part(legL, vest, 0.185, 0.14, 0.28, 0, -0.82, 0.045);
  group.add(legL);

  const legR = new THREE.Group();
  legR.position.set(0.13, 0.9, 0);
  part(legR, uniform, 0.17, 0.86, 0.19, 0, -0.43, 0);
  part(legR, vest, 0.185, 0.14, 0.28, 0, -0.82, 0.045);
  group.add(legR);

  // Hips, torso and armour.
  part(group, uniform, 0.42, 0.22, 0.26, 0, 1.0, 0);
  part(group, uniform, 0.48, 0.56, 0.28, 0, 1.33, 0);
  part(group, vest, 0.53, 0.4, 0.34, 0, 1.35, 0);
  part(group, vest, 0.34, 0.36, 0.16, 0, 1.33, -0.24);
  part(group, accent, 0.2, 0.09, 0.03, -0.19, 1.47, 0.17);

  // Arms reach forward toward the rifle.
  const armL = part(group, uniform, 0.13, 0.44, 0.14, -0.31, 1.35, 0.16);
  armL.rotation.x = 1.05;
  armL.position.z = 0.15;
  const armR = part(group, uniform, 0.13, 0.44, 0.14, 0.31, 1.35, 0.14);
  armR.rotation.x = 1.12;
  armR.position.z = 0.13;

  // Head, helmet and the coloured visor that marks the team at range.
  part(group, skin, 0.22, 0.24, 0.22, 0, 1.71, 0.01);
  part(group, helmet, 0.28, 0.15, 0.3, 0, 1.84, -0.005);
  part(group, helmet, 0.3, 0.05, 0.06, 0, 1.79, 0.14);
  part(group, accent, 0.2, 0.05, 0.03, 0, 1.72, 0.125);

  // CC0 Quaternius carbine held at the shoulder, pointing +Z.
  const rifle = new THREE.Mesh(getGunAsset('mk18').geometry, soldierRifleMaterial());
  rifle.rotation.y = Math.PI;
  rifle.position.set(0.2, 1.31, 0.34);
  rifle.castShadow = true;
  group.add(rifle);

  const marker = makeTexturedSprite(markerTexture, 2.18);
  if (marker.sprite) {
    marker.sprite.visible = false;
    group.add(marker.sprite);
  }

  return { group, legL, legR, marker: marker.sprite, markerMaterial: marker.material };
}

// ---------------------------------------------------------------------------
// Enemy AI
// ---------------------------------------------------------------------------

interface EnemySpawn {
  id: string;
  name: string;
  x: number;
  z: number;
  yaw: number;
  patrol?: Array<[number, number]>;
  element?: FireteamId;
}

const ENEMY_SPAWNS: EnemySpawn[] = [
  { id: 'h-alpha', name: 'ALPHA', x: -7.9, z: -10.2, yaw: 0.1, element: 'assault' },
  { id: 'h-bravo', name: 'BRAVO', x: 6.8, z: -10.3, yaw: -0.15, element: 'assault' },
  { id: 'h-charlie', name: 'CHARLIE', x: 12.8, z: -23.0, yaw: 0.3, element: 'overwatch' },
  { id: 'h-delta', name: 'DELTA', x: -12.6, z: -19.3, yaw: 0.4, element: 'assault' },
  {
    id: 'h-echo',
    name: 'ECHO',
    x: 13.2,
    z: 2.6,
    yaw: 0.5,
    element: 'overwatch',
    patrol: [
      [13.2, 2.6],
      [6.2, 6.2],
    ],
  },
  {
    id: 'h-foxtrot',
    name: 'FOXTROT',
    x: -13.8,
    z: 6.6,
    yaw: -0.4,
    element: 'assault',
    patrol: [
      [-13.8, 6.6],
      [-6.4, 11.6],
    ],
  },
  // Flank guards widen the garrison to a full-platoon target for combined arms.
  { id: 'h-golf', name: 'GOLF', x: 18.4, z: 4.6, yaw: -0.55, element: 'overwatch' },
  { id: 'h-hotel', name: 'HOTEL', x: -18.6, z: -5.2, yaw: 0.5, element: 'assault' },
  { id: 'h-india', name: 'INDIA', x: 12.6, z: -24.5, yaw: -0.35, element: 'overwatch' },
  { id: 'h-juliet', name: 'JULIET', x: -12.4, z: -28.8, yaw: 0.25, element: 'assault' },
];

const ENEMY_PALETTE: SoldierPalette = {
  uniform: 0x4a3d35,
  vest: 0x2c2825,
  helmet: 0x3a3430,
  skin: 0x8c725a,
  accent: 0xe0523a,
};

interface EnemyUnit {
  id: string;
  name: string;
  spawnX: number;
  spawnZ: number;
  spawnYaw: number;
  post: Vector3Like;
  patrol: Vector3Like[];
  patrolIndex: number;
  patrolWait: number;
  model: SoldierModel;
  feet: Vector3Like;
  yaw: number;
  forward: { x: number; z: number };
  hp: number;
  maxHp: number;
  alive: boolean;
  state: AlertLevel;
  awareness: number;
  targetId: string | null;
  lastKnown: Vector3Like | null;
  lastSeen: number;
  investigate: Vector3Like | null;
  scanTimer: number;
  scanYaw: number;
  scanPhase: number;
  wasVisible: boolean;
  path: Vector3Like[];
  pathIndex: number;
  pathGoalX: number;
  pathGoalZ: number;
  repathTimer: number;
  coverPos: Vector3Like | null;
  inCover: boolean;
  coverTimer: number;
  burstLeft: number;
  fireTimer: number;
  roundsLeft: number;
  reloadTimer: number;
  speedNow: number;
  walkPhase: number;
  animMove: number;
  deathT: number;
  fallSide: number;
  /** Leg hits taken: 0 healthy, 1 limp (half speed), 2 crippled (down, slow crawl). */
  legHits: number;
  /** Seconds left on the flinch after a surviving hit. */
  staggerTimer: number;
  /** True for units deployed at runtime (vehicle dismounts); removed on reset. */
  dynamic: boolean;
  // --- tactical fireteam state ---
  element: FireteamId;
  role: FireteamRole;
  tactic: string;
  /** Current bound goal inside the element's flank/advance objective. */
  boundGoal: Vector3Like | null;
  /** Bound counter this unit last planned for. */
  boundRound: number;
  /** True when this unit should relay a fresh contact to its own neighbours once. */
  relayPending: boolean;
}

interface FireteamPlan {
  id: FireteamId;
  role: FireteamRole;
  active: boolean;
  phaseTimer: number;
  bounds: number;
  contact: Vector3Like | null;
  contactAge: number;
  baseSide: 1 | -1;
  flankSide: 1 | -1;
  goal: Vector3Like | null;
}

const FIRETEAMS: readonly FireteamId[] = ['assault', 'overwatch'];

function makePlan(id: FireteamId, role: FireteamRole): FireteamPlan {
  return {
    id,
    role,
    active: false,
    phaseTimer: 0,
    bounds: 0,
    contact: null,
    contactAge: 999,
    baseSide: 1,
    flankSide: 1,
    goal: null,
  };
}

/** Movement speed multipliers by leg wounds: healthy, limping, crippled. */
const LEG_MOBILITY = [1, 0.5, 0.2] as const;
/** Seconds a surviving torso hit flinches a hostile. */
const STAGGER_TIME = 0.26;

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
 * Hostile squad controller.
 *
 * Each hostile runs a small state machine:
 *   idle      - guard a post or walk a short patrol route.
 *   suspicious- move to the sound/sighting, scan the area, then return or keep searching.
 *   alerted   - take cover that keeps a line of fire, fire bursts, push to the last
 *               known position when sight is lost, and search before standing down.
 *
 * Alerted hostiles share the contact with nearby allies (radio), and being shot
 * immediately alerts the target and its neighbours. Events are queued and drained
 * by main.ts so this class never touches player health, audio or the UI.
 */
export class EnemyManager {
  private readonly units: EnemyUnit[] = [];
  private readonly pendingEvents: EnemyEvent[] = [];
  private readonly hostileMarkerTexture: THREE.Texture;
  private clock = 0;
  private dynamicCount = 0;
  private suppressionQuery: (id: string) => SuppressionEffects = () => NEUTRAL_SUPPRESSION;

  // --- fireteam tactics (bounding overwatch + flanking) ---------------------
  private readonly plans: Record<FireteamId, FireteamPlan> = {
    assault: makePlan('assault', 'maneuver'),
    overwatch: makePlan('overwatch', 'overwatch'),
  };
  private plansActive = false;
  private teamContact: Vector3Like | null = null;
  private contactAge = 999;
  private lastSpotterId: string | null = null;

  constructor(private readonly world: AIWorld) {
    this.hostileMarkerTexture = createMarkerTexture('#ff6a4d');
    for (const spawn of ENEMY_SPAWNS) this.units.push(this.createUnit(spawn));
    this.reset();
  }

  private createUnit(spawn: EnemySpawn): EnemyUnit {
    const post = { x: spawn.x, y: this.world.heightAt(spawn.x, spawn.z), z: spawn.z };
    const patrol: Vector3Like[] = spawn.patrol
      ? spawn.patrol.map(([x, z]) => ({ x, y: this.world.heightAt(x, z), z }))
      : [];
    const model = createSoldierModel(ENEMY_PALETTE, this.hostileMarkerTexture);
    this.world.scene.add(model.group);
    const element: FireteamId = spawn.element ?? 'assault';
    return {
      id: spawn.id,
      name: spawn.name,
      spawnX: spawn.x,
      spawnZ: spawn.z,
      spawnYaw: spawn.yaw,
      post,
      patrol,
      patrolIndex: patrol.length > 1 ? 1 : 0,
      patrolWait: 0,
      model,
      feet: { x: spawn.x, y: 0, z: spawn.z },
      yaw: spawn.yaw,
      forward: { x: Math.sin(spawn.yaw), z: Math.cos(spawn.yaw) },
      hp: 100,
      maxHp: 100,
      alive: true,
      state: 'idle',
      awareness: 0,
      targetId: null,
      lastKnown: null,
      lastSeen: 999,
      investigate: null,
      scanTimer: 0,
      scanYaw: spawn.yaw,
      scanPhase: Math.random() * 6,
      wasVisible: false,
      path: [],
      pathIndex: 0,
      pathGoalX: Number.NaN,
      pathGoalZ: Number.NaN,
      repathTimer: 0,
      coverPos: null,
      inCover: false,
      coverTimer: 0,
      burstLeft: 0,
      fireTimer: 0,
      roundsLeft: 30,
      reloadTimer: 0,
      speedNow: 0,
      walkPhase: Math.random() * 6,
      animMove: 0,
      deathT: 0,
      fallSide: Math.random() < 0.5 ? -1 : 1,
      legHits: 0,
      staggerTimer: 0,
      dynamic: false,
      element,
      role: element === 'overwatch' ? 'overwatch' : 'maneuver',
      tactic: '',
      boundGoal: null,
      boundRound: -1,
      relayPending: false,
    };
  }

  /**
   * Spawns hostile infantry around a point (for example beside a halted QRF truck).
   * The new soldiers start alerted and push toward the reported contact.
   */
  deployReinforcements(position: Vector3Like, count: number, contact: Vector3Like): number {
    let deployed = 0;
    for (let i = 0; i < count; i++) {
      const angle = (i / Math.max(1, count)) * Math.PI * 2 + 0.6;
      const spread = 2.1 + (i % 2) * 1.2;
      const rawX = position.x + Math.cos(angle) * spread;
      const rawZ = position.z + Math.sin(angle) * spread;
      const raw = { x: rawX, y: this.world.heightAt(rawX, rawZ), z: rawZ };
      const spot = this.world.nav.nearestWalkable(raw, 4.5) ?? raw;
      const yaw = Math.atan2(contact.x - spot.x, contact.z - spot.z);
      this.dynamicCount++;
      const unit = this.createUnit({
        id: `qrf-${this.dynamicCount}`,
        name: `QRF-${this.dynamicCount}`,
        x: spot.x,
        z: spot.z,
        yaw,
        element: this.dynamicCount % 2 === 1 ? 'assault' : 'overwatch',
      });
      unit.dynamic = true;
      unit.feet = { x: spot.x, y: this.world.heightAt(spot.x, spot.z), z: spot.z };
      unit.state = 'alerted';
      unit.awareness = 1;
      unit.lastKnown = { ...contact };
      unit.lastSeen = 999;
      unit.scanYaw = yaw;
      unit.coverTimer = 0.45;
      this.applyModelPose(unit);
      this.units.push(unit);
      deployed++;
    }
    return deployed;
  }

  // -------------------------------------------------------------------------
  // Read-only views for main, HUD and map
  // -------------------------------------------------------------------------

  get aliveCount(): number {
    let n = 0;
    for (const u of this.units) if (u.alive) n++;
    return n;
  }

  get alertedCount(): number {
    let n = 0;
    for (const u of this.units) if (u.alive && u.state === 'alerted') n++;
    return n;
  }

  get suspiciousCount(): number {
    let n = 0;
    for (const u of this.units) if (u.alive && u.state === 'suspicious') n++;
    return n;
  }

  get totalCount(): number {
    return this.units.length;
  }

  getEnemyView(): EnemyUnitView[] {
    return this.units.map((u) => ({
      id: u.id,
      name: u.name,
      feet: { ...u.feet },
      alert: u.state,
      hp: u.hp,
      alive: u.alive,
      element: u.element,
      role: this.plansActive ? this.plans[u.element].role : u.role,
      tactic: u.alive ? u.state === 'alerted' ? u.tactic || (u.inCover ? 'IN COVER' : 'HOLDING') : u.state.toUpperCase() : 'DOWN',
      inCover: u.inCover,
      goal: u.coverPos ? { x: u.coverPos.x, z: u.coverPos.z } : null,
      legHits: u.legHits,
      mobility: this.mobilityOf(u),
    }));
  }

  /** Fireteam roles, bound counters and goals for the debug overlay and tests. */
  getTacticalState(): Record<string, unknown> {
    return {
      active: this.plansActive,
      contactAge: this.contactAge,
      teamContact: this.teamContact ? { ...this.teamContact } : null,
      teams: FIRETEAMS.map((id) => {
        const p = this.plans[id];
        return {
          id: p.id,
          role: p.role,
          active: p.active,
          bounds: p.bounds,
          phaseTimer: p.phaseTimer,
          alive: this.units.filter((u) => u.alive && u.element === id).length,
          alerted: this.units.filter((u) => u.alive && u.element === id && u.state === 'alerted').length,
          contact: p.contact ? { x: p.contact.x, z: p.contact.z } : null,
          goal: p.goal ? { x: p.goal.x, z: p.goal.z } : null,
        };
      }),
    };
  }

  /** Last known hostile positions for the tactical map and HUD alerts. */
  getContacts(): ContactMarker[] {
    const list: ContactMarker[] = [];
    for (const u of this.units) {
      if (!u.alive || !u.lastKnown || u.state === 'idle') continue;
      list.push({
        enemyId: u.id,
        position: { ...u.lastKnown },
        age: Math.max(0, u.lastSeen),
        alerted: u.state === 'alerted',
      });
    }
    return list;
  }

  getHitTargets(): HitTarget[] {
    const list: HitTarget[] = [];
    for (const u of this.units) {
      if (!u.alive) continue;
      list.push({ id: u.id, team: Team.Hostile, feet: { ...u.feet }, radius: 0.44, height: 1.88, body: 'soldier' });
    }
    return list;
  }

  getCombatTargets(): CombatTarget[] {
    const list: CombatTarget[] = [];
    for (const u of this.units) {
      if (!u.alive) continue;
      list.push({
        id: u.id,
        team: Team.Hostile,
        feet: { ...u.feet },
        eye: { x: u.feet.x, y: u.feet.y + 1.55, z: u.feet.z },
        stance: 'stand',
        speed: 0,
        sprinting: false,
      });
    }
    return list;
  }

  drainEvents(): EnemyEvent[] {
    if (this.pendingEvents.length === 0) return [];
    return this.pendingEvents.splice(0, this.pendingEvents.length);
  }

  // -------------------------------------------------------------------------
  // Reset
  // -------------------------------------------------------------------------

  reset(): void {
    this.clock = 0;
    this.pendingEvents.length = 0;
    this.dynamicCount = 0;
    this.plansActive = false;
    this.teamContact = null;
    this.contactAge = 999;
    this.lastSpotterId = null;
    for (const id of FIRETEAMS) {
      const p = this.plans[id];
      p.role = id === 'overwatch' ? 'overwatch' : 'maneuver';
      p.active = false;
      p.phaseTimer = 0;
      p.bounds = 0;
      p.contact = null;
      p.contactAge = 999;
      p.goal = null;
    }
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];
      if (u.dynamic) {
        this.world.scene.remove(u.model.group);
        this.units.splice(i, 1);
      }
    }
    for (const u of this.units) {
      u.feet = { x: u.spawnX, y: this.world.heightAt(u.spawnX, u.spawnZ), z: u.spawnZ };
      u.yaw = u.spawnYaw;
      u.forward = { x: Math.sin(u.yaw), z: Math.cos(u.yaw) };
      u.hp = u.maxHp;
      u.alive = true;
      u.state = 'idle';
      u.awareness = 0;
      u.targetId = null;
      u.lastKnown = null;
      u.lastSeen = 999;
      u.investigate = null;
      u.scanTimer = 0;
      u.scanYaw = u.spawnYaw;
      u.wasVisible = false;
      u.path = [];
      u.pathIndex = 0;
      u.pathGoalX = Number.NaN;
      u.pathGoalZ = Number.NaN;
      u.repathTimer = 0;
      u.coverPos = null;
      u.inCover = false;
      u.coverTimer = 0;
      u.burstLeft = 0;
      u.fireTimer = 0;
      u.roundsLeft = 30;
      u.reloadTimer = 0;
      u.speedNow = 0;
      u.animMove = 0;
      u.patrolIndex = u.patrol.length > 1 ? 1 : 0;
      u.patrolWait = 0;
      u.deathT = 0;
      u.fallSide = Math.random() < 0.5 ? -1 : 1;
      u.legHits = 0;
      u.staggerTimer = 0;
      u.role = u.element === 'overwatch' ? 'overwatch' : 'maneuver';
      u.tactic = '';
      u.boundGoal = null;
      u.boundRound = -1;
      u.relayPending = false;
      this.applyModelPose(u);
      u.model.group.visible = true;
      u.model.group.rotation.x = 0;
      u.model.group.rotation.z = 0;
      u.model.legL.rotation.x = 0;
      u.model.legR.rotation.x = 0;
      if (u.model.marker) u.model.marker.visible = false;
    }
  }

  // -------------------------------------------------------------------------
  // Hearing and damage
  // -------------------------------------------------------------------------

  /** Called for player footsteps and gunfire. Nearby hostiles react by state. */
  hearSound(stimulus: SoundStimulus): void {
    const kind = stimulus.kind ?? 'footstep';
    for (const e of this.units) {
      if (!e.alive) continue;
      if (!this.world.perception.hear(e.feet, stimulus)) continue;

      const jitterX = stimulus.position.x + (Math.random() - 0.5) * 4;
      const jitterZ = stimulus.position.z + (Math.random() - 0.5) * 4;
      const jittered = { x: jitterX, y: this.world.heightAt(jitterX, jitterZ), z: jitterZ };

      if (kind === 'gunfire' || kind === 'explosion') {
        if (e.state === 'alerted') {
          if (e.lastSeen > 1.4) {
            e.lastKnown = jittered;
            e.lastSeen = 0.8;
          }
        } else {
          e.awareness = Math.max(e.awareness, kind === 'explosion' ? 0.72 : 0.58);
          e.investigate = jittered;
          e.scanTimer = 0;
          if (e.state === 'idle') {
            e.state = 'suspicious';
            e.path = [];
            e.repathTimer = 0;
          }
          if (e.awareness >= 1) this.becomeAlerted(e, jittered, true);
        }
      } else {
        // Footsteps: a quieter stimulus that makes guards curious.
        if (e.state === 'alerted') {
          if (e.lastSeen > 3 && e.awareness < 0.95) {
            e.lastKnown = jittered;
            e.lastSeen = Math.min(e.lastSeen, 2.2);
          }
        } else {
          e.awareness = Math.max(e.awareness, 0.34);
          e.investigate = jittered;
          e.scanTimer = 0;
          if (e.state === 'idle') {
            e.state = 'suspicious';
            e.path = [];
            e.repathTimer = 0;
          }
        }
      }
    }
  }

  /**
   * Muzzle flash: hostiles near the shot who have line of sight and the flash in
   * their view cone turn toward the shooter. Darkness and foliage do not hide a flash.
   */
  noticeMuzzleFlash(origin: Vector3Like, radius: number): void {
    const flashPoint = { x: origin.x, y: origin.y + 1.0, z: origin.z };
    for (const e of this.units) {
      if (!e.alive) continue;
      const dx = origin.x - e.feet.x;
      const dz = origin.z - e.feet.z;
      const dist = Math.hypot(dx, dz);
      if (dist > radius) continue;

      const fov = e.state === 'alerted' ? 152 : e.state === 'suspicious' ? 122 : 96;
      const halfAngle = ((fov + 36) * Math.PI) / 360;
      if (dist > 2.2) {
        const dot = (dx * e.forward.x + dz * e.forward.z) / dist;
        if (dot < Math.cos(halfAngle)) continue;
      }
      if (!this.world.perception.hasLineOfSight(this.eyeOf(e), flashPoint)) continue;

      const jitterX = origin.x + (Math.random() - 0.5) * 2.4;
      const jitterZ = origin.z + (Math.random() - 0.5) * 2.4;
      const reported = { x: jitterX, y: this.world.heightAt(jitterX, jitterZ), z: jitterZ };

      if (e.state === 'alerted') {
        if (e.lastSeen > 0.7) {
          e.lastKnown = reported;
          e.lastSeen = 0.65;
        }
        continue;
      }

      e.investigate = reported;
      e.scanTimer = 0;
      const gained = 0.5 + 0.34 * (1 - Math.min(1, dist / radius));
      e.awareness = Math.max(e.awareness, gained);
      if (e.state === 'idle') {
        e.state = 'suspicious';
        e.path = [];
        e.repathTimer = 0;
      }
      if (e.awareness >= 1) this.becomeAlerted(e, reported, true);
    }
  }

  /** Speed multiplier from leg wounds: 1 healthy, 0.5 limping, 0.2 down. */
  private mobilityOf(e: EnemyUnit): number {
    return LEG_MOBILITY[Math.min(2, Math.max(0, e.legHits))];
  }

  /**
   * Applies damage to one hostile. Returns whether the hit landed, killed, or was ignored.
   * A head hit always kills. Leg hits slow the hostile: one hit makes it limp at half
   * speed, a second puts it on one knee. Other surviving hits make it flinch.
   * A surviving target is alerted and calls nearby allies.
   */
  takeDamage(id: string, amount: number, fromPos?: Vector3Like, byPlayer = false, zone: HitZone = 'torso'): 'hit' | 'killed' | 'ignored' {
    const e = this.units.find((u) => u.id === id);
    if (!e || !e.alive || amount <= 0) return 'ignored';

    // A head hit is always lethal, whatever the caliber or remaining health.
    if (zone === 'head') amount = Math.max(amount, e.hp);
    e.hp -= amount;
    if (e.hp <= 0) {
      e.hp = 0;
      e.alive = false;
      e.deathT = 0;
      e.state = 'idle';
      e.burstLeft = 0;
      e.speedNow = 0;
      if (e.model.marker) e.model.marker.visible = false;
      this.pendingEvents.push({ type: 'killed', enemyId: e.id, byPlayer });
      // Allies near a falling soldier hear the shout and go looking.
      this.shareContact(e.id, fromPos ?? e.feet, 18);
      return 'killed';
    }

    // Survived: apply the zone effect.
    if (zone === 'legs') e.legHits = Math.min(2, e.legHits + 1);
    e.staggerTimer = STAGGER_TIME;

    if (fromPos) {
      e.lastKnown = { ...fromPos };
      e.lastSeen = 0.4;
      e.targetId = null;
    }
    e.burstLeft = 0;
    if (!this.plansActive) {
      e.inCover = false;
      e.coverPos = null;
      e.coverTimer = 0.3;
    } else if (this.plans[e.element].role === 'overwatch') {
      // Base-of-fire troops dive to the next piece of cover; bounding troops keep moving.
      e.inCover = false;
      e.coverPos = null;
      e.coverTimer = 0.3;
    } else {
      e.coverTimer = 0.2;
    }
    if (e.state !== 'alerted') {
      this.lastSpotterId = e.id;
      this.becomeAlerted(e, fromPos ?? e.lastKnown ?? null, true);
    }
    return 'hit';
  }

  /** Splash damage from barrel explosions. */
  applyAreaDamage(position: Vector3Like, radius: number, damage: number, byPlayer = false): void {
    const from = { x: position.x, y: position.y + 0.6, z: position.z };
    for (const e of this.units) {
      if (!e.alive) continue;
      const dist = Math.hypot(e.feet.x - position.x, e.feet.y + 0.9 - from.y, e.feet.z - position.z);
      if (dist > radius) continue;
      if (!this.world.physics.hasLineOfSight(from, { x: e.feet.x, y: e.feet.y + 0.9, z: e.feet.z })) continue;
      const falloff = 1 - dist / radius;
      this.takeDamage(e.id, damage * (0.35 + 0.65 * falloff), byPlayer ? position : undefined, byPlayer);
    }
  }

  /**
   * Radio: allies near the caller learn about the contact. Freshly alerted troops
   * relay the contact once to their own neighbours (relayDepth 0 -> 1), so a
   * firefight rolls down the whole position without endless chatter.
   */
  shareContact(originId: string, position: Vector3Like, radius = 22, relayDepth = 0): void {
    const origin = this.units.find((u) => u.id === originId);
    const ox = origin ? origin.feet.x : position.x;
    const oz = origin ? origin.feet.z : position.z;
    for (const e of this.units) {
      if (e.id === originId || !e.alive) continue;
      const dist = Math.hypot(e.feet.x - ox, e.feet.z - oz);
      if (dist > radius) continue;

      if (e.state !== 'alerted') {
        const jitterX = position.x + (Math.random() - 0.5) * 5;
        const jitterZ = position.z + (Math.random() - 0.5) * 5;
        const target = { x: jitterX, y: this.world.heightAt(jitterX, jitterZ), z: jitterZ };
        e.state = 'alerted';
        e.awareness = 1;
        e.lastKnown = target;
        e.lastSeen = 0;
        e.targetId = null;
        e.investigate = null;
        e.coverPos = null;
        e.inCover = false;
        e.coverTimer = 0.6;
        e.path = [];
        e.pathIndex = 0;
        e.repathTimer = 0;
        e.relayPending = relayDepth < 1;
      } else if (e.lastSeen > 1.5) {
        e.lastKnown = { ...position };
        e.lastSeen = 0.6;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Frame update
  // -------------------------------------------------------------------------

  update(dt: number, time: number, targets: CombatTarget[], suppression?: (id: string) => SuppressionEffects): void {
    this.suppressionQuery = suppression ?? (() => NEUTRAL_SUPPRESSION);
    this.clock += dt;
    for (const e of this.units) {
      if (!e.alive) {
        this.updateDeath(e, dt);
        continue;
      }

      e.speedNow = 0;
      this.updatePerception(e, dt, targets);
    }
    this.updateFireteams(dt);
    for (const e of this.units) {
      if (!e.alive) {
        this.updateDeath(e, dt);
        continue;
      }
      if (e.alive) this.updateBehavior(e, dt, time, targets);
      if (e.alive) this.updateAnimation(e, dt);
    }
    this.separate();
  }

  private eyeOf(e: EnemyUnit): Vector3Like {
    return { x: e.feet.x, y: e.feet.y + 1.58, z: e.feet.z };
  }

  private muzzleOf(e: EnemyUnit): Vector3Like {
    const s = Math.sin(e.yaw);
    const c = Math.cos(e.yaw);
    return {
      x: e.feet.x + s * 0.55 + c * 0.2,
      y: e.feet.y + 1.42,
      z: e.feet.z + c * 0.55 - s * 0.2,
    };
  }

  private updatePerception(e: EnemyUnit, dt: number, targets: CombatTarget[]): void {
    e.forward.x = Math.sin(e.yaw);
    e.forward.z = Math.cos(e.yaw);
    const eye = this.eyeOf(e);

    let best: CombatTarget | null = null;
    let bestDist = Infinity;
    for (const t of targets) {
      const dist = Math.hypot(t.feet.x - e.feet.x, t.feet.z - e.feet.z);
      if (dist > 90 || dist > bestDist) continue;
      // Alerted line of sight ends short of the staging area so a firefight in
      // the valley does not turn into crossfire on a player still at spawn.
      // Darkness, weather, lamp light, stance, foliage and muzzle flashes scale
      // the base range and how fast a sighting turns into recognition.
      const baseRange = e.state === 'alerted' ? 46 : e.state === 'suspicious' ? 44 : 36;
      const range = baseRange * this.world.stealth.sightMultiplier(t);
      const fov = e.state === 'alerted' ? 152 : e.state === 'suspicious' ? 122 : 96;
      if (!this.world.perception.canSee(eye, e.forward, t.eye, { fovDeg: fov, maxRange: range })) continue;
      best = t;
      bestDist = dist;
    }

    if (best) {
      const vis = Math.min(1, this.world.stealth.sightMultiplier(best));
      const reaction = e.state === 'alerted' ? 0.2 : (0.55 + bestDist / 70) * (1 + (1 - vis) * 0.9);
      e.awareness = Math.min(1.05, e.awareness + dt / Math.max(0.18, reaction));
      e.targetId = best.id;
      e.lastKnown = { x: best.feet.x, y: best.feet.y, z: best.feet.z };
      e.lastSeen = 0;

      if (e.state !== 'alerted' && e.awareness >= 1) {
        this.lastSpotterId = e.id;
        this.becomeAlerted(e, e.lastKnown, true);
      } else if (e.state === 'idle' && e.awareness > 0.3) {
        e.state = 'suspicious';
        e.investigate = { ...e.lastKnown };
        e.scanTimer = 0;
        e.path = [];
        e.pathIndex = 0;
        e.repathTimer = 0;
        e.coverPos = null;
        e.inCover = false;
      }
    } else {
      e.lastSeen += dt;
      if (e.state === 'alerted') {
        e.awareness = Math.max(0.82, e.awareness - dt * 0.08);
        if (e.lastSeen > 0.9) e.targetId = null;
      } else {
        e.awareness = Math.max(0, e.awareness - dt * 0.2);
      }
    }
  }

  private becomeAlerted(e: EnemyUnit, position: Vector3Like | null, emitRadio: boolean): void {
    if (e.state === 'alerted' || !e.alive) return;
    e.state = 'alerted';
    e.awareness = 1;
    if (position) e.lastKnown = { ...position };
    e.lastSeen = 0;
    e.targetId = null;
    e.investigate = null;
    e.scanTimer = 0;
    e.wasVisible = false;
    e.coverPos = null;
    e.inCover = false;
    e.coverTimer = 0.25;
    e.burstLeft = 0;
    e.path = [];
    e.pathIndex = 0;
    e.repathTimer = 0;

    if (emitRadio && position) {
      this.pendingEvents.push({ type: 'radio', enemyId: e.id, position: { ...position } });
      this.shareContact(e.id, position, 22);
    }
  }

  private updateBehavior(e: EnemyUnit, dt: number, time: number, targets: CombatTarget[]): void {
    switch (e.state) {
      case 'idle':
        this.idleBehavior(e, dt, time);
        break;
      case 'suspicious':
        this.suspiciousBehavior(e, dt);
        break;
      case 'alerted':
        this.alertedBehavior(e, dt, time, targets);
        break;
    }
  }

  private idleBehavior(e: EnemyUnit, dt: number, time: number): void {
    e.coverPos = null;
    e.inCover = false;
    if (e.patrol.length > 1) {
      if (e.patrolWait > 0) {
        e.patrolWait -= dt;
        e.yaw = turnYaw(e.yaw, e.spawnYaw + Math.sin(time * 0.6 + e.scanPhase) * 0.35, dt, 1.4);
        return;
      }
      if (e.path.length === 0 || e.pathIndex >= e.path.length) {
        e.path = this.world.nav.findPath(e.feet, e.patrol[e.patrolIndex]);
        e.pathIndex = 0;
      }
      if (e.path.length > 0) {
        const speed = 1.9 * this.mobilityOf(e);
        e.speedNow = speed;
        const step = advanceAlongPath(e.feet, e.path, e.pathIndex, speed, dt, this.world.heightAt, 0.5);
        e.pathIndex = step.index;
        if (step.moved) e.yaw = turnYaw(e.yaw, Math.atan2(step.dx, step.dz), dt, 4.5);
        if (step.arrived) {
          e.path = [];
          e.pathIndex = 0;
          e.patrolIndex = (e.patrolIndex + 1) % e.patrol.length;
          e.patrolWait = 2.6;
        }
      }
    } else {
      e.yaw = turnYaw(e.yaw, e.spawnYaw + Math.sin(time * 0.5 + e.scanPhase) * 0.22, dt, 1.2);
    }
  }

  private suspiciousBehavior(e: EnemyUnit, dt: number): void {
    const inv = e.investigate;
    if (inv) {
      const dist = Math.hypot(inv.x - e.feet.x, inv.z - e.feet.z);
      if (dist > 1.8) {
        this.moveToward(e, inv, 2.7, dt);
        e.scanTimer = 0;
        return;
      }
      e.investigate = null;
      e.scanTimer = 0;
      e.scanYaw = e.yaw;
      e.path = [];
      e.pathIndex = 0;
    }

    e.scanTimer += dt;
    const sweep = e.scanYaw + Math.sin(e.scanTimer * 1.5 + e.scanPhase) * 0.9;
    e.yaw = turnYaw(e.yaw, sweep, dt, 2.4);

    if (e.scanTimer > 5.5) {
      const toPost = Math.hypot(e.post.x - e.feet.x, e.post.z - e.feet.z);
      if (toPost > 1.4) {
        if (this.moveToward(e, e.post, 2.3, dt)) {
          e.state = 'idle';
          e.awareness = Math.min(e.awareness, 0.08);
          e.patrolWait = 0.4;
        }
      } else {
        e.state = 'idle';
        e.awareness = Math.min(e.awareness, 0.08);
        e.patrolWait = 0.4;
      }
    }
  }

  private alertedBehavior(e: EnemyUnit, dt: number, time: number, targets: CombatTarget[]): void {
    const visible = e.targetId !== null && e.lastSeen < 0.4;
    const target = visible ? (targets.find((t) => t.id === e.targetId) ?? null) : null;
    const sup = this.suppressionQuery(e.id);
    e.coverTimer -= dt;

    // Fireteam tactics take over while the team has a live or recent contact.
    if (this.plansActive) {
      const plan = this.plans[e.element];
      if (plan.active) {
        const other = this.plans[e.element === 'assault' ? 'overwatch' : 'assault'];
        this.fireteamBehavior(e, plan, other, dt, target, target ? { x: target.feet.x, y: target.feet.y + 1.16, z: target.feet.z } : null);
        if (visible) e.wasVisible = true;
        return;
      }
    }

    if (target && visible) {
      const targetChest = { x: target.feet.x, y: target.feet.y + 1.16, z: target.feet.z };

      // Two leg hits put a hostile on the ground: it holds its spot and keeps firing.
      if (e.legHits >= 2) {
        this.crippledFire(e, dt, target, targetChest, null);
        e.wasVisible = true;
        return;
      }

      // Pick a shoulder-peek cover spot when the fight starts or on periodic pushes.
      if (e.coverTimer <= 0 && !e.coverPos) {
        e.coverTimer = 2.4;
        const cover = this.world.nav.findCover(e.feet, target.feet, 15);
        if (cover) {
          const d = Math.hypot(cover.x - e.feet.x, cover.z - e.feet.z);
          if (d > 1.0) {
            e.coverPos = cover;
            e.inCover = false;
            e.path = [];
            e.repathTimer = 0;
          } else {
            e.coverPos = cover;
            e.inCover = true;
          }
        }
      }

      if (e.coverPos && !e.inCover) {
        e.burstLeft = 0;
        e.tactic = 'TAKING COVER';
        const arrived = this.moveToward(e, e.coverPos, 4.6 * sup.move, dt);
        if (arrived || Math.hypot(e.coverPos.x - e.feet.x, e.coverPos.z - e.feet.z) < 1.1) {
          e.feet.x = e.coverPos.x;
          e.feet.z = e.coverPos.z;
          e.feet.y = this.world.heightAt(e.feet.x, e.feet.z);
          e.inCover = true;
          e.path = [];
          e.pathIndex = 0;
          e.repathTimer = 0.35;
          e.coverTimer = 3.2 + Math.random() * 1.6;
        }
      }

      if (!e.coverPos || e.inCover) {
        // Hold cover, face the target and keep firing bursts.
        e.inCover = Boolean(e.coverPos);
        e.tactic = e.inCover ? 'IN COVER' : 'FIRING';
        e.yaw = turnYaw(e.yaw, Math.atan2(target.feet.x - e.feet.x, target.feet.z - e.feet.z), dt, 8);
        this.tryShoot(e, dt, target, targetChest);

        // In cover and still in contact: sometimes shift to a closer flank spot.
        // A pinned soldier (suppression 0.85+) only hunkers down.
        if (e.inCover && e.coverTimer <= 0 && !sup.forcedCover) {
          e.coverTimer = 4.2 + Math.random() * 1.8;
          if (Math.random() < 0.5) {
            const alt = this.world.nav.findCover(e.feet, target.feet, 10);
            if (alt && Math.hypot(alt.x - e.feet.x, alt.z - e.feet.z) > 1.4) {
              e.coverPos = alt;
              e.inCover = false;
              e.path = [];
              e.repathTimer = 0;
            }
          }
        }
      }
      e.wasVisible = true;
      return;
    }

    // No current sight: reload on the move if needed, then push the last known position.
    if (e.reloadTimer > 0) e.reloadTimer -= dt;
    e.burstLeft = 0;
    if (e.wasVisible) {
      e.wasVisible = false;
      e.scanYaw = e.yaw;
      e.scanTimer = 0;
      e.scanPhase = Math.random() * 6;
      e.coverPos = null;
      e.inCover = false;
      e.path = [];
      e.pathIndex = 0;
      e.repathTimer = 0;
    }

    if (e.lastKnown && e.lastSeen < 8.5) {
      const dist = Math.hypot(e.lastKnown.x - e.feet.x, e.lastKnown.z - e.feet.z);
      if (dist > 3.2) {
        this.moveToward(e, e.lastKnown, 3.6 * sup.move, dt);
        e.tactic = 'ADVANCING';
        e.scanTimer = 0;
        return;
      }
      e.tactic = 'SEARCHING';
      // Reached the last known spot: scan, then widen the search as suspicious.
      e.scanTimer += dt;
      const sweep = e.scanYaw + Math.sin(time * 1.6 + e.scanPhase) * 0.85;
      e.yaw = turnYaw(e.yaw, sweep, dt, 2.6);
      if (e.scanTimer > 4.5) {
        const around = this.world.nav.randomPointNear(e.lastKnown, 8) ?? { ...e.post };
        e.state = 'suspicious';
        e.awareness = 0.55;
        e.investigate = around;
        e.scanTimer = 0;
        e.coverPos = null;
        e.inCover = false;
        e.path = [];
        e.repathTimer = 0;
      }
      return;
    }

    if (e.lastKnown) {
      const around = this.world.nav.randomPointNear(e.lastKnown, 7) ?? { ...e.post };
      e.state = 'suspicious';
      e.awareness = 0.55;
      e.investigate = around;
      e.scanTimer = 0;
      e.coverPos = null;
      e.inCover = false;
      e.path = [];
      e.repathTimer = 0;
    } else {
      e.state = 'suspicious';
      e.awareness = 0.45;
      e.investigate = null;
      e.scanTimer = 0;
      e.coverPos = null;
      e.inCover = false;
      e.scanYaw = e.yaw;
    }
  }


  // -------------------------------------------------------------------------
  // Fireteam tactics: bounding overwatch with flanking bounds
  // -------------------------------------------------------------------------

  /** Tracks the freshest team-level contact and drives both fireteam plans. */
  private updateFireteams(dt: number): void {
    // One-hop relay: freshly alerted troops pass the contact to their neighbours.
    for (const u of this.units) {
      if (!u.alive || !u.relayPending) continue;
      u.relayPending = false;
      const spot = this.teamContact ?? u.lastKnown;
      if (spot && u.state === 'alerted') this.shareContact(u.id, spot, 15, 1);
    }

    let anyAlerted = false;
    let best: EnemyUnit | null = null;
    let freshAge = Infinity;
    for (const u of this.units) {
      if (!u.alive || u.state !== 'alerted') continue;
      anyAlerted = true;
      if (!u.lastKnown) continue;
      if (u.lastSeen < freshAge) {
        freshAge = u.lastSeen;
        best = u;
      }
    }

    if (best && best.lastKnown && best.lastSeen < 0.5) {
      this.teamContact = { ...best.lastKnown };
      this.contactAge = best.lastSeen;
    } else if (anyAlerted && this.teamContact) {
      this.contactAge = Math.min(this.contactAge + dt, 99);
    } else {
      this.contactAge = 999;
    }

    if (!anyAlerted || this.contactAge > 12 || !this.teamContact) {
      if (this.plansActive) {
        for (const id of FIRETEAMS) {
          const p = this.plans[id];
          p.active = false;
          p.goal = null;
          p.phaseTimer = 0;
        }
        for (const u of this.units) {
          if (u.boundGoal) u.boundRound = -1;
          u.relayPending = false;
        }
      }
      this.plansActive = false;
      if (!anyAlerted) {
        this.teamContact = null;
        this.lastSpotterId = null;
        this.contactAge = 999;
      }
      return;
    }

    if (!this.plansActive) this.activatePlans(best);

    for (const id of FIRETEAMS) {
      const plan = this.plans[id];
      const other = this.plans[id === 'assault' ? 'overwatch' : 'assault'];
      plan.contact = { ...this.teamContact };
      plan.contactAge = this.contactAge;
      this.updatePlan(plan, other, dt);
      for (const u of this.units) {
        if (u.alive && u.element === id) u.role = plan.role;
      }
    }
  }

  /** Assigns roles on first contact: the spotting element suppresses, the other flanks. */
  private activatePlans(spotter: EnemyUnit | null): void {
    if (!this.teamContact) return;
    this.plansActive = true;
    const spot = (this.lastSpotterId ? this.units.find((u) => u.id === this.lastSpotterId && u.alive) : null) ?? spotter;
    const base: FireteamId = spot?.element ?? 'overwatch';
    const man: FireteamId = base === 'assault' ? 'overwatch' : 'assault';
    const side: 1 | -1 = Math.random() < 0.5 ? -1 : 1;
    for (const id of FIRETEAMS) {
      const p = this.plans[id];
      p.active = true;
      p.contact = { ...this.teamContact };
      p.contactAge = this.contactAge;
      p.bounds = 0;
      p.baseSide = side;
      p.flankSide = side;
      p.goal = null;
      p.phaseTimer = 0;
      p.role = id === base ? 'overwatch' : 'maneuver';
    }
    this.plans[man].phaseTimer = 9.5 + Math.random() * 2.5;

    // Both fireteams must be in the fight: if one element has nobody alerted yet,
    // its nearest soldier to the contact hears the radio call.
    for (const id of FIRETEAMS) {
      if (this.units.some((u) => u.alive && u.element === id && u.state === 'alerted')) continue;
      let nearest: EnemyUnit | null = null;
      let nearestDist = Infinity;
      for (const u of this.units) {
        if (!u.alive || u.element !== id || u.state === 'alerted') continue;
        const d = Math.hypot(u.feet.x - this.teamContact.x, u.feet.z - this.teamContact.z);
        if (d < nearestDist) {
          nearestDist = d;
          nearest = u;
        }
      }
      if (nearest) {
        nearest.state = 'alerted';
        nearest.awareness = 1;
        nearest.lastKnown = { ...this.teamContact };
        nearest.lastSeen = 0.7;
        nearest.targetId = null;
        nearest.investigate = null;
        nearest.relayPending = false;
      }
    }

    for (const u of this.units) {
      if (!u.alive) continue;
      u.role = this.plans[u.element].role;
      u.boundGoal = null;
      u.boundRound = -1;
      u.tactic = '';
      u.relayPending = false;
      u.coverPos = null;
      u.inCover = false;
      u.coverTimer = 0;
      u.path = [];
      u.repathTimer = 0;
      u.burstLeft = 0;
    }
    this.lastSpotterId = null;
  }

  /** Flank/advance objective for the maneuvering element: a cover point off the contact's shoulder. */
  private computeFlankGoal(plan: FireteamPlan, contact: Vector3Like): Vector3Like {
    const members = this.units.filter((u) => u.alive && u.element === plan.id && u.state === 'alerted');
    let cx = 0;
    let cz = 0;
    for (const m of members) {
      cx += m.feet.x;
      cz += m.feet.z;
    }
    if (members.length > 0) {
      cx /= members.length;
      cz /= members.length;
    } else {
      cx = contact.x;
      cz = contact.z + 14;
    }
    const dx = contact.x - cx;
    const dz = contact.z - cz;
    const dist = Math.hypot(dx, dz);
    let ux = 0;
    let uz = 1;
    if (dist > 0.1) {
      ux = dx / dist;
      uz = dz / dist;
    }
    // Zig-zag flank: bounds alternate sides while the stand-off distance closes.
    const side = plan.bounds % 2 === 0 ? plan.flankSide : -plan.flankSide;
    const baseAngle = Math.atan2(uz, ux);
    const theta = baseAngle + side * (0.72 + Math.min(plan.bounds, 3) * 0.14);
    const reach = plan.bounds === 0 ? clamp(dist * 0.95, 11, 21) : clamp(dist * 0.5, 5.5, 13);
    let gx = contact.x + Math.cos(theta) * reach;
    let gz = contact.z + Math.sin(theta) * reach;
    gx = clamp(gx, -46, 46);
    gz = clamp(gz, -38, 62);
    const raw = { x: gx, y: this.world.heightAt(gx, gz), z: gz };
    const snapped = this.world.nav.nearestWalkable(raw, 10) ?? raw;
    const cover = this.world.nav.findCover(snapped, contact, 9);
    return cover ?? snapped;
  }

  /** Swaps roles when the bounding element is set or its timer runs out. */
  private updatePlan(plan: FireteamPlan, other: FireteamPlan, dt: number): void {
    if (plan.role !== 'maneuver') return;
    plan.phaseTimer -= dt;
    const members = this.units.filter((u) => u.alive && u.element === plan.id && u.state === 'alerted');
    if (members.length === 0) {
      plan.phaseTimer = 0;
      return;
    }
    const contact = plan.contact ?? this.teamContact;
    if (!plan.goal && contact) {
      plan.goal = this.computeFlankGoal(plan, contact);
      for (const m of members) {
        if (m.boundGoal) m.boundRound = -1;
      }
    }

    let arrived = 0;
    for (const m of members) {
      // Downed members (two leg hits) cannot bound; do not let them stall the team's bound timer.
      if (m.legHits >= 2 || (m.inCover && m.boundRound === plan.bounds && m.boundGoal && Math.hypot(m.feet.x - m.boundGoal.x, m.feet.z - m.boundGoal.z) < 1.6)) {
        arrived++;
      }
    }
    const allArrived = arrived >= members.length;
    const timedOut = plan.phaseTimer <= 0;
    if (!allArrived && !timedOut) return;

    const otherAlive = this.units.filter((u) => u.alive && u.element === other.id && u.state === 'alerted').length;
    if (otherAlive === 0) {
      // No partner element left to bound: keep flanking with a fresh objective.
      plan.phaseTimer = 6;
      plan.bounds += 1;
      plan.goal = null;
      for (const m of members) m.boundRound = -1;
      return;
    }

    const oldBounds = plan.bounds;
    plan.role = 'overwatch';
    plan.phaseTimer = 0;
    plan.goal = null;

    other.role = 'maneuver';
    other.baseSide = plan.baseSide;
    other.flankSide = timedOut && !allArrived ? ((plan.flankSide * -1) as 1 | -1) : plan.flankSide;
    other.bounds = allArrived ? oldBounds + 1 : oldBounds;
    other.goal = null;
    other.phaseTimer = 9 + Math.random() * 2.5;

    for (const u of this.units) {
      if (!u.alive || u.element !== other.id) continue;
      u.boundGoal = null;
      u.boundRound = -1;
      u.coverPos = null;
      u.inCover = false;
      u.coverTimer = 0;
      u.path = [];
      u.pathIndex = 0;
      u.repathTimer = 0;
      u.burstLeft = 0;
    }
  }

  /** Personal bound goal: cover near the element objective, spread around it. */
  private memberBoundGoal(e: EnemyUnit, plan: FireteamPlan, contact: Vector3Like | null): Vector3Like {
    const contactPos = contact ?? e.lastKnown ?? e.post;
    const center = plan.goal ?? { x: contactPos.x, y: contactPos.y, z: contactPos.z + 10 };
    const peers = this.units.filter((u) => u.alive && u.element === plan.id && u.state === 'alerted');
    const idx = Math.max(0, peers.indexOf(e));
    const ang = (idx / Math.max(1, peers.length)) * Math.PI * 2 + 0.6 + plan.bounds * 1.1;
    const rawX = center.x + Math.cos(ang) * 3.0;
    const rawZ = center.z + Math.sin(ang) * 3.0;
    const raw = { x: rawX, y: this.world.heightAt(rawX, rawZ), z: rawZ };
    const cover = this.world.nav.findCover(raw, contactPos, 7.5);
    if (cover) return cover;
    return this.world.nav.nearestWalkable(raw, 6) ?? this.world.nav.nearestWalkable(center, 6) ?? { ...center };
  }

  /** Per-unit tactical behavior while the fireteam plan is active. */
  private fireteamBehavior(
    e: EnemyUnit,
    plan: FireteamPlan,
    _other: FireteamPlan,
    dt: number,
    target: CombatTarget | null,
    targetChest: Vector3Like | null,
  ): void {
    const contact = plan.contact ?? this.teamContact;
    if (e.reloadTimer > 0) e.reloadTimer -= dt;
    e.coverTimer -= dt;
    // Two leg hits ground the soldier: no more bounds or cover dashes, only fire from where it fell.
    if (e.legHits >= 2) {
      this.crippledFire(e, dt, target, targetChest, contact);
      return;
    }

    if (plan.role === 'maneuver') {
      // New bound round (or cover lost): plan a fresh bound inside the element objective.
      if (!e.coverPos || !e.boundGoal || e.boundRound !== plan.bounds) {
        const goal = this.memberBoundGoal(e, plan, contact);
        e.boundGoal = goal;
        e.coverPos = goal;
        e.boundRound = plan.bounds;
        e.inCover = Math.hypot(goal.x - e.feet.x, goal.z - e.feet.z) < 1.2;
        e.path = [];
        e.pathIndex = 0;
        e.repathTimer = 0;
        e.burstLeft = 0;
        if (e.inCover) {
          e.feet.x = goal.x;
          e.feet.z = goal.z;
          e.feet.y = this.world.heightAt(goal.x, goal.z);
        }
      }

      if (!e.inCover && e.coverPos) {
        const goal = e.coverPos;
        const arrived = this.moveToward(e, goal, 5.0, dt);
        if (arrived || Math.hypot(goal.x - e.feet.x, goal.z - e.feet.z) < 1.15) {
          e.feet.x = goal.x;
          e.feet.z = goal.z;
          e.feet.y = this.world.heightAt(goal.x, goal.z);
          e.inCover = true;
          e.path = [];
          e.pathIndex = 0;
          e.repathTimer = 0.35;
          e.speedNow = 0;
          if (contact) e.yaw = turnYaw(e.yaw, Math.atan2(contact.x - e.feet.x, contact.z - e.feet.z), dt, 8);
        }
        e.burstLeft = 0;
        e.tactic = 'BOUNDING';
        if (!e.inCover) return;
      }

      // On the flank: fire from cover while the overwatch element prepares to move.
      if (contact) e.yaw = turnYaw(e.yaw, Math.atan2(contact.x - e.feet.x, contact.z - e.feet.z), dt, 8);
      e.speedNow = 0;
      if (target && targetChest) {
        this.tryShoot(e, dt, target, targetChest, 'flank');
        e.tactic = 'FLANK FIRE';
      } else if (contact && this.contactAge < 6) {
        this.trySuppress(e, dt, contact, 0.4);
        e.tactic = 'FLANK COVER';
      } else {
        e.tactic = 'FLANK HOLD';
      }
      return;
    }

    // --- Overwatch element: base of fire --------------------------------------
    const threatPoint = contact ?? target?.feet ?? e.lastKnown;
    if (!e.coverPos && e.coverTimer <= 0) {
      const threat = target?.feet ?? threatPoint;
      if (threat) {
        const cover = this.world.nav.findCover(e.feet, threat, 12);
        if (cover) {
          e.coverPos = cover;
          e.inCover = Math.hypot(cover.x - e.feet.x, cover.z - e.feet.z) < 1.2;
          e.path = [];
          e.pathIndex = 0;
          e.repathTimer = 0;
        } else {
          e.coverTimer = 1.2;
        }
      }
    }

    if (e.coverPos && !e.inCover) {
      const arrived = this.moveToward(e, e.coverPos, 4.4, dt);
      if (arrived || Math.hypot(e.coverPos.x - e.feet.x, e.coverPos.z - e.feet.z) < 1.15) {
        e.feet.x = e.coverPos.x;
        e.feet.z = e.coverPos.z;
        e.feet.y = this.world.heightAt(e.feet.x, e.feet.z);
        e.inCover = true;
        e.path = [];
        e.pathIndex = 0;
        e.repathTimer = 0.35;
        e.speedNow = 0;
        e.coverTimer = 3 + Math.random() * 2;
      }
      e.burstLeft = 0;
      e.tactic = 'TAKING COVER';
      return;
    }

    e.speedNow = 0;
    e.inCover = Boolean(e.coverPos);
    const holdPoint = target?.feet ?? threatPoint;
    if (holdPoint) e.yaw = turnYaw(e.yaw, Math.atan2(holdPoint.x - e.feet.x, holdPoint.z - e.feet.z), dt, 9);
    if (target && targetChest) {
      this.tryShoot(e, dt, target, targetChest, 'overwatch');
      e.tactic = 'SUPPRESSING';
    } else if (contact && this.contactAge < 6) {
      this.trySuppress(e, dt, contact, 1.0);
      e.tactic = 'BASE OF FIRE';
    } else {
      e.tactic = 'COVERING';
    }

    // Reposition when the contact moves out of sight.
    if (e.coverTimer <= 0 && contact) {
      e.coverTimer = 4 + Math.random() * 2.5;
      const eye = this.eyeOf(e);
      const chest = { x: contact.x, y: contact.y + 1.1, z: contact.z };
      if (!this.world.perception.hasLineOfSight(eye, chest)) {
        const alt = this.world.nav.findCover(e.feet, contact, 10);
        if (alt && Math.hypot(alt.x - e.feet.x, alt.z - e.feet.z) > 1.2) {
          e.coverPos = alt;
          e.inCover = false;
          e.path = [];
          e.repathTimer = 0;
        }
      }
    }
  }

  /** Crippled hostile: cannot move, stays low and keeps firing from where it fell. */
  private crippledFire(
    e: EnemyUnit,
    dt: number,
    target: CombatTarget | null,
    targetChest: Vector3Like | null,
    contact: Vector3Like | null,
  ): void {
    e.speedNow = 0;
    e.inCover = false;
    e.coverPos = null;
    e.path = [];
    const aimAt = contact ?? target?.feet ?? e.lastKnown;
    if (aimAt) e.yaw = turnYaw(e.yaw, Math.atan2(aimAt.x - e.feet.x, aimAt.z - e.feet.z), dt, 8);
    if (target && targetChest) {
      this.tryShoot(e, dt, target, targetChest);
      e.tactic = 'DOWN - FIRING';
    } else if (contact && this.contactAge < 6) {
      this.trySuppress(e, dt, contact, 1.0);
      e.tactic = 'DOWN';
    } else {
      e.tactic = 'DOWN';
    }
  }

  /** Area-suppression bursts aimed at the last known contact; no damage is applied. */
  private trySuppress(e: EnemyUnit, dt: number, point: Vector3Like, spreadMul: number): void {
    if (e.reloadTimer > 0) return;
    e.fireTimer -= dt;
    const aimPoint = { x: point.x, y: point.y + 1.05, z: point.z };
    const eye = this.eyeOf(e);
    if (e.burstLeft <= 0) {
      if (e.fireTimer > 0) return;
      if (!this.world.perception.hasLineOfSight(eye, aimPoint)) return;
      e.burstLeft = 3 + Math.floor(Math.random() * 3);
      e.fireTimer = 0.05;
      return;
    }
    if (e.fireTimer > 0) return;
    const muzzle = this.muzzleOf(e);
    if (!this.world.perception.hasLineOfSight(muzzle, aimPoint)) {
      e.burstLeft = 0;
      return;
    }
    e.burstLeft--;
    e.fireTimer = e.burstLeft > 0 ? 0.1 + Math.random() * 0.035 : 0.7 + Math.random() * 0.7;
    e.roundsLeft--;
    if (e.roundsLeft <= 0) {
      e.roundsLeft = 30;
      e.reloadTimer = 2.3;
      e.burstLeft = 0;
    }
    const aim: Vector3Like = {
      x: aimPoint.x + (Math.random() - 0.5) * 3.2 * spreadMul,
      y: aimPoint.y + (Math.random() * 1.2 - 0.3) * spreadMul,
      z: aimPoint.z + (Math.random() - 0.5) * 3.2 * spreadMul,
    };
    this.pendingEvents.push({ type: 'shot', enemyId: e.id, from: muzzle, to: aim, hit: false, targetId: '' });
  }

  private tryShoot(e: EnemyUnit, dt: number, target: CombatTarget, targetChest: Vector3Like, mode: 'standard' | 'overwatch' | 'flank' = 'standard'): void {
    if (e.reloadTimer > 0) {
      e.reloadTimer -= dt;
      return;
    }
    e.fireTimer -= dt;

    const eye = this.eyeOf(e);
    if (e.burstLeft <= 0) {
      if (e.fireTimer > 0) return;
      // Only start a burst with a clear line of fire to the target.
      if (!this.world.perception.hasLineOfSight(eye, targetChest)) return;
      const burst = mode === 'overwatch' ? 4 + Math.floor(Math.random() * 3) : mode === 'flank' ? 3 + Math.floor(Math.random() * 2) : 2 + Math.floor(Math.random() * 3);
      e.burstLeft = burst;
      e.fireTimer = 0.05;
      return;
    }

    if (e.fireTimer > 0) return;
    const muzzle = this.muzzleOf(e);
    const shotOrigin = { x: muzzle.x, y: muzzle.y, z: muzzle.z };
    if (!this.world.perception.hasLineOfSight(shotOrigin, targetChest)) {
      e.burstLeft = 0;
      return;
    }

    e.burstLeft--;
    // Pause between bursts so a whole alerted garrison cannot chain-fire nonstop.
    e.fireTimer = e.burstLeft > 0 ? 0.1 + Math.random() * 0.035 : mode === 'overwatch' ? 0.42 + Math.random() * 0.38 : 0.6 + Math.random() * 0.65;
    e.roundsLeft--;
    if (e.roundsLeft <= 0) {
      e.roundsLeft = 30;
      e.reloadTimer = 2.3 * this.suppressionQuery(e.id).reload;
      e.burstLeft = 0;
    }

    const dist = Math.hypot(target.feet.x - e.feet.x, target.feet.z - e.feet.z);
    let hitChance = 0.42 * clamp(1 - dist / 64, 0, 1);
    // Suppressed shooters aim worse and expose themselves less.
    hitChance *= this.suppressionQuery(e.id).aim;
    if (target.id === 'player') {
      if (target.stance === 'prone') hitChance *= 0.62;
      else if (target.stance === 'crouch') hitChance *= 0.82;
      if (target.sprinting) hitChance *= 0.62;
      else if (target.speed > 1.2) hitChance *= 0.8;
    }
    if (e.speedNow > 0.5) hitChance *= 0.5;
    if (e.inCover) hitChance *= 0.85;
    // Overwatch lays down volume; flankers get a small angle advantage.
    if (mode === 'overwatch') hitChance *= 0.52;
    else if (mode === 'flank') hitChance *= 0.8;
    hitChance = clamp(hitChance, 0, 0.5);

    const hit = Math.random() < hitChance;
    const aim: Vector3Like = hit
      ? { x: targetChest.x, y: targetChest.y + Math.random() * 0.45, z: targetChest.z }
      : {
          x: targetChest.x + (Math.random() - 0.5) * 2.8,
          y: targetChest.y + (Math.random() * 1.2 - 0.2),
          z: targetChest.z + (Math.random() - 0.5) * 2.8,
        };

    this.pendingEvents.push({
      type: 'shot',
      enemyId: e.id,
      from: muzzle,
      to: aim,
      hit,
      targetId: target.id,
    });
    if (hit) {
      this.pendingEvents.push({
        type: 'damage',
        targetId: target.id,
        team: target.team,
        amount: 6.5 + Math.random() * 4.5,
        enemyId: e.id,
      });
    }
  }

  // -------------------------------------------------------------------------
  // Movement, animation, separation
  // -------------------------------------------------------------------------

  private moveToward(e: EnemyUnit, goal: Vector3Like, speed: number, dt: number): boolean {
    e.repathTimer -= dt;
    // Leg wounds slow every move: bounds, cover dashes, searches and follow-up pushes.
    speed *= this.mobilityOf(e);
    e.speedNow = speed;

    const goalMoved = !Number.isFinite(e.pathGoalX) || Math.hypot(goal.x - e.pathGoalX, goal.z - e.pathGoalZ) > 1.2;
    if (e.path.length === 0 || e.pathIndex >= e.path.length || e.repathTimer <= 0 || goalMoved) {
      e.path = this.world.nav.findPath(e.feet, goal);
      e.pathIndex = 0;
      e.pathGoalX = goal.x;
      e.pathGoalZ = goal.z;
      e.repathTimer = e.path.length > 0 ? 1.3 : 0.4;
    }

    if (e.path.length === 0 || e.pathIndex >= e.path.length) {
      e.speedNow = 0;
      return Math.hypot(goal.x - e.feet.x, goal.z - e.feet.z) < 1.5;
    }

    const step = advanceAlongPath(e.feet, e.path, e.pathIndex, speed, dt, this.world.heightAt, 0.45);
    e.pathIndex = step.index;
    if (step.moved) {
      e.yaw = turnYaw(e.yaw, Math.atan2(step.dx, step.dz), dt, 7);
    } else {
      e.speedNow = 0;
    }
    if (step.arrived) {
      e.path = [];
      e.pathIndex = 0;
      e.repathTimer = 0.35;
      e.speedNow = 0;
      return true;
    }
    return false;
  }

  private applyModelPose(e: EnemyUnit): void {
    e.model.group.position.set(e.feet.x, e.feet.y, e.feet.z);
    e.model.group.rotation.y = e.yaw;
  }

  private updateAnimation(e: EnemyUnit, dt: number): void {
    this.applyModelPose(e);
    if (e.staggerTimer > 0) e.staggerTimer = Math.max(0, e.staggerTimer - dt);
    const target = e.speedNow > 0.25 ? 1 : 0;
    e.animMove += (target - e.animMove) * (1 - Math.exp(-10 * dt));
    e.walkPhase += dt * (1.6 + e.speedNow * 2.4) * (target > 0 ? 1 : 0);
    const stride = Math.sin(e.walkPhase) * 0.62 * e.animMove;
    const step = Math.abs(Math.sin(e.walkPhase)) * e.animMove;
    let swingL = stride;
    let swingR = -stride;
    let bobY = 0;
    let rollZ = 0;
    if (e.legHits === 1) {
      // Limp: the hurt leg drags, and the body dips and rolls with each step.
      swingL = stride * 0.25;
      swingR = -stride * 1.1;
      bobY = step * 0.05;
      rollZ = Math.sin(e.walkPhase) * 0.08 * e.animMove;
    } else if (e.legHits >= 2) {
      // Down on one knee: one leg folds back, one forward, and the body drops and crawls.
      swingL = 1.25 + Math.sin(e.walkPhase) * 0.18 * e.animMove;
      swingR = -1.15 - Math.sin(e.walkPhase) * 0.18 * e.animMove;
      bobY = -0.43 + step * 0.025;
      rollZ = 0.07;
    }
    e.model.legL.rotation.x = swingL;
    e.model.legR.rotation.x = swingR;
    e.model.group.position.y = e.feet.y + bobY;
    e.model.group.rotation.z = rollZ;
    // Flinch from a surviving hit: lean back briefly, then recover.
    e.model.group.rotation.x = e.staggerTimer > 0 ? -0.24 * (e.staggerTimer / STAGGER_TIME) : 0;

    const marker = e.model.marker;
    if (marker) {
      const show = e.state === 'alerted';
      marker.visible = show;
      if (show) marker.position.y = 2.18 + Math.sin(this.clock * 3 + e.scanPhase) * 0.04;
    }
  }

  private updateDeath(e: EnemyUnit, dt: number): void {
    e.deathT = Math.min(e.deathT + dt, 0.6);
    const k = Math.min(1, e.deathT / 0.42);
    const eased = k * k * (3 - 2 * k);
    const group = e.model.group;
    // A hostile killed on one knee sinks from the kneel height into the ground instead of popping up.
    const kneelDrop = e.legHits >= 2 ? -0.43 : 0;
    group.position.set(e.feet.x, e.feet.y + kneelDrop * (1 - eased) + 0.05 * eased, e.feet.z);
    group.rotation.x = 0;
    group.rotation.y = e.yaw;
    group.rotation.z = e.fallSide * 1.46 * eased;
    e.model.legL.rotation.x *= 0.9;
    e.model.legR.rotation.x *= 0.9;
    if (e.model.marker) e.model.marker.visible = false;
  }

  private separate(): void {
    const alive = this.units.filter((u) => u.alive);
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
