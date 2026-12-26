/** Operations on people that must also keep relations, cases and the trash consistent. */
import { AppState, Entity, RelationEdge } from '../types/schema';
import { createPauser } from './slice';
import { compactValue, generateId, normalizeText } from './text';

const touches = (r: RelationEdge, id: string) => r.sourceId === id || r.targetId === id;

export function trashEntity(state: AppState, id: string): AppState {
  const entity = state.entities.find((e) => e.core.id === id);
  if (!entity) return state;
  return {
    ...state,
    entities: state.entities.filter((e) => e !== entity),
    relations: state.relations.filter((r) => !touches(r, id)),
    cases: state.cases.map((c) =>
      c.entityIds.includes(id) ? { ...c, entityIds: c.entityIds.filter((x) => x !== id) } : c
    ),
    trash: [
      {
        deletedAt: new Date().toISOString(),
        entity,
        relations: state.relations.filter((r) => touches(r, id)),
        caseIds: state.cases.filter((c) => c.entityIds.includes(id)).map((c) => c.id),
      },
      ...state.trash,
    ],
  };
}

export function restoreEntity(state: AppState, id: string): AppState {
  const item = state.trash.find((t) => t.entity.core.id === id);
  if (!item) return state;
  const entities = [...state.entities.filter((e) => e.core.id !== id), item.entity];
  const live = new Set(entities.map((e) => e.core.id));
  const isLive = (r: RelationEdge) => live.has(r.sourceId) && live.has(r.targetId);
  const waiting = item.relations.filter((r) => !isLive(r));
  return {
    ...state,
    entities,
    relations: [...state.relations, ...item.relations.filter(isLive)],
    cases: state.cases.map((c) =>
      item.caseIds.includes(c.id) && !c.entityIds.includes(id) ? { ...c, entityIds: [...c.entityIds, id] } : c
    ),
    // A link to someone who is still in the trash comes back when that person does.
    trash: state.trash
      .filter((t) => t !== item)
      .map((t) => {
        const own = waiting.filter((r) => touches(r, t.entity.core.id));
        return own.length > 0 ? { ...t, relations: [...t.relations, ...own] } : t;
      }),
  };
}

export type DuplicateReason = 'nationalId' | 'passport' | 'name';

export interface DuplicatePair {
  keep: Entity;
  drop: Entity;
  reason: DuplicateReason;
}

const idOf = (e: Entity, key: 'nationalId' | 'passport') => compactValue(e.identifiers[key] || '');

/** True when an official number says that these are two different people. */
export function haveDifferentIds(a: Entity, b: Entity): boolean {
  return (['nationalId', 'passport'] as const).some((key) => {
    const [x, y] = [idOf(a, key), idOf(b, key)];
    return Boolean(x && y && x !== y);
  });
}

/** Suggestions only: a shared name is not proof, so the admin decides. */
export async function findDuplicates(entities: readonly Entity[], signal?: AbortSignal): Promise<DuplicatePair[]> {
  const pause = createPauser(signal);
  const pairs = new Map<string, DuplicatePair>();
  const keyOf: Record<DuplicateReason, (e: Entity) => string> = {
    nationalId: (e) => idOf(e, 'nationalId'),
    passport: (e) => idOf(e, 'passport'),
    name: (e) => normalizeText(e.core.name).replace(/\s+/g, ' '),
  };
  for (const reason of Object.keys(keyOf) as DuplicateReason[]) {
    const seen = new Map<string, Entity>();
    for (const entity of entities) {
      await pause();
      const key = keyOf[reason](entity);
      if (!key) continue;
      const group = `${entity.core.type}|${key}`;
      const first = seen.get(group);
      if (!first) {
        seen.set(group, entity);
        continue;
      }
      const pairKey = `${first.core.id}|${entity.core.id}`;
      if (pairs.has(pairKey) || (reason === 'name' && haveDifferentIds(first, entity))) continue;
      pairs.set(pairKey, { keep: first, drop: entity, reason });
    }
  }
  return [...pairs.values()];
}

const FIELD_LABELS: Record<string, string> = {
  nationalId: 'الرقم القومي',
  passport: 'رقم جواز السفر',
  email: 'البريد الإلكتروني',
  address: 'العنوان',
  birthDate: 'تاريخ الميلاد',
  deathDate: 'تاريخ الوفاة',
  motherName: 'اسم الأم',
  code: 'الكود المرجعي',
};

