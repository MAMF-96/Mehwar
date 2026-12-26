import { Entity, DynamicRecord } from '../types/schema';
import { normalizeText, generateId } from './text';

export interface ParsedTable {
  headers: string[];
  rows: Array<Record<string, string>>;
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * Parse arbitrary JSON, CSV, or pasted TSV tabular text without losing any columns.
 */
export function parseTabularData(rawText: string): ParsedTable {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return { headers: [], rows: [] };

  // Try JSON first
  if (cleaned.startsWith('[') || cleaned.startsWith('{')) {
    try {
      const parsed = JSON.parse(cleaned);
      const arr: Array<Record<string, unknown>> = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object'
        ? [parsed]
        : [];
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

  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return { headers: [], rows: [] };

  // Auto-detect delimiter (tab, semicolon, comma)
  const first = lines[0];
  const counts = {
    '\t': (first.match(/\t/g) || []).length,
    ';': (first.match(/;/g) || []).length,
    ',': (first.match(/,/g) || []).length,
  };
  let delimiter = ',';
  if (counts['\t'] >= counts[','] && counts['\t'] >= counts[';'] && counts['\t'] > 0) {
    delimiter = '\t';
  } else if (counts[';'] > counts[',']) {
    delimiter = ';';
  }

  const headers = splitDelimitedLine(lines[0], delimiter).map((h, i) => h || `عمود_${i + 1}`);
  const rows: Array<Record<string, string>> = [];

  for (let i = 1; i < lines.length; i++) {
    const cells = splitDelimitedLine(lines[i], delimiter);
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = cells[idx] ?? '';
    });
    if (Object.values(row).some((val) => val !== '')) {
      rows.push(row);
    }
  }

  return { headers, rows };
}

function getEntityMatchValues(entity: Entity): string[] {
  const values: string[] = [
    entity.core.name,
    entity.core.nameEn || '',
    entity.identifiers.nationalId || '',
    entity.identifiers.motherName || '',
    entity.identifiers.address || '',
    entity.identifiers.birthDate || '',
    entity.identifiers.code || '',
    entity.identifiers.email || '',
    ...entity.identifiers.phones,
  ];
  entity.dynamicRecords.forEach((rec) => {
    Object.values(rec.fields).forEach((v) => {
      if (v !== null && v !== undefined && String(v).trim()) {
        values.push(String(v));
      }
    });
  });
  return values.map((v) => normalizeText(v)).filter((v) => v.length >= 2);
}

export interface ResolutionPreview {
  rowIndex: number;
  row: Record<string, string>;
  matchedEntityId?: string;
  matchedEntityName?: string;
  matchedKeys: string[];
}

export function previewEntityResolution(
  rows: Array<Record<string, string>>,
  entities: Entity[],
  linkKeys: string[]
): ResolutionPreview[] {
  const indexed = entities.map((e) => ({
    entity: e,
    values: new Set(getEntityMatchValues(e)),
  }));

  return rows.map((row, rowIndex) => {
    let matchedEntity: Entity | undefined;
    const matchedKeys: string[] = [];

    for (const key of linkKeys) {
      const rawVal = row[key];
      const normVal = normalizeText(rawVal || '');
      if (normVal.length < 2) continue;

      if (!matchedEntity) {
        const hit = indexed.find((item) => item.values.has(normVal));
        if (hit) {
          matchedEntity = hit.entity;
          matchedKeys.push(key);
        }
      } else {
        const item = indexed.find((i) => i.entity.core.id === matchedEntity!.core.id);
        if (item && item.values.has(normVal)) {
          matchedKeys.push(key);
        }
      }
    }

    return {
      rowIndex,
      row,
      matchedEntityId: matchedEntity?.core.id,
      matchedEntityName: matchedEntity?.core.name,
      matchedKeys,
    };
  });
}

function pickField(row: Record<string, string>, patterns: string[]): string | undefined {
  for (const [k, v] of Object.entries(row)) {
    const nk = normalizeText(k);
    if (patterns.some((p) => nk.includes(normalizeText(p))) && v.trim()) {
      return v.trim();
    }
  }
  return undefined;
}

export function applyDatabaseImport(
  entities: Entity[],
  previews: ResolutionPreview[],
  sourceName: string
): { updatedEntities: Entity[]; mergedCount: number; createdCount: number } {
  const now = new Date().toISOString();
  const next = entities.map((e) => ({
    ...e,
    identifiers: { ...e.identifiers, phones: [...e.identifiers.phones] },
    dynamicRecords: [...e.dynamicRecords],
  }));

  let mergedCount = 0;
  let createdCount = 0;

  previews.forEach((p, idx) => {
    const record: DynamicRecord = {
      id: generateId('dyn'),
      sourceName: sourceName.trim() || 'بيانات_مستوردة',
      importedAt: now,
      matchedBy: p.matchedKeys.length > 0 ? p.matchedKeys : undefined,
      fields: { ...p.row }, // Keep EVERY single column without discarding anything
    };

    if (p.matchedEntityId) {
      const target = next.find((e) => e.core.id === p.matchedEntityId);
      if (target) {
        target.dynamicRecords.unshift(record);
        // Enrich missing core identifiers gently without overwriting existing values
        const phone = pickField(p.row, ['هاتف', 'موبايل', 'phone', 'mobile', 'تليفون']);
        if (phone && !target.identifiers.phones.includes(phone)) {
          target.identifiers.phones.push(phone);
        }
        if (!target.identifiers.nationalId) {
          target.identifiers.nationalId = pickField(p.row, ['الرقم القومي', 'national', 'id_number', 'هويه']);
        }
        if (!target.identifiers.motherName) {
          target.identifiers.motherName = pickField(p.row, ['اسم الام', 'الام', 'mother']);
        }
        if (!target.identifiers.address) {
          target.identifiers.address = pickField(p.row, ['العنوان', 'address', 'السكن']);
        }
        mergedCount++;
        return;
      }
    }

    // Create new entity
    const inferredName =
      pickField(p.row, ['الاسم', 'name', 'الشخص', 'الموكل', 'full name']) ||
      Object.values(p.row).find((v) => v.trim().length > 1) ||
      `كيان مستورد ${idx + 1}`;
    const phone = pickField(p.row, ['هاتف', 'موبايل', 'phone', 'mobile', 'تليفون']);
    const newEntity: Entity = {
      core: {
        id: generateId('ent'),
        name: inferredName,
        type: 'person',
        status: 'active',
        roleLabel: 'مستورد من قاعدة خارجية',
        preferredLang: 'auto',
        createdAt: now,
      },
      identifiers: {
        nationalId: pickField(p.row, ['الرقم القومي', 'national', 'id_number', 'هويه']),
        phones: phone ? [phone] : [],
        address: pickField(p.row, ['العنوان', 'address', 'السكن']),
        birthDate: pickField(p.row, ['تاريخ الميلاد', 'birth', 'الميلاد']),
        motherName: pickField(p.row, ['اسم الام', 'الام', 'mother']),
        email: pickField(p.row, ['بريد', 'email', 'ايميل']),
      },
      modeFields: {},
      dynamicRecords: [record],
      notes: `تم إنشاء هذا السجل تلقائياً عند استيراد الملف: ${sourceName}.`,
      attachments: [],
      graphPos: { x: 260 + (idx % 4) * 220, y: 180 + Math.floor(idx / 4) * 200 },
      treePos: { x: 220 + (idx % 4) * 240, y: 740 + Math.floor(idx / 4) * 190 },
      generation: 2,
    };
    next.push(newEntity);
    createdCount++;
  });

  return { updatedEntities: next, mergedCount, createdCount };
}
