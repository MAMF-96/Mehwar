import { AppState } from '../types/schema';
import { INITIAL_STATE } from '../data/seed';
import { DEFAULT_CUSTOM_PRESET } from '../data/presets';
import { SEED_PENDING_ENTRIES, SEED_MOD_REQUESTS, SEED_AUDIT_LOG } from '../data/approvalsSeed';
import { DEFAULT_ADMIN_PASSWORD_HASH } from './auth';

const DB_NAME = 'mihwar_intelligence_db';
const DB_VERSION = 1;
const STORE_NAME = 'workspace';
const STATE_KEY = 'primary_state_v1';
const FALLBACK_KEY = 'mihwar_workspace_state_v1';

function ensureMigrations(state: AppState): AppState {
  let next: AppState = {
    ...state,
    activeMode: 'custom',
    customPreset: {
      ...DEFAULT_CUSTOM_PRESET,
      ...(state.customPreset || {}),
      id: 'custom',
      primaryIdentifiers: Array.isArray(state.customPreset?.primaryIdentifiers)
        ? state.customPreset.primaryIdentifiers
        : DEFAULT_CUSTOM_PRESET.primaryIdentifiers,
      customFields:
        Array.isArray(state.customPreset?.customFields) && state.customPreset.customFields.length > 0
          ? state.customPreset.customFields
          : DEFAULT_CUSTOM_PRESET.customFields,
    },
  };
  if (!Array.isArray(next.pendingEntries)) {
    next = { ...next, pendingEntries: JSON.parse(JSON.stringify(SEED_PENDING_ENTRIES)) };
  }
  if (!Array.isArray(next.modificationRequests)) {
    next = { ...next, modificationRequests: JSON.parse(JSON.stringify(SEED_MOD_REQUESTS)) };
  }
  if (!Array.isArray(next.auditLog)) {
    next = { ...next, auditLog: JSON.parse(JSON.stringify(SEED_AUDIT_LOG)) };
  }
  if (!next.adminPasswordHash) {
    next = { ...next, adminPasswordHash: DEFAULT_ADMIN_PASSWORD_HASH };
  }
  if (typeof next.nextRefNumber !== 'number' || !Number.isFinite(next.nextRefNumber)) {
    next = { ...next, nextRefNumber: 1042 };
  }
  if (typeof next.onboardingCompleted !== 'boolean') {
    next = { ...next, onboardingCompleted: false };
  }
  return next;
}

function openDB(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadAppState(): Promise<AppState> {
  const db = await openDB();
  if (db) {
    try {
      const data = await new Promise<AppState | undefined>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(STATE_KEY);
        req.onsuccess = () => resolve(req.result as AppState | undefined);
        req.onerror = () => resolve(undefined);
      });
      if (data && Array.isArray(data.entities) && Array.isArray(data.cases)) {
        return ensureMigrations(data);
      }
    } catch {
      // Fall through to localStorage
    }
  }

  try {
    const raw = window.localStorage.getItem(FALLBACK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AppState;
      if (parsed && Array.isArray(parsed.entities) && Array.isArray(parsed.cases)) {
        return ensureMigrations(parsed);
      }
    }
  } catch {
    // Use initial seed
  }

  return JSON.parse(JSON.stringify(INITIAL_STATE));
}

export async function saveAppState(state: AppState): Promise<void> {
  const nextState: AppState = {
    ...state,
    lastUpdated: new Date().toISOString(),
  };

  const db = await openDB();
  if (db) {
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.put(nextState, STATE_KEY);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch {
      // Fall back to localStorage below
    }
  }

  try {
    window.localStorage.setItem(FALLBACK_KEY, JSON.stringify(nextState));
  } catch {
    // Storage quota exceeded — IndexedDB still attempted above
  }
}

export async function clearPersistedState(): Promise<AppState> {
  const fresh = JSON.parse(JSON.stringify(INITIAL_STATE)) as AppState;
  await saveAppState(fresh);
  return fresh;
}
