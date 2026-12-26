/** Staff submissions: how they reach the admin's data, and how an edit request finds its record. */
import { AppState, AuditLogEntry, Entity, ModificationRequest, PendingEntry } from '../types/schema';
import { compactValue, generateId } from './text';

export type StaffSubmission =
  | { kind: 'entry'; entry: PendingEntry }
  | { kind: 'modification'; request: ModificationRequest };

/** For each reference, the one record it points to. Left out when there is none, or more than one. */
function findByReferences(state: AppState, references: string[]): Map<string, Entity> {
  const found = new Map<string, Entity[]>(references.map((r) => [compactValue(r), []]));
  found.delete('');
  if (found.size === 0) return new Map();
  const submittedAs = new Map(state.pendingEntries.map((p) => [p.entity.core.id, compactValue(p.referenceId)]));
  for (const e of state.entities) {
    const keys = new Set<string>();
    for (const id of [e.core.id, ...(e.mergedIds ?? [])]) keys.add(submittedAs.get(id) ?? '');
    for (const v of [e.identifiers.code, e.identifiers.nationalId, e.modeFields.employeeCode, e.core.id]) {
      if (v) keys.add(compactValue(v));
    }
    for (const key of keys) found.get(key)?.push(e);
  }
  return new Map([...found].filter(([, people]) => people.length === 1).map(([key, people]) => [key, people[0]]));
}

/** The one record a reference points to. Undefined when there is none, or more than one. */
export function findByReference(state: AppState, reference: string): Entity | undefined {
  return findByReferences(state, [reference]).get(compactValue(reference));
}

export function readField(entity: Entity, key: string): string {
  switch (key) {
    case 'phone':
      return entity.identifiers.phones.join('، ');
    case 'name':
      return entity.core.name;
    case 'notes':
      return entity.notes;
    case 'nationalId':
    case 'motherName':
    case 'address':
    case 'email':
      return entity.identifiers[key] ?? '';
    default:
      return entity.modeFields[key] ?? '';
  }
}

export function writeField(entity: Entity, key: string, value: string): Entity {
  switch (key) {
    case 'phone': {
      const phones = value
        .split(/[,،\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      return { ...entity, identifiers: { ...entity.identifiers, phones } };
    }
    case 'name':
      return { ...entity, core: { ...entity.core, name: value } };
    case 'notes':
      return { ...entity, notes: value };
    case 'nationalId':
    case 'motherName':
    case 'address':
    case 'email':
      return { ...entity, identifiers: { ...entity.identifiers, [key]: value } };
    default:
      return { ...entity, modeFields: { ...entity.modeFields, [key]: value } };
  }
}

export function auditEntry(actor: string, action: string, details: string, timestamp?: string): AuditLogEntry {
  return { id: generateId('aud'), timestamp: timestamp ?? new Date().toISOString(), actor, action, details };
}

export function mergeSubmissions(state: AppState, submissions: StaffSubmission[]): AppState {
  let next = state;
  // One pass over everyone, not one for each request. New entries are not live people yet.
  const targets = findByReferences(
    state,
    submissions.flatMap((s) => (s.kind === 'modification' ? [s.request.referenceId] : []))
  );
  for (const s of submissions) {
    // The name is typed by hand, so the log says that it is a claim made by staff.
    if (s.kind === 'entry') {
      const { entry } = s;
      next = {
        ...next,
        pendingEntries: [entry, ...next.pendingEntries],
        auditLog: [
          auditEntry(
            `موظف: ${entry.submittedBy}`,
            'إدخال سجل جديد (قيد المراجعة)',
            `تم حفظ السجل ${entry.referenceId} في قائمة الانتظار.`,
            entry.submittedAt
          ),
          ...next.auditLog,
        ],
      };
    } else {
      const { request } = s;
      const target = targets.get(compactValue(request.referenceId));
      next = {
        ...next,
        modificationRequests: [
          {
            ...request,
            targetEntityId: target?.core.id,
            targetEntityName: target?.core.name,
            originalValue: target ? readField(target, request.fieldKey) : '',
          },
          ...next.modificationRequests,
        ],
        auditLog: [
          auditEntry(
            `موظف: ${request.submittedBy}`,
            'طلب تعديل سجل سابق',
            `طلب تعديل «${request.fieldLabel}» للسجل ${request.referenceId}.`,
            request.submittedAt
          ),
          ...next.auditLog,
        ],
      };
    }
  }
  return next;
}

/** Applies a request to its record, or returns null when the record cannot be determined. */
export function applyModification(state: AppState, request: ModificationRequest): AppState | null {
  const target = request.targetEntityId
    ? state.entities.find((e) => e.core.id === request.targetEntityId)
    : findByReference(state, request.referenceId);
  if (!target) return null;
  return {
    ...state,
    entities: state.entities.map((e) =>
      e === target ? writeField(e, request.fieldKey, request.requestedValue) : e
    ),
    modificationRequests: state.modificationRequests.map((m) =>
      m.id === request.id
        ? { ...m, status: 'approved', targetEntityId: target.core.id, targetEntityName: target.core.name }
        : m
    ),
  };
}
