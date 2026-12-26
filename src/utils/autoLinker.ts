import { Entity, RelationEdge, WorkspacePreset } from '../types/schema';
import { CORE_IDENTIFIER_OPTIONS } from '../data/presets';
import { normalizeText, generateId } from './text';

export interface DiscoveredFieldEntry {
  fieldKey: string;
  fieldLabel: string;
  rawValue: string;
  normalizedValue: string;
  sourceKind: 'identifier' | 'modeField' | 'dynamicRecord' | 'core';
}

export interface DiscoveredLink {
  id: string;
  sourceId: string;
  targetId: string;
  sourceName: string;
  targetName: string;
  fieldLabelA: string;
  fieldLabelB: string;
  value: string;
  normalizedValue: string;
  suggestedRelationLabel: string;
  alreadyLinked: boolean;
  hasPairEdge: boolean;
}

const NOISE_VALUES = new Set(
  [
    'نعم',
    'لا',
    'نشط',
    'حي',
    'متوفي',
    'متوفى',
    'مغلق',
    'مؤرشف',
    'مؤرشفه',
    'مؤرشفة',
    'موثوق',
    'جاري',
    'جاريه',
    'جارية',
    'ذكر',
    'انثي',
    'أنثى',
    'غير محدد',
    'غير منطبق',
    'غير متاح',
    'لا يوجد',
    'فارغ',
    'true',
    'false',
    'yes',
    'no',
    'null',
    'none',
    'n/a',
    'na',
    'active',
    'inactive',
    'pending',
    'closed',
    'archived',
    'male',
    'female',
    'alive',
    'deceased',
    'suspect',
    'trusted',
  ].map((s) => normalizeText(s))
);

const CORE_LABEL_MAP: Record<string, string> = {
  ...Object.fromEntries(CORE_IDENTIFIER_OPTIONS.map((o) => [o.key, o.label])),
  deathDate: 'تاريخ الوفاة',
};

const KNOWN_MODE_FIELD_LABELS: Record<string, string> = {
  legalRole: 'الصفة القانونية',
  courtCircle: 'المحكمة / الدائرة',
  powerOfAttorney: 'رقم التوكيل',
  sessionDate: 'تاريخ الجلسة',
  sourceRole: 'صفة المصدر',
  reliability: 'درجة الموثوقية',
  criminalStatus: 'الحالة الجنائية',
  linkedEvidence: 'الدليل المرتبط',
  location: 'الموقع / المنطقة',
  department: 'الإدارة / القسم',
  jobTitle: 'المسمى الوظيفي',
  employeeCode: 'كود الموظف',
  employmentStatus: 'الحالة الوظيفية',
  contractType: 'نوع العقد',
};

function canonicalizeValue(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  // Normalize phone numbers & dense numeric codes by stripping separators
  const compactDigits = trimmed.replace(/[\s\-_()/\\.+]/g, '');
  if (/^\d{5,}$/.test(compactDigits)) {
    return compactDigits;
  }
  return normalizeText(trimmed).replace(/\s+/g, ' ');
}

function isUsefulValue(raw: string, normalized: string): boolean {
  if (!normalized) return false;
  if (raw.trim() === '—' || raw.trim() === '-') return false;
  if (NOISE_VALUES.has(normalized)) return false;
  // Pure numeric codes need at least 5 digits to avoid matching small counts/percentages
  if (/^\d+$/.test(normalized)) {
    return normalized.length >= 5;
  }
  return normalized.length >= 4;
}

function resolveModeFieldLabel(key: string, preset?: WorkspacePreset): string {
  const customMatch = preset?.customFields?.find((f) => f.key === key);
  if (customMatch?.label) return customMatch.label;
  return KNOWN_MODE_FIELD_LABELS[key] || key;
}

