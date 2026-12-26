import { Entity, RelationEdge, WorkspacePreset } from '../types/schema';
import { CORE_IDENTIFIER_OPTIONS } from '../data/presets';
import { hashKey, type PeopleIndex } from './peopleIndex';
import { createPauser } from './slice';
import { normalizeText, compactValue, generateId } from './text';

/** A value shared by more entities than this (a city, a department) says nothing about a link. */
export const MAX_SHARED_ENTITIES = 25;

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

export function canonicalizeValue(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  // Normalize phone numbers & dense numeric codes by stripping separators
  const compactDigits = compactValue(trimmed);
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

interface Holder {
  entity: Entity;
  entry: DiscoveredFieldEntry;
}

/** One entry per person: a value that a person has in two fields is still one shared value. */
function holdersOf(value: string, people: Entity[], preset?: WorkspacePreset): Holder[] {
  const holders: Holder[] = [];
  for (const entity of new Set(people)) {
    const entry = extractEntityFieldEntries(entity, preset).find((e) => e.normalizedValue === value);
    if (entry) holders.push({ entity, entry });
  }
  return holders;
}

function describeLink(a: Holder, b: Holder, existingEdges: RelationEdge[]): DiscoveredLink {
  const [first, second] = a.entity.core.id < b.entity.core.id ? [a, b] : [b, a];
  const { rawValue, normalizedValue } = first.entry;
  const shortA = shortFieldLabel(first.entry.fieldLabel);
  return {
    id: `auto-${pairKey(first.entity.core.id, second.entity.core.id)}-${normalizedValue}`,
    sourceId: first.entity.core.id,
    targetId: second.entity.core.id,
    sourceName: first.entity.core.name,
    targetName: second.entity.core.name,
    fieldLabelA: first.entry.fieldLabel,
    fieldLabelB: second.entry.fieldLabel,
    value: rawValue,
    normalizedValue,
    suggestedRelationLabel: buildSuggestedLabel(first.entry.fieldLabel, second.entry.fieldLabel, rawValue),
    alreadyLinked: existingEdges.some((rel) => {
      const normLabel = canonicalizeValue(rel.label);
      return (
        normLabel.includes(normalizedValue) ||
        (normLabel.includes(normalizeText('تطابق')) && normLabel.includes(normalizeText(shortA)))
      );
    }),
    hasPairEdge: existingEdges.length > 0,
  };
}

/** Unlinked pairs first, then unlinked matches, then phones and official numbers. */
function byPriority(links: DiscoveredLink[]): DiscoveredLink[] {
  const score = (d: DiscoveredLink) => {
    const lbl = normalizeText(d.fieldLabelA);
    const strong = lbl.includes('هاتف') || lbl.includes('قومي') || lbl.includes('جواز');
    const medium = lbl.includes('ام') || lbl.includes('بريد') || lbl.includes('كود');
    return (!d.hasPairEdge ? 100 : !d.alreadyLinked ? 50 : 0) + (strong ? 20 : medium ? 10 : 0);
  };
  return links
    .map((link) => ({ link, score: score(link) }))
    .sort((a, b) => b.score - a.score)
    .map(({ link }) => link);
}

export type PersonLink = DiscoveredLink & {
  otherEntityId: string;
  otherEntityName: string;
  myFieldLabel: string;
  otherFieldLabel: string;
};

/** Everyone who shares a value with this person, in any field of either. */
export async function discoverLinksOf(
  entity: Entity,
  index: PeopleIndex,
  preset?: WorkspacePreset,
  signal?: AbortSignal
): Promise<PersonLink[]> {
  await index.prepareValues(signal);
  const links: DiscoveredLink[] = [];
  let edges: RelationEdge[] | undefined;
  const mine = new Map(extractEntityFieldEntries(entity, preset).map((e) => [e.normalizedValue, e]));
  for (const [value, entry] of mine) {
    const holding = index.maybeHolding(value);
    if (holding.length < 2 || holding.length > MAX_SHARED_ENTITIES) continue;
    for (const other of holdersOf(value, holding, preset)) {
      if (other.entity.core.id === entity.core.id) continue;
      edges ??= index.relationsOf(entity.core.id);
      const otherId = other.entity.core.id;
      const existing = edges.filter((r) => r.sourceId === otherId || r.targetId === otherId);
      links.push(describeLink({ entity, entry }, other, existing));
    }
  }
  return byPriority(links).map((d) => {
    const isSource = d.sourceId === entity.core.id;
    return {
      ...d,
      otherEntityId: isSource ? d.targetId : d.sourceId,
      otherEntityName: isSource ? d.targetName : d.sourceName,
      myFieldLabel: isSource ? d.fieldLabelA : d.fieldLabelB,
      otherFieldLabel: isSource ? d.fieldLabelB : d.fieldLabelA,
    };
  });
}

/** New links per run. Each is a stored record, so the rest waits for the next run. */
export const MAX_NEW_LINKS = 100_000;

/**
 * One suggested link for every pair in the whole database that shares a value and has no link yet.
 * All values that a pair shares go into that one link, so the map stays readable.
 */
export async function discoverNewLinks(
  index: PeopleIndex,
  preset?: WorkspacePreset,
  signal?: AbortSignal
): Promise<{ edges: RelationEdge[]; more: boolean }> {
  const pause = createPauser(signal);
  const linked = new Set<number>();
  for (const r of index.relations) {
    linked.add(hashKey(pairKey(r.sourceId, r.targetId)));
    await pause();
  }

  const byPair = new Map<string, DiscoveredLink[]>();
  let more = false;
  for await (const { hash, people } of index.sharedValues(MAX_SHARED_ENTITIES, signal)) {
    const values = new Set(extractEntityFieldEntries(people[0]).map((e) => e.normalizedValue));
    for (const value of values) {
      if (hashKey(value) !== hash) continue;
      const holders = holdersOf(value, people, preset);
      for (let i = 0; i < holders.length; i++) {
        for (let j = i + 1; j < holders.length; j++) {
          const pair = pairKey(holders[i].entity.core.id, holders[j].entity.core.id);
          if (linked.has(hashKey(pair))) continue;
          const found = byPair.get(pair);
          if (found) found.push(describeLink(holders[i], holders[j], []));
          else if (byPair.size < MAX_NEW_LINKS) byPair.set(pair, [describeLink(holders[i], holders[j], [])]);
          else more = true;
        }
      }
    }
  }

  const edges: RelationEdge[] = [];
  for (const found of byPair.values()) {
    const items = byPriority(found);
    const first = items[0];
    const labels = [...new Set(items.map((item) => shortFieldLabel(item.fieldLabelA)))];
    const details = items.map((item) => `${shortFieldLabel(item.fieldLabelA)}: ${item.value}`).join(' | ');
    edges.push({
      domain: 'default',
      id: generateId('rel-auto'),
      sourceId: first.sourceId,
      targetId: first.targetId,
      label:
        items.length === 1
          ? first.suggestedRelationLabel
          : `تطابق مشترك (${labels.slice(0, 2).join('، ')}${labels.length > 2 ? ` +${labels.length - 2}` : ''})`,
      strength: 'suspected',
      notes: `رابط مُكتشف تلقائياً عبر ${items.length} حقل مشترك: ${details}`,
    });
    await pause();
  }
  return { edges, more };
}
