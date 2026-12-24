import * as THREE from 'three';
import { buildWeaponModel, type BuiltWeapon } from './weaponModels';
import { WeaponFx } from './weaponFx';
import {
  SKINS,
  WEAPON_SPECS,
  weaponFireModeLabel,
  type FireMode,
  type InventoryWeaponView,
  type WeaponIntent,
  type WeaponRuntime,
  type WeaponSaveState,
  type WeaponSkin,
  type WeaponSoundKind,
  type WeaponSpec,
  type WeaponUpdate,
} from './weaponSpecs';

export * from './weaponSpecs';

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smoothstep = (t: number): number => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
const easeOutCubic = (t: number): number => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

/**
 * First-person weapon system: handling rules plus a procedural animated view model.
 * Public surface matches the old system so the game loop wiring stays small.
 */
/** Muzzle flash lifetime. Longer than the largest frame step (0.05 s) so slow frames still show it. */
const MUZZLE_FLASH_TIME = 0.085;

export class WeaponSystem {
  readonly viewModel = new THREE.Group();
  runtime: WeaponRuntime[];

  private readonly models: Record<WeaponSkin, BuiltWeapon>;
  private readonly fx: WeaponFx;
  private equippedIndex = 0;

  private fireTimer = 0;
  private raiseTimer = 0;
  private raiseTotal = 0.3;
  private reloadTimer = -1;
  private reloadTotal = 1;
  private reloadCueMask = 0;
  private burstLeft = 0;
  private pressBuffer = 0;
  private bloom = 0;
  private shotsFired = 0;
  private sinceShot = 1;
  private recoilVis = 0;
  private recoilSide = 1;
  private boltKick = 0;
  private adsBlend = 0;
  private steadyBlend = 0;
  private sprintT = 0;
  private bobTime = 0;
  private bobAmount = 0;
  private swayX = 0;
  private swayY = 0;
  private landOffset = 0;
  private airTime = 0;
  private wasGrounded = true;
  private flashTimer = 0;
  private spreadDeg = 1;
  private idleT = 0;
  private spreadModifier = 1;
  private reloadModifier = 1;
  private viewAspect = 16 / 9;
  private scopedHidden = false;

  constructor(specs: WeaponSpec[] = [...WEAPON_SPECS]) {
    this.runtime = specs.map((spec) => ({
      spec,
      ammoInMag: spec.magazineSize,
      reserve: spec.reserveAmmo,
      fireModeIndex: 0,
    }));
    this.viewModel.name = 'weapon-viewmodel';
    this.models = {} as Record<WeaponSkin, BuiltWeapon>;
    for (const skin of SKINS) {
      const built = buildWeaponModel(skin);
      built.group.visible = false;
      this.viewModel.add(built.group);
      this.models[skin] = built;
    }
    this.fx = new WeaponFx(this.viewModel);
    // Soft fill light carried by the view model so the gun reads against dusk light.
    const fill = new THREE.PointLight(0xffe4c4, 0.9, 2.6, 1.5);
    fill.position.set(0.12, 0.26, 0.14);
    this.viewModel.add(fill);
    this.spreadDeg = this.equipped.spreadHip;
    this.syncModelVisibility();
  }

  get equipped(): WeaponSpec {
    return this.runtime[this.equippedIndex].spec;
  }

  get soundKind(): WeaponSoundKind {
    return this.equipped.skin;
  }

  get equippedSlot(): number {
    return this.equippedIndex + 1;
  }

  get slotCount(): number {
    return this.runtime.length;
  }

  get ammoInMag(): number {
    return this.runtime[this.equippedIndex].ammoInMag;
  }

  get reserve(): number {
    return this.runtime[this.equippedIndex].reserve;
  }

  get isReloading(): boolean {
    return this.reloadTimer >= 0;
  }

  get reloadProgress(): number {
    if (this.reloadTimer < 0) return 0;
    return clamp(1 - this.reloadTimer / this.reloadTotal, 0, 1);
  }

