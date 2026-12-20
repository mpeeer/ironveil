import * as THREE from 'three';
import type { Vector3Like } from '../types';

export type AirSupportPhase = 'idle' | 'ready' | 'inbound' | 'strafe' | 'egress';

export type AirSupportEvent =
  | { type: 'inbound'; callsign: string; target: Vector3Like }
  | { type: 'round'; from: Vector3Like; to: Vector3Like }
  | { type: 'impact'; position: Vector3Like; index: number }
  | { type: 'complete'; callsign: string };

export interface AirSupportStatus {
  callsign: string;
  sortiesLeft: number;
  maxSorties: number;
  cooldown: number;
  cooldownTotal: number;
  busy: boolean;
  phase: AirSupportPhase;
  /** 0..1 progress of the current attack run, 0 when idle. */
  progress: number;
  target: Vector3Like | null;
}

export type AirSupportRequestResult =
  | { ok: true }
  | { ok: false; reason: 'busy' | 'empty' | 'cooldown' | 'too-close' | 'too-far' };

export const AIR_SUPPORT_CALLSIGN = 'VIPER 1';
const MAX_SORTIES = 2;
const COOLDOWN_SECONDS = 36;
const RUN_START = -140;
const RUN_END = 150;
const SPEED = 64;
const MIN_RANGE = 22;
const MAX_RANGE = 165;
const STRAFE_OFFSETS = [-24, -18, -12, -6, 0, 6, 12, 18, 24, 30];
const STRAFE_END = 30;

// Fixed south-southwest to north-northeast run so the jet crosses the valley
// and stays clear of the playable ridge line.
const ATTACK_DIR = { x: 0.42, z: -0.9075 };
const ATTACK_LEN = Math.hypot(ATTACK_DIR.x, ATTACK_DIR.z);
const DIR_X = ATTACK_DIR.x / ATTACK_LEN;
const DIR_Z = ATTACK_DIR.z / ATTACK_LEN;

function jetBox(
  parent: THREE.Object3D,
  material: THREE.Material,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  parent.add(mesh);
  return mesh;
}

/**
 * Off-map close air support: two low-poly attack jet gun runs per operation.
 * The controller owns the jet model and emits events; main.ts applies damage
 * and audio so the system stays independent from health, HUD and physics.
 *
 * The jet model uses local +Z as its nose, matching THREE.Object3D.lookAt.
 */
export class AirSupportSystem {
  private readonly jet: THREE.Group;
  private readonly events: AirSupportEvent[] = [];
  private readonly heightAt: (x: number, z: number) => number;
  /** Optional target tracker: nudges the aim onto a moving vehicle during the run. */
  private readonly trackTarget: ((target: Vector3Like) => { x: number; z: number } | null) | null;

  private phase: AirSupportPhase = 'ready';
  private sortiesLeft = MAX_SORTIES;
  private cooldown = 0;
  private along = RUN_START;
  private nextShot = 0;
  private target: Vector3Like | null = null;
  /** True when the requested point was on or next to a vehicle, so the run follows it. */
  private tracking = false;

  constructor(
    scene: THREE.Scene,
    heightAt: (x: number, z: number) => number,
    trackTarget: ((target: Vector3Like) => { x: number; z: number } | null) | null = null,
  ) {
    this.heightAt = heightAt;
    this.trackTarget = trackTarget;
    this.jet = this.buildJet();
    this.jet.name = 'air-support-jet';
    this.jet.visible = false;
    scene.add(this.jet);
  }

