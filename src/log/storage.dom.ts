// 24-hour device-local Bedside_Log_Store (Spec 3, Requirement 5; clinical-context.md section 6, tech.md).
// Persists entries strictly in localStorage on this device, prunes entries older than 24 hours on load and every hour,
// and never transmits anything over the network (NEV-5, NEV-6).

import {
  deserializeLog,
  MAX_LOG_AGE_MS,
  pruneExpired,
  serializeLog,
  type LogEntry,
  type SessionLog,
} from './log.ts';

export const BEDSIDE_LOG_STORAGE_KEY = 'planchette.log.v1';
export const HOURLY_PRUNE_MS = 60 * 60 * 1000;

export type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

export type BedsideLogStore = {
  /** Loads entries from device storage, purging anything older than 24 hours. */
  load(nowMs: number): readonly LogEntry[];
  /** True if the loaded entries already include non-demo patient entries from an earlier session (nurse item 12). */
  hasPriorPatientEntries(entries: readonly LogEntry[]): boolean;
  /** Saves the pruned log to device storage. Never throws if storage is unavailable/full. */
  save(log: SessionLog, nowMs: number): void;
  /** Empties device storage completely (Clear log control). */
  clear(): void;
  /** Starts an hourly prune callback; returns a stop function. */
  startHourlyPrune(onPrune: () => void): () => void;
};

export function browserLocalStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function createBedsideLogStore(storage: StorageLike | null = browserLocalStorage()): BedsideLogStore {
  return {
    load(nowMs: number): readonly LogEntry[] {
      if (storage === null) return [];
      try {
        const raw = storage.getItem(BEDSIDE_LOG_STORAGE_KEY);
        const entries = deserializeLog(raw, nowMs, MAX_LOG_AGE_MS);
        // Write back pruned list so expired entries are immediately removed from disk.
        if (raw !== null) {
          if (entries.length === 0) storage.removeItem(BEDSIDE_LOG_STORAGE_KEY);
          else storage.setItem(BEDSIDE_LOG_STORAGE_KEY, serializeLog({ entries, source: null }));
        }
        return entries;
      } catch {
        return [];
      }
    },

    hasPriorPatientEntries(entries: readonly LogEntry[]): boolean {
      return entries.some((entry) => !entry.demo);
    },

    save(log: SessionLog, nowMs: number): void {
      if (storage === null) return;
      try {
        const pruned = pruneExpired(log, nowMs, MAX_LOG_AGE_MS);
        if (pruned.entries.length === 0) {
          storage.removeItem(BEDSIDE_LOG_STORAGE_KEY);
        } else {
          storage.setItem(BEDSIDE_LOG_STORAGE_KEY, serializeLog(pruned));
        }
      } catch {
        // Storage quota or private mode must never block bedside communication.
      }
    },

    clear(): void {
      if (storage === null) return;
      try {
        storage.removeItem(BEDSIDE_LOG_STORAGE_KEY);
      } catch {
        // Ignore storage errors.
      }
    },

    startHourlyPrune(onPrune: () => void): () => void {
      if (typeof window === 'undefined') return () => undefined;
      const handle = window.setInterval(onPrune, HOURLY_PRUNE_MS);
      return () => window.clearInterval(handle);
    },
  };
}