export function extractEntityFieldEntries(
  entity: Entity,
  preset?: WorkspacePreset
): DiscoveredFieldEntry[] {
  const entries: DiscoveredFieldEntry[] = [];

  const push = (
    fieldKey: string,
    fieldLabel: string,
    val: unknown,
    sourceKind: DiscoveredFieldEntry['sourceKind']
  ) => {
    if (val === null || val === undefined) return;
    if (typeof val === 'boolean') return;
    if (Array.isArray(val)) {
      val.forEach((item) => push(fieldKey, fieldLabel, item, sourceKind));
      return;
    }
    const rawValue = String(val).trim();
    if (!rawValue) return;
    const normalizedValue = canonicalizeValue(rawValue);
    if (!isUsefulValue(rawValue, normalizedValue)) return;
    entries.push({ fieldKey, fieldLabel, rawValue, normalizedValue, sourceKind });
  };

  // All identifiers (known + arbitrary dynamic identifier keys)
  Object.entries(entity.identifiers || {}).forEach(([k, v]) => {
    const label = CORE_LABEL_MAP[k] || k;
    push(`id:${k}`, label, v, 'identifier');
  });

  // All custom modeFields
  Object.entries(entity.modeFields || {}).forEach(([k, v]) => {
    const label = resolveModeFieldLabel(k, preset);
    push(`mode:${k}`, label, v, 'modeField');
  });

  // All imported schema-less dynamicRecords columns
  (entity.dynamicRecords || []).forEach((rec) => {
    Object.entries(rec.fields || {}).forEach(([k, v]) => {
      push(`dyn:${rec.sourceName}:${k}`, `${k} (${rec.sourceName})`, v, 'dynamicRecord');
    });
  });

  return entries;
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

/**
 * Cleanly shorten dynamic record label e.g. "اسم الأم (سجل.csv)" -> "اسم الأم"
 */
function shortFieldLabel(label: string): string {
  const idx = label.indexOf(' (');
  return idx > 0 ? label.slice(0, idx) : label;
}

function buildSuggestedLabel(fieldLabelA: string, fieldLabelB: string, value: string): string {
  const shortA = shortFieldLabel(fieldLabelA);
  const shortB = shortFieldLabel(fieldLabelB);
  const labelPart = shortA === shortB ? shortA : `${shortA} / ${shortB}`;
  const trimmedVal = value.length > 26 ? `${value.slice(0, 24)}…` : value;
  return `تطابق ${labelPart}: ${trimmedVal}`;
}

/**
 * Scan EVERY entity across ALL fields (identifiers, modeFields, dynamicRecords)
 * and return every discovered cross-entity match.
 */
export function discoverAllLinks(
  entities: Entity[],
  relations: RelationEdge[],
  preset?: WorkspacePreset
): DiscoveredLink[] {
  if (entities.length < 2) return [];

  // Index normalized values -> list of (entity, entry)
  const invertedIndex = new Map<
    string,
    Array<{ entity: Entity; entry: DiscoveredFieldEntry }>
  >();

  entities.forEach((entity) => {
    const entries = extractEntityFieldEntries(entity, preset);
    entries.forEach((entry) => {
      const list = invertedIndex.get(entry.normalizedValue);
      if (list) list.push({ entity, entry });
      else invertedIndex.set(entry.normalizedValue, [{ entity, entry }]);
    });
  });

  // Pre-compute existing pair edges for O(1) lookup
  const pairEdgesMap = new Map<string, RelationEdge[]>();
  relations.forEach((rel) => {
    const pk = pairKey(rel.sourceId, rel.targetId);
    const list = pairEdgesMap.get(pk);
    if (list) list.push(rel);
    else pairEdgesMap.set(pk, [rel]);
  });

  const seenPairValues = new Set<string>();
  const discovered: DiscoveredLink[] = [];

  invertedIndex.forEach((bucket, normalizedValue) => {
    if (bucket.length < 2) return;

    // Avoid exploding links if a single generic city/value matches almost everyone (>60% of large DB)
    const uniqueEntityIds = new Set(bucket.map((b) => b.entity.core.id));
    if (uniqueEntityIds.size < 2) return;
    if (entities.length >= 12 && uniqueEntityIds.size > Math.max(8, entities.length * 0.6)) {
      return;
    }

    for (let i = 0; i < bucket.length; i++) {
      for (let j = i + 1; j < bucket.length; j++) {
        const a = bucket[i];
        const b = bucket[j];
        if (a.entity.core.id === b.entity.core.id) continue;

        const isOrdered = a.entity.core.id < b.entity.core.id;
        const first = isOrdered ? a : b;
        const second = isOrdered ? b : a;
        const pk = pairKey(first.entity.core.id, second.entity.core.id);
        const dedupKey = `${pk}::${normalizedValue}`;
        if (seenPairValues.has(dedupKey)) continue;
        seenPairValues.add(dedupKey);

        const existingEdges = pairEdgesMap.get(pk) || [];
        const hasPairEdge = existingEdges.length > 0;
        const shortA = shortFieldLabel(first.entry.fieldLabel);
        const alreadyLinked = existingEdges.some((rel) => {
          const normLabel = canonicalizeValue(rel.label);
          return (
            normLabel.includes(normalizedValue) ||
            (normLabel.includes(normalizeText('تطابق')) &&
              normLabel.includes(normalizeText(shortA)))
          );
        });

        discovered.push({
          id: `auto-${pk}-${normalizedValue.slice(0, 16)}`,
          sourceId: first.entity.core.id,
          targetId: second.entity.core.id,
          sourceName: first.entity.core.name,
          targetName: second.entity.core.name,
          fieldLabelA: first.entry.fieldLabel,
          fieldLabelB: second.entry.fieldLabel,
          value: first.entry.rawValue,
          normalizedValue,
          suggestedRelationLabel: buildSuggestedLabel(
            first.entry.fieldLabel,
            second.entry.fieldLabel,
            first.entry.rawValue
          ),
          alreadyLinked,
          hasPairEdge,
        });
      }
    }
  });

  // Prioritize unlinked pairs first, then unlinked exact matches, then identifiers/phones/nationalIds
  const priorityScore = (d: DiscoveredLink) => {
    let score = 0;
    if (!d.hasPairEdge) score += 100;
    else if (!d.alreadyLinked) score += 50;
    const lbl = normalizeText(d.fieldLabelA);
    if (lbl.includes('هاتف') || lbl.includes('قومي') || lbl.includes('جواز')) score += 20;
    else if (lbl.includes('ام') || lbl.includes('بريد') || lbl.includes('كود')) score += 10;
    return score;
  };

  return discovered.sort((a, b) => priorityScore(b) - priorityScore(a));
}

/**
 * Return all discovered cross-field matches involving a single entity.
 */
export function discoverLinksForEntity(
  entityId: string,
  entities: Entity[],
  relations: RelationEdge[],
  preset?: WorkspacePreset
): Array<
  DiscoveredLink & {
    otherEntityId: string;
    otherEntityName: string;
    myFieldLabel: string;
    otherFieldLabel: string;
  }
> {
  return discoverAllLinks(entities, relations, preset)
    .filter((d) => d.sourceId === entityId || d.targetId === entityId)
    .map((d) => {
      const isSource = d.sourceId === entityId;
      return {
        ...d,
        otherEntityId: isSource ? d.targetId : d.sourceId,
        otherEntityName: isSource ? d.targetName : d.sourceName,
        myFieldLabel: isSource ? d.fieldLabelA : d.fieldLabelB,
        otherFieldLabel: isSource ? d.fieldLabelB : d.fieldLabelA,
      };
    });
}

/**
 * Materialize discovered cross-field links into RelationEdge objects.
 * Groups multiple shared fields between the same unlinked pair into ONE clean edge
 * so the map remains uncluttered and highly readable.
 */
export function materializeAutoLinks(
  discovered: DiscoveredLink[],
  existingRelations: RelationEdge[],
  mode: 'new_pairs' | 'all_unlinked' = 'new_pairs'
): RelationEdge[] {
  const existingPairs = new Set(existingRelations.map((r) => pairKey(r.sourceId, r.targetId)));
  const candidates = discovered.filter((d) =>
    mode === 'new_pairs' ? !d.hasPairEdge && !existingPairs.has(pairKey(d.sourceId, d.targetId)) : !d.alreadyLinked
  );

  if (mode === 'all_unlinked') {
    return candidates.map((d) => ({
      domain: 'default',
      id: generateId('rel-auto'),
      sourceId: d.sourceId,
      targetId: d.targetId,
      label: d.suggestedRelationLabel,
      strength: 'suspected',
      notes: `رابط مُكتشف تلقائياً نتيجة تطابق القيمة «${d.value}» بين (${d.fieldLabelA}) و(${d.fieldLabelB}).`,
    }));
  }

  // Group by pair so each newly connected pair gets 1 crisp summary edge
  const grouped = new Map<string, DiscoveredLink[]>();
  candidates.forEach((d) => {
    const pk = pairKey(d.sourceId, d.targetId);
    const list = grouped.get(pk);
    if (list) list.push(d);
    else grouped.set(pk, [d]);
  });

  const newEdges: RelationEdge[] = [];
  grouped.forEach((items) => {
    const first = items[0];
    const uniqueLabels = Array.from(
      new Set(items.map((item) => shortFieldLabel(item.fieldLabelA)))
    );
    const label =
      items.length === 1
        ? first.suggestedRelationLabel
        : `تطابق مشترك (${uniqueLabels.slice(0, 2).join('، ')}${uniqueLabels.length > 2 ? ` +${uniqueLabels.length - 2}` : ''})`;
    const details = items
      .map((item) => `${shortFieldLabel(item.fieldLabelA)}: ${item.value}`)
      .join(' | ');

    newEdges.push({
      domain: 'default',
      id: generateId('rel-auto'),
      sourceId: first.sourceId,
      targetId: first.targetId,
      label,
      strength: 'suspected',
      notes: `رابط مُكتشف تلقائياً عبر ${items.length} حقل مشترك: ${details}`,
    });
  });

  return newEdges;
}