  get adsT(): number {
    return this.adsBlend;
  }

  get adsActive(): boolean {
    return this.adsBlend > 0.6;
  }

  get spread(): number {
    return this.spreadDeg;
  }

  /** M2 debug view: current cone-of-fire multiplier (higher = less accurate). */
  get accuracySpreadMod(): number {
    return this.spreadModifier;
  }

  /** M2 debug view: current reload time multiplier (higher = slower). */
  get reloadTimeMod(): number {
    return this.reloadModifier;
  }

  get fireMode(): string {
    const rt = this.runtime[this.equippedIndex];
    return weaponFireModeLabel(rt.spec.fireModes[rt.fireModeIndex] ?? 'auto', rt.spec);
  }

  get fireModeIndex(): number {
    return this.runtime[this.equippedIndex].fireModeIndex;
  }

  /** Labels of every mode the equipped weapon can select, in selector order. */
  get fireModeOptions(): string[] {
    const spec = this.equipped;
    return spec.fireModes.map((mode) => weaponFireModeLabel(mode, spec));
  }

  /** 0..1 steady-aim blend, used for cone of fire, sway and debug checks. */
  get steadyT(): number {
    return this.steadyBlend;
  }

  /** 0..1 blend into the sniper scope overlay. Zero for every other weapon. */
  get scopeT(): number {
    if (this.equipped.skin !== 'sniper' || this.reloadTimer >= 0) return 0;
    return smoothstep((this.adsBlend - 0.7) / 0.28);
  }

  getInventory(): InventoryWeaponView[] {
    return this.runtime.map((rt, index) => ({
      slot: index + 1,
      id: rt.spec.id,
      name: rt.spec.name,
      shortName: rt.spec.shortName,
      caliber: rt.spec.caliber,
      role: rt.spec.role ?? 'VEHICLE WEAPON',
      fireMode: weaponFireModeLabel(rt.spec.fireModes[rt.fireModeIndex] ?? 'auto', rt.spec),
      magazineSize: rt.spec.magazineSize,
      ammoInMag: rt.ammoInMag,
      reserve: rt.reserve,
      equipped: index === this.equippedIndex,
    }));
  }

  equipSlot(slot: number): boolean {
    if (!Number.isInteger(slot) || slot < 0 || slot >= this.runtime.length || slot === this.equippedIndex) {
      return false;
    }
    this.equippedIndex = slot;
    this.clearTransients();
    this.shotsFired = 0;
    this.raiseTotal = this.equipped.equipTime ?? 0.3;
    this.raiseTimer = this.raiseTotal;
    this.fireTimer = 0.06;
    this.spreadDeg = this.equipped.spreadHip;
    this.syncModelVisibility();
    return true;
  }

  setViewModelVisible(visible: boolean): void {
    this.viewModel.visible = visible;
  }

  /** Matches the view model to the camera aspect: narrow windows get a smaller, centred gun. */
  setViewportAspect(aspect: number): void {
    if (Number.isFinite(aspect) && aspect > 0.2) this.viewAspect = aspect;
  }

  muzzlePosition(): { x: number; y: number; z: number } {
    const built = this.models[this.equipped.skin];
    this.viewModel.updateWorldMatrix(true, true);
    const out = built.flash.getWorldPosition(new THREE.Vector3());
    return { x: out.x, y: out.y, z: out.z };
  }

  /** Save hook: per-slot magazine, reserve, fire mode and equipped slot. */
  getSaveState(): WeaponSaveState {
    return {
      equippedSlot: this.equippedIndex,
      slots: this.runtime.map((rt) => ({
        id: rt.spec.id,
        ammoInMag: rt.ammoInMag,
        reserve: rt.reserve,
        fireModeIndex: rt.fireModeIndex,
      })),
    };
  }

