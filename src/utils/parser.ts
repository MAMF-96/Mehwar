import { Entity, DynamicRecord } from '../types/schema';
import { createRecordAssembler, detectDelimiter, parseDelimitedLine, uniqueHeaders } from './delimited';
import { FieldKind, fieldKind, pickFields } from './fields';
import { createPauser } from './slice';
import { compactValue, normalizeText, generateId } from './text';

export interface ParsedTable {
  headers: string[];
  rows: Array<Record<string, string>>;
}

/**
 * Parse arbitrary JSON, CSV, or pasted TSV tabular text without losing any columns.
 */
export function parseTabularData(rawText: string): ParsedTable {
  const text = rawText.replace(/^\uFEFF/, '');
  const cleaned = text.trim();
  if (!cleaned) return { headers: [], rows: [] };

  // Try JSON first
  if (cleaned.startsWith('[') || cleaned.startsWith('{')) {
    try {
      const parsed = JSON.parse(cleaned);
      const arr: Array<Record<string, unknown>> = Array.isArray(parsed) ? parsed : [parsed];
      const headerSet = new Set<string>();
      const rows = arr
        .filter((item) => item && typeof item === 'object')
        .map((item) => {
          const flat: Record<string, string> = {};
          Object.entries(item).forEach(([k, v]) => {
            headerSet.add(k);
            flat[k] = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
          });
          return flat;
        });
      return { headers: Array.from(headerSet), rows };
    } catch {
      // Fall through to CSV/TSV
    }
  }

  // Lines are not trimmed: a leading tab is an empty first cell.
  const lines = text.split(/\r\n|\n|\r/);
  const delimiter = detectDelimiter(lines.find((l) => l.trim()) ?? '');
  const records: string[] = [];
  const assembler = createRecordAssembler(delimiter, (r) => {
    if (r.trim()) records.push(r);
  });
  lines.forEach(assembler.push);
  assembler.end();

  const headers = uniqueHeaders(parseDelimitedLine(records[0], delimiter));
  const rows: Array<Record<string, string>> = [];
  for (const record of records.slice(1)) {
    const cells = parseDelimitedLine(record, delimiter);
    if (!cells.some(Boolean)) continue;
    const row: Record<string, string> = {};
    const width = Math.max(headers.length, cells.length);
    for (let i = 0; i < width; i++) row[headers[i] ?? `عمود_${i + 1}`] = cells[i] ?? '';
    rows.push(row);
  }
  return { headers, rows };
}

/** Columns that relatives share; a match on them never means "same person". */
const SHARED_KINDS = new Set<FieldKind | undefined>([
  'motherName',
  'fatherName',
  'wifeName',
  'husbandName',
  'spouseName',
  'gender',
  'address',
  'birthDate',
]);

/** Strongest first. A name or an unknown column only counts when the user picks it. */
const KEY_STRENGTH: Array<FieldKind | undefined> = ['nationalId', 'passport', 'code', 'phone', 'email', 'name', undefined];

export function canBeLinkKey(header: string): boolean {
  return !SHARED_KINDS.has(fieldKind(header));
}

export function isDefaultLinkKey(header: string): boolean {
  const kind = fieldKind(header);
  return kind === 'nationalId' || kind === 'passport' || kind === 'phone';
}

function matchKey(header: string, value: string): string | null {
  const kind = fieldKind(header);
  const v = kind === 'name' || kind === undefined ? normalizeText(value).replace(/\s+/g, ' ') : compactValue(value);
  return v.length < 2 ? null : `${kind ?? normalizeText(header)}|${v}`;
}

interface MatchTarget {
  entityId?: string;
  rowIndex?: number;
  name: string;
  nationalId: string;
  passport: string;
}

export interface ResolutionPreview {
  rowIndex: number;
  row: Record<string, string>;
  matchedEntityId?: string;
  matchedEntityName?: string;
  /** Set when an earlier row of the same file is the same new person. */
  matchedRowIndex?: number;
  matchedKeys: string[];
}

