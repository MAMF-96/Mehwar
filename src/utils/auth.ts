/**
 * Pure client-side salted password hash helper for offline desktop demo protection.
 * Note: For production server-backed deployments, replace with server-side bcrypt/Argon2.
 */
const SALT = 'mihwar_offline_vault_v1::';

export function hashPasswordSync(password: string): string {
  const input = `${SALT}${password}`;
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

export const DEFAULT_ADMIN_PASSWORD_HASH = hashPasswordSync('admin123');

export function verifyAdminPassword(candidate: string, storedHash?: string): boolean {
  const target = storedHash || DEFAULT_ADMIN_PASSWORD_HASH;
  return hashPasswordSync(candidate) === target;
}