  /** Save hook: restores per-slot ammo and fire modes, clamped to valid ranges. */
  applySaveState(state: WeaponSaveState): void {
    for (const saved of state.slots) {
      const rt = this.runtime.find((item) => item.spec.id === saved.id);
      if (!rt) continue;
      const mag = Number.isFinite(saved.ammoInMag) ? Math.floor(saved.ammoInMag) : rt.spec.magazineSize;
      const reserve = Number.isFinite(saved.reserve) ? Math.floor(saved.reserve) : rt.spec.reserveAmmo;
      rt.ammoInMag = Math.min(rt.spec.magazineSize, Math.max(0, mag));
      rt.reserve = Math.max(0, reserve);
      const modes = rt.spec.fireModes.length;
      const mode = Number.isFinite(saved.fireModeIndex) ? Math.floor(saved.fireModeIndex) : 0;
      rt.fireModeIndex = ((mode % modes) + modes) % modes;
    }
    const slot = Number.isFinite(state.equippedSlot) ? Math.floor(state.equippedSlot) : 0;
    this.equippedIndex = Math.min(this.runtime.length - 1, Math.max(0, slot));
    this.clearTransients();
    this.reloadTotal = 0;
    this.raiseTimer = 0;
    this.fireTimer = 0;
    this.spreadDeg = this.equipped.spreadHip;
    this.syncModelVisibility();
  }

  /** Clears per-shot and reload transients shared by reset, weapon switch and save restore. */
  private clearTransients(): void {
    this.reloadTimer = -1;
    this.reloadCueMask = 0;
    this.burstLeft = 0;
    this.pressBuffer = 0;
    this.bloom = 0;
    this.adsBlend = 0;
    this.steadyBlend = 0;
    this.sprintT = 0;
    this.recoilVis = 0;
    this.boltKick = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.landOffset = 0;
    this.flashTimer = 0;
  }

  reset(): void {
    for (const rt of this.runtime) {
      rt.ammoInMag = rt.spec.magazineSize;
      rt.reserve = rt.spec.reserveAmmo;
      rt.fireModeIndex = 0;
    }
    this.equippedIndex = 0;
    this.clearTransients();
    this.fireTimer = 0;
    this.raiseTimer = 0;
    this.raiseTotal = 0.3;
    this.shotsFired = 0;
    this.sinceShot = 1;
    this.bobAmount = 0;
    this.airTime = 0;
    this.wasGrounded = true;
    this.spreadDeg = this.equipped.spreadHip;
    this.spreadModifier = 1;
    this.reloadModifier = 1;
    this.idleT = 0;
    this.bobTime = 0;
    this.recoilSide = 1;
    for (const skin of SKINS) {
      const built = this.models[skin];
      built.flashTimer = 0;
      built.flash.visible = false;
    }
    this.fx.reset();
    this.syncModelVisibility();
  }

  refill(): void {
    for (const rt of this.runtime) {
      rt.ammoInMag = rt.spec.magazineSize;
      rt.reserve = rt.spec.reserveAmmo;
    }
    if (this.reloadTimer >= 0) {
      this.reloadTimer = -1;
      this.reloadCueMask = 0;
    }
  }

