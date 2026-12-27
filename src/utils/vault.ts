/**
 * Encryption at rest, with the browser's own WebCrypto.
 *
 * A random data key encrypts the workspace. The admin password only encrypts that key, so a
 * password change does not rewrite the data. Data-entry staff have no password: what they
 * submit is encrypted to a public key and only the admin can read it.
 *
 * People and links can be millions, so they are encrypted in pieces of about a thousand. The
 * main record lists the pieces, and a save writes only those that changed.
 */
import { AppState, Entity, RelationEdge, WorkspacePreset } from '../types/schema';
import { DEFAULT_CUSTOM_PRESET } from '../data/presets';
import { mainFields } from './mainFields';
import { createChunker } from './chunks';
import { normalizeEntities, normalizeRelations, normalizeState } from './migrate';
import { createPauser } from './slice';

type Bytes = Uint8Array<ArrayBuffer>;

export interface Sealed {
  iv: Bytes;
  data: Bytes;
}

/** Stored unencrypted, because the data-entry form needs it before any login. */
export interface PublicInfo {
  customPreset: WorkspacePreset;
  darkMode: boolean;
  nextRefNumber: number;
}

export interface VaultRecord {
  version: 2;
  salt: Bytes;
  iterations: number;
  dataKey: Sealed;
  publicKey: Bytes;
  privateKey: Sealed;
  state: Sealed;
  publicInfo: PublicInfo;
}

export interface VaultKeys {
  dataKey: CryptoKey;
  privateKey: CryptoKey;
}

export interface SealedForAdmin extends Sealed {
  key: Bytes;
}

export class WrongPasswordError extends Error {}

const ITERATIONS = 600_000;
const AES = { name: 'AES-GCM', length: 256 } as const;
const RSA = { name: 'RSA-OAEP', hash: 'SHA-256' } as const;

const randomBytes = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n));

/** The label is not secret, but decryption fails when it differs: pieces cannot be swapped. */
const aes = (iv: Bytes, label: string) => ({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(label) });

async function encrypt(key: CryptoKey, plain: Bytes, label = ''): Promise<Sealed> {
  const iv = randomBytes(12);
  return { iv, data: new Uint8Array(await crypto.subtle.encrypt(aes(iv, label), key, plain)) };
}

async function decrypt(key: CryptoKey, { iv, data }: Sealed, label = ''): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.decrypt(aes(iv, label), key, data));
}

/** One run of bytes, for the files of large databases. The label ties the bytes to their place. */
export async function sealBytes(key: CryptoKey, plain: Bytes, label: string): Promise<Bytes> {
  const { iv, data } = await encrypt(key, plain, label);
  const out = new Uint8Array(iv.length + data.length);
  out.set(iv);
  out.set(data, iv.length);
  return out;
}

export const openBytes = (key: CryptoKey, sealed: Bytes, label: string): Promise<Bytes> =>
  decrypt(key, { iv: sealed.subarray(0, 12), data: sealed.subarray(12) }, label);

const encodeJson = (value: unknown): Bytes => new TextEncoder().encode(JSON.stringify(value));
const decodeJson = (bytes: Bytes): unknown => JSON.parse(new TextDecoder().decode(bytes));

async function passwordKey(password: string, salt: Bytes, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password.normalize('NFKC')),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, material, AES, false, [
    'encrypt',
    'decrypt',
  ]);
}

async function openDataKey(record: VaultRecord, password: string): Promise<Bytes> {
  const key = await passwordKey(password, record.salt, record.iterations);
  try {
    return await decrypt(key, record.dataKey);
  } catch {
    throw new WrongPasswordError();
  }
}

/** The pieces that are already stored, and the id of each */
export type StoredPieces = Map<readonly unknown[], string>;

export interface SealedState {
  record: VaultRecord;
  stored: StoredPieces;
}

const chunkEntities = createChunker<Entity>((e) => e.core.id);
const chunkRelations = createChunker<RelationEdge>((r) => r.id);