function mergeTwo(keep: Entity, drop: Entity): Entity {
  // Values that lose against the kept record are stored as an attached record, never dropped.
  const lost: Record<string, string> = {};
  const fill = <T extends Record<string, unknown>>(base: T, extra: T, labels: Record<string, string>): T => {
    const merged: Record<string, unknown> = { ...base };
    for (const [key, value] of Object.entries(extra)) {
      if (value === undefined || value === null || value === '' || Array.isArray(value)) continue;
      if (!merged[key]) merged[key] = value;
      else if (String(merged[key]) !== String(value)) lost[labels[key] ?? key] = String(value);
    }
    return merged as T;
  };

  const identifiers = fill(keep.identifiers, drop.identifiers, FIELD_LABELS);
  const modeFields = fill(keep.modeFields, drop.modeFields, {});
  if (keep.core.name !== drop.core.name) lost['الاسم'] = drop.core.name;
  if (drop.core.roleLabel && drop.core.roleLabel !== keep.core.roleLabel) lost['الصفة'] = drop.core.roleLabel;
  const phones = new Map([...drop.identifiers.phones, ...keep.identifiers.phones].map((p) => [compactValue(p), p]));

  return {
    ...keep,
    core: { ...keep.core, nameEn: keep.core.nameEn || drop.core.nameEn, photo: keep.core.photo || drop.core.photo },
    identifiers: { ...identifiers, phones: [...phones.values()] },
    modeFields,
    dynamicRecords: [
      ...(Object.keys(lost).length > 0
        ? [
            {
              id: generateId('dyn-merge'),
              sourceName: `سجل مدموج: ${drop.core.name}`,
              importedAt: new Date().toISOString(),
              fields: lost,
            },
          ]
        : []),
      ...keep.dynamicRecords,
      ...drop.dynamicRecords,
    ],
    notes: [...new Set([keep.notes, drop.notes].filter(Boolean))].join('\n\n'),
    attachments: [...new Set([...keep.attachments, ...drop.attachments])],
    mergedIds: [...(keep.mergedIds ?? []), drop.core.id, ...(drop.mergedIds ?? [])],
  };
}

export function mergeEntities(state: AppState, keepId: string, dropId: string): AppState {
  const keep = state.entities.find((e) => e.core.id === keepId);
  const drop = state.entities.find((e) => e.core.id === dropId);
  if (!keep || !drop || keep === drop) return state;

  const moved = (id: string) => (id === dropId ? keepId : id);
  const moveEdge = (r: RelationEdge): RelationEdge =>
    touches(r, dropId) ? { ...r, sourceId: moved(r.sourceId), targetId: moved(r.targetId) } : r;

  const seen = new Set<string>();
  const relations = state.relations.map(moveEdge).filter((r, i) => {
    const key = `${r.sourceId}|${r.targetId}|${r.label}`;
    const repeated = seen.has(key);
    seen.add(key);
    // Only links the merge changed may go: the rest is not ours to clean up.
    return r === state.relations[i] || (r.sourceId !== r.targetId && !repeated);
  });

  return {
    ...state,
    entities: state.entities
      .filter((e) => e !== drop)
      .map((e) => (e === keep ? mergeTwo(keep, drop) : e.managerId === dropId ? { ...e, managerId: keepId } : e)),
    relations,
    cases: state.cases.map((c) =>
      c.entityIds.includes(dropId) ? { ...c, entityIds: [...new Set(c.entityIds.map(moved))] } : c
    ),
    trash: state.trash.map((t) => ({ ...t, relations: t.relations.map(moveEdge) })),
    modificationRequests: state.modificationRequests.map((m) =>
      m.targetEntityId === dropId ? { ...m, targetEntityId: keepId, targetEntityName: keep.core.name } : m
    ),
  };
}

/** Links from one person to another over the fewest steps. Null when nothing connects them. */
export async function shortestPath(
  relations: readonly RelationEdge[],
  fromId: string,
  toId: string,
  signal?: AbortSignal
): Promise<RelationEdge[] | null> {
  const pause = createPauser(signal);
  const byEntity = new Map<string, RelationEdge[]>();
  for (const r of relations) {
    await pause();
    for (const id of [r.sourceId, r.targetId]) {
      const list = byEntity.get(id);
      if (list) list.push(r);
      else byEntity.set(id, [r]);
    }
  }
  const cameBy = new Map<string, { edge: RelationEdge; from: string } | null>([[fromId, null]]);
  const queue = [fromId];
  for (const id of queue) {
    await pause();
    if (id === toId) break;
    for (const edge of byEntity.get(id) ?? []) {
      const next = edge.sourceId === id ? edge.targetId : edge.sourceId;
      if (cameBy.has(next)) continue;
      cameBy.set(next, { edge, from: id });
      queue.push(next);
    }
  }
  if (!cameBy.has(toId)) return null;
  const path: RelationEdge[] = [];
  for (let step = cameBy.get(toId); step; step = cameBy.get(step.from)) path.unshift(step.edge);
  return path;
}
