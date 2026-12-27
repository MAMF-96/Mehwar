const LETTERS: Record<string, string> = { أ: 'ا', إ: 'ا', آ: 'ا', ٱ: 'ا', ة: 'ه', ى: 'ي', ؤ: 'و', ئ: 'ي' };

/**
 * Normalize Arabic text for forgiving search matching across hamza variants,
 * taa marbuta, and alef maqsura. In one pass, because imports call it for every cell.
 */
export function normalizeText(input: string): string {
  return (input || '')
    .toLowerCase()
    .trim()
    .replace(/[\u064B-\u065F\u0670أإآٱةىؤئ٠-٩۰-۹]/g, (c) => LETTERS[c] ?? (/[٠-٩۰-۹]/.test(c) ? String(c.charCodeAt(0) & 15) : ''));
}

/** Strip separators so "010-0112 2489" and "٠١٠٠١١٢٢٤٨٩" compare equal. */
export function compactValue(input: string): string {
  return normalizeText(input).replace(/[\s\-_()/\\.+]/g, '');
}

/**
 * Detect whether a string is predominantly English (LTR) or Arabic (RTL).
 */
export function detectTextDir(text: string): 'rtl' | 'ltr' {
  const sample = (text || '').trim();
  if (!sample) return 'rtl';
  const arabicMatches = sample.match(/[\u0600-\u06FF]/g)?.length ?? 0;
  const latinMatches = sample.match(/[A-Za-z]/g)?.length ?? 0;
  if (latinMatches > arabicMatches && latinMatches > 0) return 'ltr';
  return 'rtl';
}

export function getInitials(name: string): string {
  const cleaned = (name || '')
    .replace(/^(الحاج|السيدة|المستشار|الدكتور|الدكتورة|المحاسب|الأستاذ|د\.|م\.|أ\.)\s+/g, '')
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '؟';
  if (parts.length === 1) return parts[0].slice(0, 2);
  return `${parts[0][0]}${parts[parts.length - 1][0]}`;
}

export function formatDateAr(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('ar-EG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(d);
}

export function formatDateTimeAr(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('ar-EG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function highlightQuery(text: string, query: string): Array<{ text: string; hit: boolean }> {
  const q = query.trim();
  if (!q || !text) return [{ text, hit: false }];
  const normText = normalizeText(text);
  const normQ = normalizeText(q);
  if (!normQ) return [{ text, hit: false }];

  const parts: Array<{ text: string; hit: boolean }> = [];
  let cursor = 0;
  while (cursor < text.length) {
    const idx = normText.indexOf(normQ, cursor);
    if (idx === -1) {
      parts.push({ text: text.slice(cursor), hit: false });
      break;
    }
    if (idx > cursor) {
      parts.push({ text: text.slice(cursor, idx), hit: false });
    }
    parts.push({ text: text.slice(idx, idx + normQ.length), hit: true });
    cursor = idx + normQ.length;
  }
  return parts;
}

let idCount = 0;

/** The counter keeps ids apart that are made in the same millisecond, as in a large import. */
export function generateId(prefix: string): string {
  return `${prefix}-${Date.now()}-${(idCount++).toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Optionally parse Egyptian 14-digit National ID for birth date and gender insight.
 */
export function parseEgyptianNationalId(id?: string): { birthDate?: string; gender?: string } | null {
  const clean = normalizeText(id || '');
  if (!/^[23]\d{13}$/.test(clean)) return null;
  const century = clean[0] === '2' ? 1900 : 2000;
  const year = century + Number(clean.slice(1, 3));
  const month = clean.slice(3, 5);
  const day = clean.slice(5, 7);
  const date = new Date(`${year}-${month}-${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.getUTCDate() !== Number(day)) return null;
  const genderDigit = Number(clean[12]);
  return {
    birthDate: `${year}-${month}-${day}`,
    gender: genderDigit % 2 === 1 ? 'ذكر' : 'أنثى',
  };
}