/** Hands every piece that is not in `stored` to `write`. The new record is valid once all are written. */
export async function sealState(
  record: VaultRecord,
  keys: VaultKeys,
  state: AppState,
  stored: StoredPieces,
  write: (id: string, piece: Sealed) => Promise<void>
): Promise<SealedState> {
  const next: StoredPieces = new Map();
  const pause = createPauser();
  const seal = async (chunks: ReadonlyArray<readonly unknown[]>) => {
    const ids: string[] = [];
    for (const chunk of chunks) {
      let id = stored.get(chunk);
      if (!id) {
        id = crypto.randomUUID();
        await write(id, await encrypt(keys.dataKey, encodeJson(chunk), id));
      }
      next.set(chunk, id);
      await pause();
      ids.push(id);
    }
    return ids;
  };
  const { entities, relations, ...rest } = state;
  const pieces = {
    entities: await seal(chunkEntities(entities)),
    relations: await seal(chunkRelations(relations)),
  };
  return {
    stored: next,
    record: {
      ...record,
      state: await encrypt(keys.dataKey, encodeJson({ ...rest, pieces })),
      publicInfo: {
        // The entry form is open before the vault is, so the choice of main fields is stored with it.
        customPreset: mainFields(entities, state.customPreset).preset,
        darkMode: Boolean(state.darkMode),
        nextRefNumber: state.nextRefNumber,
      },
    },
  };
}

/** `read` is asked for the pieces in the order in which sealState wrote them. */
export async function openState(
  record: VaultRecord,
  keys: VaultKeys,
  read: (id: string) => Promise<Sealed>
): Promise<{ state: AppState; stored: StoredPieces }> {
  const main = decodeJson(await decrypt(keys.dataKey, record.state)) as Record<string, unknown>;
  const pieces = main.pieces as { entities: string[]; relations: string[] } | undefined;
  // Written before there were pieces: everything is in the main record.
  if (!pieces) return { state: normalizeState(main), stored: new Map() };

  const stored: StoredPieces = new Map();
  const pause = createPauser();
  const open = async <T>(
    ids: string[],
    normalize: (raw: unknown) => T[],
    chunk: (items: readonly T[]) => ReadonlyArray<readonly T[]>
  ): Promise<T[]> => {
    const all: T[] = [];
    const lengths: number[] = [];
    for (const id of ids) {
      const items = normalize(decodeJson(await decrypt(keys.dataKey, await read(id), id)));
      lengths.push(items.length);
      for (const item of items) all.push(item);
      await pause();
    }
    const chunks = chunk(all);
    if (chunks.length === ids.length && chunks.every((c, i) => c.length === lengths[i])) {
      chunks.forEach((c, i) => stored.set(c, ids[i]));
    }
    return all;
  };
  const rest = normalizeState({ ...main, entities: [], relations: [] });
  return {
    state: {
      ...rest,
      entities: await open(pieces.entities, normalizeEntities, chunkEntities),
      relations: await open(pieces.relations, normalizeRelations, chunkRelations),
    },
    stored,
  };
}

export async function createVault(password: string): Promise<{ record: VaultRecord; keys: VaultKeys }> {
  const salt = randomBytes(16);
  const rawKey = randomBytes(32);
  const dataKey = await crypto.subtle.importKey('raw', rawKey, AES, false, ['encrypt', 'decrypt']);
  const pair = await crypto.subtle.generateKey(
    { ...RSA, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) },
    true,
    ['encrypt', 'decrypt']
  );
  const record: VaultRecord = {
    version: 2,
    salt,
    iterations: ITERATIONS,
    dataKey: await encrypt(await passwordKey(password, salt, ITERATIONS), rawKey),
    publicKey: new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey)),
    privateKey: await encrypt(dataKey, new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))),
    state: { iv: randomBytes(12), data: new Uint8Array() },
    // Filled by the first sealState.
    publicInfo: { customPreset: DEFAULT_CUSTOM_PRESET, darkMode: false, nextRefNumber: 1 },
  };
  return { record, keys: { dataKey, privateKey: pair.privateKey } };
}

export async function unlockVault(record: VaultRecord, password: string): Promise<VaultKeys> {
  const rawKey = await openDataKey(record, password);
  const dataKey = await crypto.subtle.importKey('raw', rawKey, AES, false, ['encrypt', 'decrypt']);
  const privateKey = await crypto.subtle.importKey('pkcs8', await decrypt(dataKey, record.privateKey), RSA, false, [
    'decrypt',
  ]);
  return { dataKey, privateKey };
}

export async function changeVaultPassword(
  record: VaultRecord,
  currentPassword: string,
  newPassword: string
): Promise<VaultRecord> {
  const rawKey = await openDataKey(record, currentPassword);
  const salt = randomBytes(16);
  return {
    ...record,
    salt,
    iterations: ITERATIONS,
    dataKey: await encrypt(await passwordKey(newPassword, salt, ITERATIONS), rawKey),
  };
}