  private buildJet(): THREE.Group {
    const group = new THREE.Group();
    const std = (color: number, roughness = 0.66, metalness = 0.2): THREE.MeshStandardMaterial =>
      new THREE.MeshStandardMaterial({ color, roughness, metalness, flatShading: true });
    const hull = std(0x6b766d, 0.62, 0.24);
    const hullDark = std(0x3d4743, 0.68, 0.2);
    const belly = std(0x515950, 0.7, 0.18);
    const canopy = std(0x1b323b, 0.25, 0.55);
    const accent = std(0xe1a03f, 0.7, 0.15);
    const burner = new THREE.MeshBasicMaterial({ color: 0xffb24d, toneMapped: false });

    // Fuselage, nose and canopy run along +Z.
    jetBox(group, hull, 1.12, 0.7, 5.1, 0, 0.05, -0.05);
    jetBox(group, belly, 0.9, 0.28, 4.0, 0, -0.34, 0.1);
    const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.56, 1.55, 5, 1), hull);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 0.05, 3.22);
    group.add(nose);
    jetBox(group, canopy, 0.66, 0.36, 1.38, 0, 0.48, 1.12, -0.1);
    jetBox(group, hullDark, 0.72, 0.1, 0.28, 0, 0.56, 0.42);
    jetBox(group, hullDark, 0.18, 0.7, 0.18, 0, 0.38, 1.92);

    // Engine intakes and twin exhausts.
    for (const side of [-1, 1]) {
      jetBox(group, hullDark, 0.34, 0.46, 2.0, side * 0.68, -0.08, 0.15);
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.36, 0.95, 6, 1), hullDark);
      nozzle.rotation.x = Math.PI / 2;
      nozzle.position.set(side * 0.36, -0.05, -2.92);
      group.add(nozzle);
      const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 6), burner);
      glow.rotation.x = Math.PI / 2;
      glow.position.set(side * 0.36, -0.05, -3.42);
      group.add(glow);
    }

    // Swept wings, tailplane and twin fins.
    for (const side of [-1, 1]) {
      jetBox(group, hull, 3.85, 0.14, 1.62, side * 1.86, 0.08, -0.5, 0, side * 0.44, 0);
      jetBox(group, accent, 0.42, 0.16, 0.5, side * 3.12, 0.1, -0.12, 0, side * 0.44, 0);
      jetBox(group, hullDark, 1.45, 0.1, 0.82, side * 0.9, 0.12, -2.5, 0, side * 0.36, 0);
      jetBox(group, hull, 0.1, 1.05, 1.02, side * 0.44, 0.62, -2.4, 0.2, 0, -side * 0.18);
      jetBox(group, accent, 0.11, 0.26, 0.3, side * 0.5, 0.98, -2.55, 0.2, 0, -side * 0.18);
    }

    // Under-nose cannon and a low-poly sensor pod.
    jetBox(group, hullDark, 0.2, 0.16, 0.7, 0, -0.42, 1.85);
    jetBox(group, hullDark, 0.3, 0.22, 0.42, 0, -0.46, 0.95);

    return group;
  }

  getStatus(): AirSupportStatus {
    const busy = this.target !== null;
    const total = RUN_END - RUN_START;
    return {
      callsign: AIR_SUPPORT_CALLSIGN,
      sortiesLeft: this.sortiesLeft,
      maxSorties: MAX_SORTIES,
      cooldown: Math.max(0, this.cooldown),
      cooldownTotal: COOLDOWN_SECONDS,
      busy,
      phase: this.phase,
      progress: busy ? Math.min(1, Math.max(0, (this.along - RUN_START) / total)) : 0,
      target: this.target ? { ...this.target } : null,
    };
  }

  /** Queues a gun run. The map cursor provides the target point. */
  request(target: Vector3Like, playerFeet: Vector3Like): AirSupportRequestResult {
    if (this.target !== null) return { ok: false, reason: 'busy' };
    if (this.sortiesLeft <= 0) return { ok: false, reason: 'empty' };
    if (this.cooldown > 0) return { ok: false, reason: 'cooldown' };

    const dist = Math.hypot(target.x - playerFeet.x, target.z - playerFeet.z);
    if (dist < MIN_RANGE) return { ok: false, reason: 'too-close' };
    if (dist > MAX_RANGE) return { ok: false, reason: 'too-far' };

    const snapped: Vector3Like = { x: target.x, y: this.heightAt(target.x, target.z), z: target.z };
    // Only follow a vehicle when the player actually tasked a point on or beside it.
    const firstTrack = this.trackTarget ? this.trackTarget({ ...snapped }) : null;
    this.tracking = firstTrack !== null && Math.hypot(firstTrack.x - snapped.x, firstTrack.z - snapped.z) <= 11.5;
    this.target = snapped;
    this.sortiesLeft--;
    this.cooldown = COOLDOWN_SECONDS;
    this.along = RUN_START;
    this.nextShot = 0;
    this.phase = 'inbound';
    this.jet.visible = true;
    this.placeJet();
    this.events.push({ type: 'inbound', callsign: AIR_SUPPORT_CALLSIGN, target: { ...snapped } });
    return { ok: true };
  }

  /** Advances the attack run. Returns one frame of events for main.ts. */
  update(dt: number): AirSupportEvent[] {
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);

    if (this.target) {
      this.along = Math.min(RUN_END, this.along + SPEED * dt);

      // Keep the aim point on a moving vehicle until the last round leaves the cannon.
      if (this.trackTarget && this.tracking && this.along <= STRAFE_END) {
        const tracked = this.trackTarget({ ...this.target });
        if (tracked) {
          this.target = { x: tracked.x, y: this.heightAt(tracked.x, tracked.z), z: tracked.z };
        }
      }
      this.placeJet();

      if (this.along < STRAFE_OFFSETS[0]) {
        this.phase = 'inbound';
      } else if (this.along <= STRAFE_END) {
        this.phase = 'strafe';
        while (this.nextShot < STRAFE_OFFSETS.length && this.along >= STRAFE_OFFSETS[this.nextShot]) {
          this.fireStrafeRound(this.nextShot);
          this.nextShot++;
        }
      } else {
        this.phase = 'egress';
      }

      if (this.along >= RUN_END) {
        this.events.push({ type: 'complete', callsign: AIR_SUPPORT_CALLSIGN });
        this.target = null;
        this.phase = this.sortiesLeft > 0 && this.cooldown <= 0 ? 'ready' : 'idle';
        this.jet.visible = false;
      }
    } else if (this.phase !== 'idle' && this.sortiesLeft <= 0) {
      this.phase = this.cooldown > 0 ? 'idle' : 'ready';
    }

    if (this.events.length === 0) return [];
    return this.events.splice(0, this.events.length);
  }

  reset(): void {
    this.phase = 'ready';
    this.sortiesLeft = MAX_SORTIES;
    this.cooldown = 0;
    this.along = RUN_START;
    this.nextShot = 0;
    this.target = null;
    this.tracking = false;
    this.jet.visible = false;
    this.events.length = 0;
  }

  private placeJet(): void {
    const target = this.target;
    if (!target) return;
    const s = this.along;
    const climb = Math.min(1, Math.abs(s) / 150);
    const altitude = 21 + 23 * climb + (s > 0 ? climb * 4 : 0);
    const x = target.x + DIR_X * s;
    const z = target.z + DIR_Z * s;
    const y = target.y + altitude;
    this.jet.position.set(x, y, z);
    const goal = { x: x + DIR_X * 30, y: y - (s < 30 ? 6.5 : -5), z: z + DIR_Z * 30 };
    this.jet.lookAt(goal.x, goal.y, goal.z);
    this.jet.rotateZ(Math.sin(s * 0.03) * 0.16);
  }

  private fireStrafeRound(index: number): void {
    const target = this.target;
    if (!target) return;

    const spread = 4.6;
    const angle = index * 2.31 + 0.7;
    const radius = spread * (0.25 + 0.75 * ((index * 0.37 + 0.22) % 1));
    const ix = target.x + Math.cos(angle) * radius;
    const iz = target.z + Math.sin(angle) * radius;
    const impact: Vector3Like = { x: ix, y: this.heightAt(ix, iz) + 0.15, z: iz };

    const from: Vector3Like = {
      x: this.jet.position.x - DIR_X * 0.8,
      y: this.jet.position.y - 0.55,
      z: this.jet.position.z - DIR_Z * 0.8,
    };
    this.events.push({ type: 'round', from, to: { ...impact } });
    this.events.push({ type: 'impact', position: impact, index });
  }
}
