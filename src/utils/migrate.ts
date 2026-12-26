import { DEFAULT_CUSTOM_PRESET } from '../data/presets';
import { AppState, ArchivedSnapshot, CaseFile, Entity, RelationEdge, WorkspacePreset } from '../types/schema';

type Raw = Record<string, unknown>;

const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v.filter(isObject) as T[]) : []);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

function normalizeEntity(raw: Raw): Entity {
  const core = raw.core as Raw | undefined;
  if (!isObject(core) || !core.id || typeof core.name !== 'string') {
    throw new Error('سجل كيان بدون معرّف أو اسم');
  }
  const entity = raw as unknown as Entity;
  const identifiers = isObject(raw.identifiers) ? raw.identifiers : {};
  return {
    ...entity,
    core: {
      ...entity.core,
      id: String(core.id),
      roleLabel: text(core.roleLabel),
      photo: entity.core.photo?.replace(/^\/src\/assets\/images\//, '/portraits/'),
    },
    identifiers: { ...identifiers, phones: strings(identifiers.phones) },
    modeFields: isObject(raw.modeFields) ? (raw.modeFields as Record<string, string>) : {},
    dynamicRecords: list<Entity['dynamicRecords'][number]>(raw.dynamicRecords).map((r) => ({
      ...r,
      fields: isObject(r.fields) ? r.fields : {},
    })),
    notes: text(raw.notes),
    attachments: strings(raw.attachments),
    ...(raw.mergedIds ? { mergedIds: strings(raw.mergedIds) } : {}),
  };
}

function normalizeCase(raw: Raw): CaseFile {
  if (!raw.id) throw new Error('ملف بدون معرّف');
  return {
    ...(raw as unknown as CaseFile),
    title: text(raw.title),
    referenceNumber: text(raw.referenceNumber),
    summary: text(raw.summary),
    category: text(raw.category),
    entityIds: strings(raw.entityIds),
    timeline: list(raw.timeline),
    attachments: strings(raw.attachments),
    modeFields: isObject(raw.modeFields) ? (raw.modeFields as Record<string, string>) : {},
  };
}

export const normalizeEntities = (raw: unknown): Entity[] => list<Raw>(raw).map(normalizeEntity);

export const normalizeRelations = (raw: unknown): RelationEdge[] =>
  list<RelationEdge>(raw).filter((r) => r.id && r.sourceId && r.targetId);

function normalizePreset(raw: unknown): WorkspacePreset {
  const preset = isObject(raw) ? (raw as unknown as Partial<WorkspacePreset>) : {};
  const orDefault = <K extends keyof WorkspacePreset>(key: K): WorkspacePreset[K] => {
    const value = preset[key];
    return Array.isArray(value) && value.length > 0 ? (value as WorkspacePreset[K]) : DEFAULT_CUSTOM_PRESET[key];
  };
  const labels = { ...DEFAULT_CUSTOM_PRESET.labels, ...preset.labels };
  // The name that earlier versions gave when the user had not chosen one.
  if (labels.cases === 'الملفات والقضايا') labels.cases = DEFAULT_CUSTOM_PRESET.labels.cases;
  return {
    ...DEFAULT_CUSTOM_PRESET,
    ...preset,
    id: 'custom',
    labels,
    primaryIdentifiers: Array.isArray(preset.primaryIdentifiers)
      ? preset.primaryIdentifiers
      : DEFAULT_CUSTOM_PRESET.primaryIdentifiers,
    customFields: orDefault('customFields'),
    relationSuggestions: orDefault('relationSuggestions'),
    defaultCategories: orDefault('defaultCategories'),
  };
}

/** Accepts data of any earlier version, or a backup file. Throws when it is not workspace data. */
export function normalizeState(raw: unknown): AppState {
  if (!isObject(raw) || !Array.isArray(raw.entities) || !Array.isArray(raw.cases)) {
    throw new Error('الملف لا يحتوي على بيانات مِحور');
  }
  return {
    activeMode: 'custom',
    customPreset: normalizePreset(raw.customPreset),
    entities: normalizeEntities(raw.entities),
    relations: normalizeRelations(raw.relations),
    cases: list<Raw>(raw.cases).map(normalizeCase),
    archivedSnapshots: list<Raw>(raw.archivedSnapshots).map((snap) => ({
      ...(snap as unknown as ArchivedSnapshot),
      outcome: text(snap.outcome),
      caseData: normalizeCase(isObject(snap.caseData) ? snap.caseData : {}),
      entitiesSnapshot: list<Raw>(snap.entitiesSnapshot).map(normalizeEntity),
      relationsSnapshot: list(snap.relationsSnapshot),
    })),
    trash: list<Raw>(raw.trash).map((t) => ({
      deletedAt: text(t.deletedAt),
      entity: normalizeEntity(isObject(t.entity) ? t.entity : {}),
      relations: list(t.relations),
      caseIds: strings(t.caseIds),
    })),
    searchHistory: list(raw.searchHistory),
    pendingEntries: list<AppState['pendingEntries'][number]>(raw.pendingEntries).map((p) => ({
      ...p,
      entity: normalizeEntity(p.entity as unknown as Raw),
    })),
    modificationRequests: list(raw.modificationRequests),
    auditLog: list(raw.auditLog),
    nextRefNumber: Number.isFinite(raw.nextRefNumber) ? Number(raw.nextRefNumber) : 1042,
    darkMode: Boolean(raw.darkMode),
    onboardingCompleted: Boolean(raw.onboardingCompleted),
    lastUpdated: text(raw.lastUpdated),
    lastBackupAt: typeof raw.lastBackupAt === 'string' ? raw.lastBackupAt : undefined,
  };
}