export async function sealForAdmin(publicKey: Bytes, value: unknown): Promise<SealedForAdmin> {
  const rawKey = randomBytes(32);
  const key = await crypto.subtle.importKey('raw', rawKey, AES, false, ['encrypt']);
  const rsa = await crypto.subtle.importKey('spki', publicKey, RSA, false, ['encrypt']);
  return {
    ...(await encrypt(key, encodeJson(value))),
    key: new Uint8Array(await crypto.subtle.encrypt(RSA, rsa, rawKey)),
  };
}

export async function openSealed(keys: VaultKeys, item: SealedForAdmin): Promise<unknown> {
  const rawKey = await crypto.subtle.decrypt(RSA, keys.privateKey, item.key);
  const key = await crypto.subtle.importKey('raw', rawKey, AES, false, ['decrypt']);
  return decodeJson(await decrypt(key, item));
}

/* ---------- Backup file ---------- */

const BACKUP_FORMAT = 'mihwar-backup';

function toBase64(bytes: Bytes): string {
  let out = '';
  // A multiple of 3 bytes per step, so the pieces join into one valid base64 string.
  for (let i = 0; i < bytes.length; i += 30_000) out += btoa(String.fromCharCode(...bytes.subarray(i, i + 30_000)));
  return out;
}

const withBase64 = (_key: string, value: unknown) => (value instanceof Uint8Array ? toBase64(value as Bytes) : value);

/**
 * The backup holds the same encrypted data as the vault, and opens with the same password.
 * First line: the main record. Each line after it: one piece.
 */
export async function createBackup(record: VaultRecord, keys: VaultKeys, state: AppState): Promise<Blob> {
  const pieces: Blob[] = [];
  const sealed = await sealState(record, keys, state, new Map(), async (id, piece) => {
    pieces.push(new Blob([`\n${JSON.stringify({ id, ...piece }, withBase64)}`]));
  });
  return new Blob([JSON.stringify({ format: BACKUP_FORMAT, ...sealed.record }, withBase64), ...pieces]);
}

async function* readLines(file: Blob): AsyncGenerator<string> {
  const reader = file.stream().getReader();
  const decoder = new TextDecoder();
  // Joined only when a line is complete: one line can span many reads.
  let parts: string[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    const lines = decoder.decode(value, { stream: !done }).split('\n');
    for (let i = 0; i < lines.length - 1; i++) {
      yield parts.join('') + lines[i];
      parts = [];
    }
    parts.push(lines[lines.length - 1]);
    if (done) break;
  }
  yield parts.join('');
}

function fromBase64(value: unknown): Bytes {
  const binary = atob(String(value));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const parseSealed = (value: unknown): Sealed => {
  const { iv, data } = value as Record<string, unknown>;
  return { iv: fromBase64(iv), data: fromBase64(data) };
};

/** Returns null for a file that is not an encrypted backup (such as an old plain JSON one). */
export async function readBackupRecord(file: Blob): Promise<VaultRecord | null> {
  for await (const line of readLines(file)) {
    try {
      return parseBackupRecord(JSON.parse(line));
    } catch {
      return null;
    }
  }
  return null;
}

export async function openBackup(file: Blob, record: VaultRecord, password: string): Promise<AppState> {
  const keys = await unlockVault(record, password);
  const lines = readLines(file);
  await lines.next();
  const { state } = await openState(record, keys, async (id) => {
    const { value, done } = await lines.next();
    const piece = done ? null : (JSON.parse(value) as Record<string, unknown>);
    if (piece?.id !== id) throw new Error('النسخة ناقصة أو تالفة');
    return parseSealed(piece);
  });
  return state;
}

function parseBackupRecord(file: unknown): VaultRecord | null {
  const raw = file as Record<string, unknown> | null;
  if (!raw || typeof raw !== 'object' || raw.format !== BACKUP_FORMAT) return null;
  return {
    version: 2,
    salt: fromBase64(raw.salt),
    iterations: Number(raw.iterations),
    dataKey: parseSealed(raw.dataKey),
    publicKey: fromBase64(raw.publicKey),
    privateKey: parseSealed(raw.privateKey),
    state: parseSealed(raw.state),
    publicInfo: raw.publicInfo as PublicInfo,
  };
}
