export type InjuryState = 'healthy' | 'wounded' | 'critical' | 'dead';

export interface HealthConfig {
  maxHealth: number;
  medkits?: number;
  maxMedkits?: number;
}

const MEDKIT_HEAL = 55;

/**
 * Tracks one character's health, injury state, and carried medkits.
 * The owner listens to the return values and routes death to the mission.
 */
export class HealthSystem {
  readonly maxHealth: number;
  readonly maxMedkits: number;

  private health: number;
  private medkits: number;
  private readonly startingMedkits: number;

  constructor(config: HealthConfig = { maxHealth: 100 }) {
    this.maxHealth = config.maxHealth;
    this.maxMedkits = config.maxMedkits ?? 3;
    this.startingMedkits = Math.min(config.medkits ?? 2, this.maxMedkits);
    this.health = this.maxHealth;
    this.medkits = this.startingMedkits;
  }

  get current(): number {
    return this.health;
  }

  get fraction(): number {
    return this.maxHealth > 0 ? this.health / this.maxHealth : 0;
  }

  get medkitCount(): number {
    return this.medkits;
  }

  get state(): InjuryState {
    if (this.health <= 0) return 'dead';
    if (this.health < 25) return 'critical';
    if (this.health < 60) return 'wounded';
    return 'healthy';
  }

  /** Returns true when this damage kills the character. */
  damage(amount: number): boolean {
    if (amount <= 0 || this.health <= 0) return false;
    const wasAlive = this.health > 0;
    this.health = Math.max(0, this.health - amount);
    return wasAlive && this.health <= 0;
  }

  heal(amount: number): number {
    if (amount <= 0 || this.health <= 0) return 0;
    const before = this.health;
    this.health = Math.min(this.maxHealth, this.health + amount);
    return this.health - before;
  }

  /** Uses one medkit. Fails when empty, already at full health, or dead. */
  useMedkit(): boolean {
    if (this.medkits <= 0 || this.health <= 0 || this.health >= this.maxHealth) return false;
    this.medkits--;
    this.heal(MEDKIT_HEAL);
    return true;
  }

  addMedkits(count: number): void {
    this.medkits = Math.min(this.maxMedkits, this.medkits + Math.max(0, count));
  }

  /** Supply cache effect: full heal and a fresh medkit load. */
  resupply(): void {
    if (this.health > 0) this.health = this.maxHealth;
    this.medkits = this.maxMedkits;
  }

  reset(): void {
    this.health = this.maxHealth;
    this.medkits = this.startingMedkits;
  }

  /** Save hook: restores health and carried medkits from a save file. */
  restore(health: number, medkits: number): void {
    if (Number.isFinite(health)) this.health = Math.min(this.maxHealth, Math.max(0, health));
    if (Number.isFinite(medkits)) this.medkits = Math.min(this.maxMedkits, Math.max(0, Math.floor(medkits)));
  }
}