  update(dt: number, intent: WeaponIntent): WeaponUpdate {
    this.spreadModifier = intent.spreadMod !== undefined && intent.spreadMod > 0 ? intent.spreadMod : 1;
    this.reloadModifier = intent.reloadMod !== undefined && intent.reloadMod > 0 ? intent.reloadMod : 1;
    const step = Math.max(0, Math.min(dt, 0.1));
    const result: WeaponUpdate = {
      shots: [],
      recoilPitch: 0,
      recoilYaw: 0,
      reloadStarted: false,
      reloadFinished: false,
      dryFire: false,
      switched: false,
      fireModeChanged: false,
      cues: [],
    };

    // The cooldown can go negative: the round fires on the frame the timer crosses
    // zero and the leftover carries to the next round, so the cadence matches RPM.
    this.fireTimer -= step;
    this.raiseTimer = Math.max(0, this.raiseTimer - step);
    this.flashTimer = Math.max(0, this.flashTimer - step);
    this.sinceShot += step;
    if (this.sinceShot > 0.3) this.shotsFired = 0;
    this.bloom = Math.max(0, this.bloom - step * (2.8 + this.bloom * 2.2) * (1 + 1.3 * this.steadyBlend));
    this.recoilVis *= Math.exp(-9 * step);
    this.boltKick *= Math.exp(-22 * step);
    this.landOffset *= Math.exp(-9 * step);
    this.idleT += step;

    // --- Weapon switch (before the active weapon is read, so the new gun owns this frame)
    if (
      intent.switchTo !== null &&
      intent.switchTo >= 0 &&
      intent.switchTo < this.runtime.length &&
      intent.switchTo !== this.equippedIndex
    ) {
      if (this.equipSlot(intent.switchTo)) result.switched = true;
    }

    const rt = this.runtime[this.equippedIndex];
    const spec = rt.spec;

    // --- Reload timeline and cues
    if (this.reloadTimer >= 0) {
      this.reloadTimer -= step;
      const rp = clamp(1 - this.reloadTimer / this.reloadTotal, 0, 1);
      if (!(this.reloadCueMask & 1) && rp >= 0.2) {
        this.reloadCueMask |= 1;
        result.cues.push('mag-out');
      }
      if (!(this.reloadCueMask & 2) && rp >= 0.66) {
        this.reloadCueMask |= 2;
        result.cues.push('mag-in');
      }
      if (!(this.reloadCueMask & 4) && rp >= 0.86) {
        this.reloadCueMask |= 4;
        result.cues.push('bolt');
      }
      if (this.reloadTimer <= 0) {
        this.reloadTimer = -1;
        this.reloadCueMask = 0;
        this.applyReload(rt);
        result.reloadFinished = true;
      }
    }

    // --- Fire selector
    if (intent.fireModePressed && spec.fireModes.length > 1) {
      rt.fireModeIndex = (rt.fireModeIndex + 1) % spec.fireModes.length;
      this.burstLeft = 0;
      this.pressBuffer = 0;
      this.fireTimer = Math.max(this.fireTimer, 0.14);
      result.fireModeChanged = true;
    }
    const mode = spec.fireModes[rt.fireModeIndex] ?? 'semi';

    // --- Aim down sights and sprint carry
    const canAim = intent.aimHeld && !intent.sprinting && this.reloadTimer < 0 && this.raiseTimer <= 0;
    const adsStep = step / Math.max(0.05, spec.adsTime);
    this.adsBlend = canAim ? Math.min(1, this.adsBlend + adsStep) : Math.max(0, this.adsBlend - adsStep * 1.3);
    // Steady aim: hold the steady key with aim. It fades in quickly behind the sights and drops at once.
    const steady = intent.steadyHeld === true && canAim && this.adsBlend > 0.2;
    const steadyStep = step / 0.12;
    this.steadyBlend = steady ? Math.min(1, this.steadyBlend + steadyStep) : Math.max(0, this.steadyBlend - steadyStep * 1.5);
    const sprintTarget = intent.sprinting && !canAim ? 1 : 0;
    this.sprintT += (sprintTarget - this.sprintT) * (1 - Math.exp(-step * (sprintTarget > this.sprintT ? 11 : 8)));

    // --- Reload request
    if (intent.reloadPressed && this.startReload(rt)) result.reloadStarted = true;

    // --- Trigger buffer and the cone of fire used by any round this frame
    // A fresh pull arms the shot. In burst mode pulls during a running burst are ignored,
    // so a held or mashed trigger cannot stack bursts: each burst needs a new press.
    if (intent.triggerPressed && (mode !== 'burst' || this.burstLeft === 0)) this.pressBuffer = 0.18;
    else this.pressBuffer = Math.max(0, this.pressBuffer - step);
    const triggerBusy =
      mode === 'burst'
        ? this.burstLeft > 0 || this.pressBuffer > 0
        : mode === 'auto'
          ? intent.triggerHeld || this.pressBuffer > 0
          : this.pressBuffer > 0;
    const actionReady = this.raiseTimer <= 0 && this.reloadTimer < 0 && this.sprintT < 0.45;
    // An idle, reloading, raising or sprinting weapon keeps no cooldown debt, so a
    // new trigger pull fires at once and a reload can never bank a burst of rounds.
    if ((!triggerBusy || !actionReady) && this.fireTimer < 0) this.fireTimer = 0;

    const adsEase = smoothstep(this.adsBlend);
    this.spreadDeg = this.computeSpread(spec, intent, adsEase);
    const period = 60 / Math.max(1, spec.roundsPerMinute);
    this.resolveTrigger(rt, spec, intent, result, mode, period, actionReady && this.fireTimer <= 0, actionReady);

    // Refresh the displayed cone with any bloom added by a round fired this frame.
    this.spreadDeg = this.computeSpread(spec, intent, adsEase);

    // --- Landing weight
    if (!intent.grounded) {
      this.airTime += step;
    } else {
      if (!this.wasGrounded && this.airTime > 0.12) {
        this.landOffset = -Math.min(0.06, 0.02 + this.airTime * 0.05);
      }
      this.airTime = 0;
    }
    this.wasGrounded = intent.grounded;

    this.updateViewModel(step, intent);
    return result;
  }

