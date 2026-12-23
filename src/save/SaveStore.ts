import { migrateSave, saveByteLength, type SaveData } from './SaveSchema';

export interface SaveResult {
  ok: boolean;
  bytes: number;
  error: string | null;
}

export interface SaveStoreOptions {
  storage?: Storage;
  key?: string;
  tempKey?: string;
  maxBytes?: number;
}

const DEFAULT_KEY = 'ironveil-save-v1';
const DEFAULT_TEMP_KEY = 'ironveil-save-v1-tmp';
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;

/**
 * Reads and writes the single local save slot.
 *
 * Writes go to a temporary key first, are read back, then swapped into the
 * live key. A failed or partial write therefore leaves the previous save
 * intact. Uses localStorage (docs/01: IndexedDB only after 2 MB).
 */
export class SaveStore {
  private readonly storage: Storage | null;
  private readonly key: string;
  private readonly tempKey: string;
  private readonly maxBytes: number;
  private lastError: string | null = null;

  constructor(options: SaveStoreOptions = {}) {
    this.storage = options.storage ?? resolveStorage();
    this.key = options.key ?? DEFAULT_KEY;
    this.tempKey = options.tempKey ?? DEFAULT_TEMP_KEY;
    this.maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  }

  get available(): boolean {
    return this.storage !== null;
  }

  get error(): string | null {
    return this.lastError;
  }

  hasSave(): boolean {
    if (!this.storage) return false;
    try {
      return this.storage.getItem(this.key) !== null;
    } catch {
      return false;
    }
  }

  /** Loads and migrates the save. Returns null when missing, invalid or corrupt. */
  load(): SaveData | null {
    if (!this.storage) return null;
    try {
      const raw = this.storage.getItem(this.key);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      const migrated = migrateSave(parsed);
      if (!migrated) {
        this.lastError = 'Save data is not valid for this version.';
        return null;
      }
      this.lastError = null;
      return migrated;
    } catch {
      this.lastError = 'Save data could not be read.';
      return null;
    }
  }

  /** Saves with a temp-key swap. Returns byte size and any error. */
  save(data: SaveData): SaveResult {
    if (!this.storage) return { ok: false, bytes: 0, error: 'Browser storage is not available.' };
    let json: string;
    let bytes: number;
    try {
      bytes = saveByteLength(data);
      if (bytes > this.maxBytes) {
        const error = `Save is ${bytes} bytes, above the ${this.maxBytes} byte limit.`;
        this.lastError = error;
        return { ok: false, bytes, error };
      }
      json = JSON.stringify(data);
      this.storage.setItem(this.tempKey, json);
      if (this.storage.getItem(this.tempKey) !== json) {
        throw new Error('Temp save verification failed.');
      }
      this.storage.setItem(this.key, json);
      this.storage.removeItem(this.tempKey);
      this.lastError = null;
      return { ok: true, bytes, error: null };
    } catch (error) {
      try {
        this.storage.removeItem(this.tempKey);
      } catch {
        // Storage may be fully unavailable; the old live save is untouched.
      }
      const message = error instanceof Error ? error.message : 'Save failed.';
      this.lastError = message;
      return { ok: false, bytes: 0, error: message };
    }
  }

  clear(): void {
    if (!this.storage) return;
    try {
      this.storage.removeItem(this.key);
      this.storage.removeItem(this.tempKey);
    } catch {
      // Ignore unavailable storage.
    }
  }

  /** Current serialized size in bytes (0 when there is no save). */
  sizeBytes(): number {
    if (!this.storage) return 0;
    try {
      const raw = this.storage.getItem(this.key);
      return raw ? new TextEncoder().encode(raw).length : 0;
    } catch {
      return 0;
    }
  }
}

function resolveStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}
