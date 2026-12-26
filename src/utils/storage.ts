import { AppState } from '../types/schema';
import {
  openState,
  PublicInfo,
  Sealed,
  SealedForAdmin,
  SealedState,
  sealState,
  StoredPieces,
  VaultKeys,
  VaultRecord,
} from './vault';

const DB_NAME = 'mihwar_intelligence_db';
const DB_VERSION = 1;
const STORE_NAME = 'workspace';
const VAULT_KEY = 'vault_v2';
const INBOX_PREFIX = 'inbox:';
const PIECE_PREFIX = 'piece:';
/** Written by versions that did not encrypt */
const LEGACY_KEY = 'primary_state_v1';
const LEGACY_LOCAL_KEY = 'mihwar_workspace_state_v1';

export interface InboxEntry {
  key: string;
  item: SealedForAdmin;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('IndexedDB is blocked by another window'));
  });
}

/** Resolves only after the transaction is on disk; every failure rejects. */
async function inTransaction<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T> | void
): Promise<T> {
  const db = await openDB();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode, { durability: 'strict' });
      const request = work(tx.objectStore(STORE_NAME));
      tx.oncomplete = () => resolve(request?.result as T);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
    });
  } finally {
    db.close();
  }
}

export function loadVault(): Promise<VaultRecord | undefined> {
  return inTransaction('readonly', (store) => store.get(VAULT_KEY) as IDBRequest<VaultRecord | undefined>);
}

/** Saves the main record and, in the same step, drops what it no longer needs. */
export function saveVault(record: VaultRecord, dropKeys: string[] = []): Promise<void> {
  return inTransaction('readwrite', (store) => {
    store.put(record, VAULT_KEY);
    dropKeys.forEach((key) => store.delete(key));
  });
}

/**
 * New pieces are written next to the old ones. The main record switches to them in one step at
 * the end, so a crash or a full disk at any moment leaves the previous save complete.
 */
export async function saveState(
  record: VaultRecord,
  keys: VaultKeys,
  state: AppState,
  stored: StoredPieces,
  mergedInboxKeys: string[] = []
): Promise<SealedState> {
  const added: string[] = [];
  try {
    const next = await sealState(record, keys, state, stored, async (id, piece) => {
      added.push(PIECE_PREFIX + id);
      await inTransaction('readwrite', (store) => {
        store.put(piece, PIECE_PREFIX + id);
      });
    });
    const inUse = new Set(next.stored.values());
    const replaced = [...stored.values()].filter((id) => !inUse.has(id)).map((id) => PIECE_PREFIX + id);
    await saveVault(next.record, [...mergedInboxKeys, ...replaced]);
    return next;
  } catch (err) {
    // Free the space again. If this fails too, removeStrayPieces does it at the next unlock.
    await inTransaction('readwrite', (store) => added.forEach((key) => store.delete(key))).catch(() => {});
    throw err;
  }
}

export function loadState(record: VaultRecord, keys: VaultKeys): Promise<{ state: AppState; stored: StoredPieces }> {
  return openState(record, keys, async (id) => {
    const piece = await inTransaction('readonly', (store) => store.get(PIECE_PREFIX + id) as IDBRequest<Sealed>);
    if (!piece) throw new Error('جزء من البيانات المحفوظة مفقود');
    return piece;
  });
}

/** Deletes pieces that an interrupted save left behind. */
export async function removeStrayPieces(stored: StoredPieces): Promise<void> {
  const inUse = new Set([...stored.values()].map((id) => PIECE_PREFIX + id));
  const range = IDBKeyRange.bound(PIECE_PREFIX, `${PIECE_PREFIX}\uffff`);
  const stray = (await inTransaction('readonly', (store) => store.getAllKeys(range))).filter((k) => !inUse.has(String(k)));
  if (stray.length > 0) await inTransaction('readwrite', (store) => stray.forEach((key) => store.delete(key)));
}

export async function loadInbox(): Promise<InboxEntry[]> {
  const range = IDBKeyRange.bound(INBOX_PREFIX, `${INBOX_PREFIX}\uffff`);
  const keys = await inTransaction('readonly', (store) => store.getAllKeys(range));
  const items = await inTransaction('readonly', (store) => store.getAll(range) as IDBRequest<SealedForAdmin[]>);
  return keys.map((key, i) => ({ key: String(key), item: items[i] }));
}

/** Stores a staff entry and the next reference number together, so no number is used twice. */
export async function addToInbox(
  record: VaultRecord,
  item: SealedForAdmin,
  publicInfo: PublicInfo
): Promise<VaultRecord> {
  const next = { ...record, publicInfo };
  await inTransaction('readwrite', (store) => {
    store.add(item, `${INBOX_PREFIX}${new Date().toISOString()}:${crypto.randomUUID()}`);
    store.put(next, VAULT_KEY);
  });
  return next;
}

/** Unencrypted data of an earlier version, or undefined when there is none. */
export async function loadLegacyState(): Promise<unknown> {
  const stored = await inTransaction<unknown>('readonly', (store) => store.get(LEGACY_KEY));
  if (stored) return stored;
  const copy = window.localStorage.getItem(LEGACY_LOCAL_KEY);
  return copy ? JSON.parse(copy) : undefined;
}

export async function removeLegacyState(): Promise<void> {
  await inTransaction('readwrite', (store) => {
    store.delete(LEGACY_KEY);
  });
  window.localStorage.removeItem(LEGACY_LOCAL_KEY);
}