  /** Runs the fire-mode state machine for this frame: burst, automatic or single shot. */
  private resolveTrigger(
    rt: WeaponRuntime,
    spec: WeaponSpec,
    intent: WeaponIntent,
    result: WeaponUpdate,
    mode: FireMode,
    period: number,
    ready: boolean,
    actionReady: boolean,
  ): void {
    const fireRound = (): void => {
      this.shotsFired = Math.min(this.shotsFired, 24);
      this.fireOne(rt, spec, intent, result, period);
    };
    const emptyClick = (): void => {
      if (this.fireTimer <= 0) {
        result.dryFire = true;
        this.fireTimer += 0.22;
      }
      if (this.startReload(rt)) result.reloadStarted = true;
    };

    if (mode === 'burst') {
      if (this.burstLeft > 0) {
        if (!actionReady || intent.sprinting || rt.ammoInMag <= 0) {
          this.burstLeft = 0;
        } else {
          // A slow frame can span more than one round of the burst; catch up on the cadence.
          let guard = 0;
          while (this.burstLeft > 0 && this.fireTimer <= 0 && guard++ < 8) {
            this.burstLeft -= 1;
            fireRound();
          }
        }
      } else if (ready && this.pressBuffer > 0) {
        this.pressBuffer = 0;
        if (rt.ammoInMag > 0) {
          this.burstLeft = Math.max(0, Math.min(spec.burstCount ?? 3, rt.ammoInMag) - 1);
          fireRound();
        } else {
          emptyClick();
        }
      }
      // A held trigger after a burst empties the gun clicks and starts the reload.
      if (ready && this.burstLeft === 0 && rt.ammoInMag <= 0 && intent.triggerHeld) emptyClick();
    } else if (mode === 'auto') {
      if (ready && (intent.triggerHeld || this.pressBuffer > 0)) {
        let guard = 0;
        while (this.fireTimer <= 0 && guard++ < 8) {
          if (rt.ammoInMag > 0) {
            fireRound();
            // A click that ends between frames fires one round and stops.
            if (!intent.triggerHeld) {
              this.pressBuffer = 0;
              break;
            }
          } else {
            emptyClick();
            break;
          }
        }
      }
    } else if (ready && this.pressBuffer > 0) {
      this.pressBuffer = 0;
      if (rt.ammoInMag > 0) fireRound();
      else emptyClick();
    }
  }

