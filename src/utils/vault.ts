/**
 * Encryption at rest, with the browser's own WebCrypto.
 *
 * A random data key encrypts the workspace. The admin password only encrypts that key, so a
 * password change does not rewrite the data. Data-entry staff have no password: what they
 * submit is encrypted to a public key and only the admin can read it.
 */
import { AppState, WorkspacePreset } from '../types/schema';

type Bytes = Uint8Array<ArrayBuffer>;

interface Sealed {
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

async function encrypt(key: CryptoKey, plain: Bytes): Promise<Sealed> {
  const iv = randomBytes(12);
  return { iv, data: new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain)) };
}

async function decrypt(key: CryptoKey, { iv, data }: Sealed): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data));
}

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

export async function sealState(record: VaultRecord, keys: VaultKeys, state: AppState): Promise<VaultRecord> {
  return {
    ...record,
    state: await encrypt(keys.dataKey, encodeJson(state)),
    publicInfo: {
      customPreset: state.customPreset,
      darkMode: Boolean(state.darkMode),
      nextRefNumber: state.nextRefNumber,
    },
  };
}

export async function createVault(password: string, state: AppState): Promise<VaultRecord> {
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
    publicInfo: { customPreset: state.customPreset, darkMode: false, nextRefNumber: state.nextRefNumber },
  };
  return sealState(record, { dataKey, privateKey: pair.privateKey }, state);
}

export async function unlockVault(
  record: VaultRecord,
  password: string
): Promise<{ keys: VaultKeys; state: unknown }> {
  const rawKey = await openDataKey(record, password);
  const dataKey = await crypto.subtle.importKey('raw', rawKey, AES, false, ['encrypt', 'decrypt']);
  const privateKey = await crypto.subtle.importKey('pkcs8', await decrypt(dataKey, record.privateKey), RSA, false, [
    'decrypt',
  ]);
  return { keys: { dataKey, privateKey }, state: decodeJson(await decrypt(dataKey, record.state)) };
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

/** The backup holds the same encrypted data as the vault, and opens with the same password. */
export function serializeBackup(record: VaultRecord): string {
  return JSON.stringify({
    format: BACKUP_FORMAT,
    ...record,
    ...JSON.parse(
      JSON.stringify(
        {
          salt: record.salt,
          dataKey: record.dataKey,
          publicKey: record.publicKey,
          privateKey: record.privateKey,
          state: record.state,
        },
        (_key, value: unknown) => (value instanceof Uint8Array ? toBase64(value as Bytes) : value)
      )
    ),
  });
}

/** Returns null for a file that is not an encrypted backup (such as an old plain JSON one). */
export function parseBackup(file: unknown): VaultRecord | null {
  const raw = file as Record<string, unknown> | null;
  if (!raw || typeof raw !== 'object' || raw.format !== BACKUP_FORMAT) return null;
  const bytes = (value: unknown): Bytes => Uint8Array.from(atob(String(value)), (c) => c.charCodeAt(0));
  const sealed = (value: unknown): Sealed => {
    const { iv, data } = value as Record<string, unknown>;
    return { iv: bytes(iv), data: bytes(data) };
  };
  return {
    version: 2,
    salt: bytes(raw.salt),
    iterations: Number(raw.iterations),
    dataKey: sealed(raw.dataKey),
    publicKey: bytes(raw.publicKey),
    privateKey: sealed(raw.privateKey),
    state: sealed(raw.state),
    publicInfo: raw.publicInfo as PublicInfo,
  };
}