export async function previewEntityResolution(
  rows: Array<Record<string, string>>,
  entities: readonly Entity[],
  linkKeys: string[],
  signal?: AbortSignal
): Promise<ResolutionPreview[]> {
  const pause = createPauser(signal);
  const usableKeys = linkKeys
    .filter(canBeLinkKey)
    .sort((a, b) => KEY_STRENGTH.indexOf(fieldKind(a)) - KEY_STRENGTH.indexOf(fieldKind(b)));

  // Only what the rows ask for is indexed: an index of every person would not fit in memory.
  const wanted = new Set<string>();
  for (const row of rows) {
    await pause();
    for (const header of usableKeys) {
      const key = matchKey(header, row[header] || '');
      if (key) wanted.add(key);
    }
  }

  const index = new Map<string, Set<MatchTarget>>();
  const add = (target: MatchTarget, header: string, value: unknown) => {
    const key = value === null || value === undefined ? null : matchKey(header, String(value));
    if (!key || !wanted.has(key)) return;
    const targets = index.get(key);
    if (targets) targets.add(target);
    else index.set(key, new Set([target]));
  };

  for (const e of wanted.size > 0 ? entities : []) {
    await pause();
    const target: MatchTarget = {
      entityId: e.core.id,
      name: e.core.name,
      nationalId: compactValue(e.identifiers.nationalId || ''),
      passport: compactValue(e.identifiers.passport || ''),
    };
    add(target, 'name', e.core.name);
    add(target, 'name', e.core.nameEn);
    add(target, 'national_id', e.identifiers.nationalId);
    add(target, 'passport', e.identifiers.passport);
    add(target, 'code', e.identifiers.code);
    add(target, 'email', e.identifiers.email);
    e.identifiers.phones.forEach((p) => add(target, 'phone', p));
    e.dynamicRecords.forEach((rec) => Object.entries(rec.fields).forEach(([h, v]) => add(target, h, v)));
  }

  const previews: ResolutionPreview[] = [];
  for (const [rowIndex, row] of rows.entries()) {
    await pause();
    const own = pickFields(row);
    const nationalId = compactValue(own.nationalId || '');
    const passport = compactValue(own.passport || '');
    const matchedKeys: string[] = [];
    let matched: MatchTarget | undefined;

    for (const header of usableKeys) {
      const key = matchKey(header, row[header] || '');
      const targets = key ? index.get(key) : undefined;
      if (!targets) continue;
      if (matched) {
        if (targets.has(matched)) matchedKeys.push(header);
        continue;
      }
      const kind = fieldKind(header);
      const candidates = [...targets].filter((t) => {
        if (nationalId && t.nationalId && nationalId !== t.nationalId) return false;
        if (passport && t.passport && passport !== t.passport) return false;
        // Families share a phone: with a different name and no equal ID it is another person.
        const sharesId = Boolean(nationalId && nationalId === t.nationalId);
        const shareable = kind === 'phone' || kind === 'email';
        return !(shareable && !sharesId && own.name && normalizeText(own.name) !== normalizeText(t.name));
      });
      // Two possible people is a question for the user, not a merge.
      if (candidates.length === 1) {
        matched = candidates[0];
        matchedKeys.push(header);
      }
    }

    if (!matched) {
      const target: MatchTarget = { rowIndex, name: own.name || '', nationalId, passport };
      Object.entries(row).forEach(([h, v]) => add(target, h, v));
    }

    previews.push({
      rowIndex,
      row,
      matchedEntityId: matched?.entityId,
      matchedEntityName: matched?.name,
      matchedRowIndex: matched?.rowIndex,
      matchedKeys,
    });
  }
  return previews;
}

export function entityFromRow(id: string, row: Record<string, string>, record: DynamicRecord, unnamed: string): Entity {
  const own = pickFields(row);
  return {
    core: {
      id,
      name: own.name || Object.entries(row).find(([h, v]) => !fieldKind(h) && /\p{L}{2}/u.test(v))?.[1].trim() || unnamed,
      type: 'person',
      status: 'active',
      roleLabel: 'مستورد من قاعدة خارجية',
      preferredLang: 'auto',
      createdAt: record.importedAt,
    },
    identifiers: {
      nationalId: own.nationalId,
      passport: own.passport,
      phones: own.phone ? [own.phone] : [],
      address: own.address,
      birthDate: own.birthDate,
      motherName: own.motherName,
      email: own.email,
    },
    modeFields: {},
    dynamicRecords: [record],
    notes: `تم إنشاء هذا السجل تلقائياً عند استيراد الملف: ${record.sourceName}.`,
    attachments: [],
    generation: 2,
  };
}

/** Takes over the row objects of the previews: they are not copied. */
export async function applyDatabaseImport(
  entities: readonly Entity[],
  previews: ResolutionPreview[],
  sourceName: string
): Promise<{ updatedEntities: Entity[]; mergedCount: number; createdCount: number }> {
  const pause = createPauser();
  const now = new Date().toISOString();
  const matchedIds = new Set(previews.map((p) => p.matchedEntityId));
  // People without a match stay the same objects, so they are not saved and indexed again.
  const next = entities.map((e) =>
    matchedIds.has(e.core.id)
      ? {
          ...e,
          identifiers: { ...e.identifiers, phones: [...e.identifiers.phones] },
          dynamicRecords: [...e.dynamicRecords],
        }
      : e
  );
  const byId = new Map(next.filter((e) => matchedIds.has(e.core.id)).map((e) => [e.core.id, e]));
  const createdByRow = new Map<number, Entity>();

  let mergedCount = 0;
  let createdCount = 0;

  for (const p of previews) {
    await pause();
    const own = pickFields(p.row);
    const record: DynamicRecord = {
      id: generateId('dyn'),
      sourceName: sourceName.trim() || 'بيانات_مستوردة',
      importedAt: now,
      matchedBy: p.matchedKeys.length > 0 ? p.matchedKeys : undefined,
      fields: p.row, // Keep EVERY single column without discarding anything
    };

    const target =
      p.matchedEntityId !== undefined
        ? byId.get(p.matchedEntityId)
        : p.matchedRowIndex !== undefined
        ? createdByRow.get(p.matchedRowIndex)
        : undefined;

    if (target) {
      target.dynamicRecords.unshift(record);
      // Enrich missing core identifiers gently without overwriting existing values
      const ids = target.identifiers;
      if (own.phone && !ids.phones.some((x) => compactValue(x) === compactValue(own.phone!))) {
        ids.phones.push(own.phone);
      }
      ids.nationalId ||= own.nationalId;
      ids.passport ||= own.passport;
      ids.motherName ||= own.motherName;
      ids.address ||= own.address;
      ids.birthDate ||= own.birthDate;
      ids.email ||= own.email;
      mergedCount++;
      continue;
    }

    const newEntity = entityFromRow(generateId('ent'), p.row, record, `كيان مستورد ${p.rowIndex + 1}`);
    next.push(newEntity);
    createdByRow.set(p.rowIndex, newEntity);
    createdCount++;
  }

  return { updatedEntities: next, mergedCount, createdCount };
}