  /** Cone of fire in degrees for the current stance, movement, sights and bloom. */
  private computeSpread(spec: WeaponSpec, intent: WeaponIntent, adsEase: number): number {
    const baseSpread = lerp(spec.spreadHip, spec.spreadAds, adsEase);
    const stanceMul = intent.stance === 'prone' ? 0.5 : intent.stance === 'crouch' ? 0.8 : 1;
    const speedK = clamp((intent.speed ?? (intent.moving ? 3.2 : 0)) / 4.3, 0, 1.4);
    const moveMul = intent.moving && intent.grounded ? 1 + ((spec.moveSpread ?? 1.3) - 1) * clamp(speedK, 0.25, 1.3) : 1;
    const airMul = intent.grounded ? 1 : 2.2;
    // Steady aim tightens the whole cone, most of all behind the sights.
    const steadyMul = 1 - 0.4 * this.steadyBlend * adsEase;
    return (baseSpread * stanceMul * moveMul * airMul + this.bloom * (1 - 0.3 * adsEase)) * steadyMul * this.spreadModifier;
  }

  private startReload(rt: WeaponRuntime): boolean {
    const spec = rt.spec;
    if (this.reloadTimer >= 0 || rt.ammoInMag >= spec.magazineSize || rt.reserve <= 0 || this.raiseTimer > 0) {
      return false;
    }
    this.reloadTimer = spec.reloadTime * this.reloadModifier;
    this.reloadTotal = Math.max(0.2, this.reloadTimer);
    this.reloadCueMask = 0;
    this.burstLeft = 0;
    this.pressBuffer = 0;
    return true;
  }

  private applyReload(rt: WeaponRuntime): void {
    const need = rt.spec.magazineSize - rt.ammoInMag;
    const take = Math.min(need, rt.reserve);
    rt.ammoInMag += take;
    rt.reserve -= take;
  }

  private fireOne(rt: WeaponRuntime, spec: WeaponSpec, intent: WeaponIntent, result: WeaponUpdate, period: number): void {
    rt.ammoInMag -= 1;
    this.sinceShot = 0;
    this.fireTimer += period;

    const adsEase = smoothstep(this.adsBlend);
    const stanceMul = intent.stance === 'prone' ? 0.56 : intent.stance === 'crouch' ? 0.82 : 1;
    const adsMul = 1 - 0.25 * adsEase;
    const moveMul = intent.moving ? 1.22 : 1;
    const airMul = intent.grounded ? 1 : 1.8;
    const climb = 1 + Math.min(this.shotsFired, 8) * (spec.recoilClimb ?? 0.1);
    const kick = stanceMul * adsMul * moveMul * airMul;
    const side = this.shotsFired % 2 === 0 ? 1 : -1;

    const pitchKick = spec.recoilPitch * kick * climb * (0.9 + Math.random() * 0.2);
    const yawKick = spec.recoilYaw * kick * side * (0.6 + Math.random() * 0.6);
    result.recoilPitch += pitchKick;
    result.recoilYaw += yawKick;
    this.shotsFired += 1;
    this.bloom = Math.min(spec.bloomMax ?? 1.5, this.bloom + (spec.bloomPerShot ?? 0.15));

    const spreadRad = (this.spreadDeg * Math.PI) / 180;
    result.shots.push({
      origin: intent.origin,
      direction: this.aimDirection(intent.forward, spreadRad),
      spec,
    });

    this.recoilVis = Math.min(1.25, this.recoilVis + 0.8);
    this.recoilSide = side;
    this.boltKick = 1;

    const built = this.models[spec.skin];
    this.flashTimer = MUZZLE_FLASH_TIME;
    built.flashScale = 0.85 + Math.random() * 0.5;
    built.flash.rotation.z = Math.random() * Math.PI * 2;
    // While scoped the rifle model is hidden; keep brass and smoke out of the optic.
    if (this.scopeT < 0.84) {
      this.fx.eject(built);
      this.fx.smoke(built);
    }
  }

