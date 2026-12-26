/** Password check of earlier versions. Only used once, to take over their unencrypted data. */
const SALT = 'mihwar_offline_vault_v1::';

function legacyHash(password: string): string {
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

/** The stored hash, or null when the old password was never changed from its public default. */
export function legacyPasswordHash(legacyState: unknown): string | null {
  const hash = (legacyState as { adminPasswordHash?: string } | undefined)?.adminPasswordHash;
  return hash && hash !== legacyHash('admin123') ? hash : null;
}

export function isLegacyPassword(candidate: string, storedHash: string): boolean {
  return legacyHash(candidate) === storedHash;
}

export const MIN_PASSWORD_LENGTH = 10;

/** Returns the problem to show, or null when the password is acceptable. */
export function passwordProblem(password: string, confirmation: string): string | null {
  if (password.trim().length < MIN_PASSWORD_LENGTH) {
    return `يجب ألا تقل كلمة المرور عن ${MIN_PASSWORD_LENGTH} أحرف. جملة من عدة كلمات أقوى وأسهل حفظاً.`;
  }
  if (/^(.)\1+$/.test(password) || /^(1234567890|0123456789|qwertyuiop|admin123.*)$/i.test(password)) {
    return 'كلمة المرور سهلة التخمين.';
  }
  return password === confirmation ? null : 'تأكيد كلمة المرور غير متطابق.';
}