  private aimDirection(forward: { x: number; y: number; z: number }, spreadRad: number): { x: number; y: number; z: number } {
    const f = new THREE.Vector3(forward.x, forward.y, forward.z).normalize();
    if (spreadRad <= 0.0001) return { x: f.x, y: f.y, z: f.z };
    const up = Math.abs(f.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3().crossVectors(f, up).normalize();
    const upv = new THREE.Vector3().crossVectors(right, f).normalize();
    const angle = Math.random() * Math.PI * 2;
    const radius = Math.sqrt(Math.random()) * Math.tan(spreadRad);
    const dir = f
      .clone()
      .addScaledVector(right, Math.cos(angle) * radius)
      .addScaledVector(upv, Math.sin(angle) * radius)
      .normalize();
    return { x: dir.x, y: dir.y, z: dir.z };
  }

  private syncModelVisibility(): void {
    if (this.runtime.length === 0) return;
    const active = this.equipped.skin;
    const scoped = active === 'sniper' && this.scopeT > 0.84;
    // Brass and smoke from a hip shot must not hang in the optic when the scope comes up.
    if (scoped && !this.scopedHidden) this.fx.reset();
    this.scopedHidden = scoped;
    for (const skin of SKINS) {
      const built = this.models[skin];
      const show = skin === active && !(skin === 'sniper' && scoped);
      built.group.visible = show;
      if (!show) built.flash.visible = false;
    }
  }

  private updateViewModel(dt: number, intent: WeaponIntent): void {
    const spec = this.equipped;
    const skin = spec.skin;
    const built = this.models[skin];
    const ads = smoothstep(this.adsBlend);
    const sprint = this.sprintT * (1 - ads);
    const raise = easeOutCubic(1 - this.raiseTimer / Math.max(0.01, this.raiseTotal));
    const lowered = 1 - raise;

    // Look-lag sway: the gun trails behind quick turns and settles when aiming.
    const swayScale = (1 - 0.72 * ads) * (1 - 0.85 * this.steadyBlend * ads);
    const lookX = intent.lookX ?? 0;
    const lookY = intent.lookY ?? 0;
    const tSwayX = clamp(lookX * 0.0009, -0.05, 0.05) * swayScale;
    const tSwayY = clamp(lookY * 0.0009, -0.05, 0.05) * swayScale;
    const swayK = 1 - Math.exp(-dt * 10);
    this.swayX += (tSwayX - this.swayX) * swayK;
    this.swayY += (tSwayY - this.swayY) * swayK;

    // Walk bob: measured in metres and scaled down in the sights.
    const speedK = intent.grounded ? clamp((intent.speed ?? (intent.moving ? 3.4 : 0)) / 4.3, 0, 1.35) : 0;
    this.bobAmount += (speedK - this.bobAmount) * (1 - Math.exp(-dt * 7));
    this.bobTime += dt * (2.0 + this.bobAmount * 8.4 + this.sprintT * 2.4);
    const bobMul = (1 - 0.84 * ads) * (1 - 0.35 * sprint) * (0.3 + 0.7 * this.bobAmount);
    const bobX = Math.sin(this.bobTime) * 0.0065 * bobMul;
    const bobY = (Math.abs(Math.cos(this.bobTime)) - 0.5) * -0.008 * bobMul;
    const breath = (1 - 0.6 * ads) * (1 - 0.6 * this.bobAmount) * (1 - 0.9 * this.steadyBlend * ads);
    const breathY = Math.sin(this.idleT * 1.35) * 0.0016 * breath;

    // Rig motion carries the effects (casings, smoke) with the weapon.
    this.viewModel.position.set(-this.swayX * 0.25 + bobX, -this.swayY * 0.16 + bobY * 0.6 + breathY, 0);
    this.viewModel.rotation.set(
      this.swayY * 1.1 + bobY * 1.8 + breathY * 1.4,
      this.swayX * 1.35 + bobX * 1.6,
      this.swayX * 0.75 + bobX * 1.4,
    );

    // Weapon pose: hip -> ADS -> sprint -> raise -> reload -> recoil.
    // Narrow windows have a tight horizontal view, so shrink the gun and pull it
    // toward the centre to keep the whole weapon in frame.
    const narrow = clamp((1.5 - this.viewAspect) / 0.75, 0, 1);
    const viewScale = 1 - 0.22 * narrow;
    built.group.scale.setScalar(viewScale);
    const hip = built.hip;
    const hipRot = built.hipRot;
    let px = lerp(hip[0] * (1 - 0.42 * narrow), 0, ads);
    let py = lerp(hip[1] * (1 - 0.1 * narrow), -built.sightY * viewScale, ads);
    let pz = lerp(hip[2], built.adsZ, ads);
    let rx = lerp(hipRot[0], 0, ads);
    let ry = lerp(hipRot[1], 0, ads);
    let rz = lerp(hipRot[2], 0, ads);

    const sprintAmp = skin === 'pistol' ? 0.55 : skin === 'lmg' ? 1.1 : 1;
    px -= 0.035 * sprint * sprintAmp;
    py -= 0.052 * sprint * sprintAmp;
    pz += 0.02 * sprint;
    rx -= 0.28 * sprint * sprintAmp;
    ry += 0.52 * sprint * sprintAmp;
    rz += 0.32 * sprint * sprintAmp;

    py -= lowered * (skin === 'pistol' ? 0.2 : 0.17);
    pz += lowered * 0.04;
    rx -= lowered * 0.55;
    rz += lowered * 0.22 * (skin === 'pistol' ? 0.4 : 1);

    let reloadEnv = 0;
    let rp = 0;
    if (this.reloadTimer >= 0) {
      rp = clamp(1 - this.reloadTimer / this.reloadTotal, 0, 1);
      reloadEnv = smoothstep(rp / 0.16) * (1 - smoothstep((rp - 0.84) / 0.16));
    }
    const ra = built.reloadAmp * reloadEnv;
    px -= 0.012 * ra;
    py -= 0.036 * ra;
    rz += 0.34 * ra;
    rx += -0.12 * ra;
    ry += 0.1 * ra;

    const recoil = this.recoilVis;
    pz += recoil * 0.05;
    py += recoil * 0.012;
    px += recoil * 0.012 * this.recoilSide * (1 - 0.5 * ads);
    rx += recoil * 0.075;
    rz += recoil * 0.02 * this.recoilSide;

    py += this.landOffset * (1 - 0.4 * ads);
    rx += this.landOffset * -0.9;

    built.group.position.set(px, py, pz);
    built.group.rotation.set(rx, ry, rz);

    // Magazine leaves and re-enters the well between the mag-out and mag-in cues.
    if (built.mag) {
      let drop = 0;
      if (reloadEnv > 0) {
        if (rp < 0.2) drop = 0;
        else if (rp < 0.4) drop = smoothstep((rp - 0.2) / 0.2);
        else if (rp < 0.54) drop = 1;
        else if (rp < 0.7) drop = 1 - smoothstep((rp - 0.54) / 0.16);
      }
      built.mag.position.copy(built.magBase);
      built.mag.position.y -= drop * built.magDrop;
      built.mag.position.z += drop * 0.03;
    }

    // Charging handle or slide: racks at the end of a reload and kicks with each shot.
    if (built.bolt) {
      let rack = 0;
      if (this.reloadTimer >= 0) rack = Math.sin(clamp((rp - 0.78) / 0.2, 0, 1) * Math.PI);
      built.bolt.position.copy(built.boltBase);
      built.bolt.position.z += rack * built.boltTravel + this.boltKick * built.boltTravel * 0.55;
      if (skin === 'sniper') built.bolt.rotation.z = rack * 0.55;
    }

    if (this.flashTimer > 0 && built.group.visible) {
      const k = this.flashTimer / MUZZLE_FLASH_TIME;
      built.flash.visible = true;
      built.flash.scale.setScalar(built.flashScale * (0.75 + 0.25 * k));
    } else {
      built.flash.visible = false;
    }

    this.fx.update(dt);
    this.syncModelVisibility();
  }
}
