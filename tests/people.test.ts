import { expect, test } from 'bun:test';
import * as XLSX from 'xlsx';
import { EMPTY_STATE } from '../src/data/seed';
import { AppState, Entity, RelationEdge } from '../src/types/schema';
import { readImportTables } from '../src/utils/bigDbFormats';
import { normalizeState } from '../src/utils/migrate';
import { findDuplicates, mergeEntities, restoreEntity, shortestPath, trashEntity } from '../src/utils/people';
import { daysUntil, dueCases, needsBackup } from '../src/utils/reminders';
import { findByReference } from '../src/utils/requests';

const person = (id: string, name = id, identifiers = {}): Entity => ({
  core: { id, name, type: 'person', status: 'active', roleLabel: '', createdAt: '' },
  identifiers: { phones: [], ...identifiers },
  modeFields: {},
  dynamicRecords: [],
  notes: '',
  attachments: [],
});
const edge = (sourceId: string, targetId: string, label = 'x'): RelationEdge => ({
  id: `${sourceId}-${targetId}-${label}`,
  sourceId,
  targetId,
  label,
  strength: 'confirmed',
});
const state = (over: Record<string, unknown>): AppState => normalizeState({ ...EMPTY_STATE, ...over });
const ids = (s: AppState) => s.relations.map((r) => r.id).sort();

test('restoring brings back links and cases, whatever the order', () => {
  const start = state({
    entities: ['a', 'b', 'c'].map((id) => person(id)),
    relations: [edge('a', 'b'), edge('b', 'c')],
    cases: [{ id: 'k', status: 'active', entityIds: ['a', 'b'] }],
  });
  const empty = trashEntity(trashEntity(start, 'a'), 'b');
  expect(ids(empty)).toEqual([]);
  expect(empty.cases[0].entityIds).toEqual([]);
  // The trash must survive saving and loading.
  for (const order of [['a', 'b'], ['b', 'a']]) {
    const back = order.reduce(restoreEntity, normalizeState(JSON.parse(JSON.stringify(empty))));
    expect(ids(back)).toEqual(ids(start));
    expect(back.cases[0].entityIds.sort()).toEqual(['a', 'b']);
    expect(back.trash).toEqual([]);
  }
});

test('merging moves everything and loses no value', () => {
  const start = state({
    entities: [
      person('a', 'علي حسن', { nationalId: '1', phones: ['010-1'], address: 'القاهرة' }),
      person('b', 'على حسن', { nationalId: '1', phones: ['0101', '0102'], address: 'الجيزة', email: 'x@y' }),
      person('c'),
    ],
    relations: [edge('a', 'c'), edge('b', 'c'), edge('a', 'b'), edge('c', 'b', 'y')],
    cases: [{ id: 'k', status: 'active', entityIds: ['a', 'b'] }],
    pendingEntries: [{ id: 'p', referenceId: '#7', status: 'approved', entity: person('b') }],
  });
  const merged = mergeEntities(start, 'a', 'b');
  const kept = merged.entities.find((e) => e.core.id === 'a')!;
  expect(merged.entities.length).toBe(2);
  expect(kept.identifiers).toMatchObject({ phones: ['010-1', '0102'], address: 'القاهرة', email: 'x@y' });
  expect(kept.dynamicRecords[0].fields).toEqual({ العنوان: 'الجيزة', الاسم: 'على حسن' });
  expect(merged.relations.map((r) => [r.sourceId, r.targetId, r.label])).toEqual([
    ['a', 'c', 'x'],
    ['c', 'a', 'y'],
  ]);
  expect(merged.cases[0].entityIds).toEqual(['a']);
  expect(findByReference(merged, '#7')?.core.id).toBe('a');
});

test('duplicates: a shared name with different IDs is not one', async () => {
  const pairs = await findDuplicates([
    person('a', 'أحمد علي', { nationalId: '١٢٣' }),
    person('b', 'احمد  على', { nationalId: '456' }),
    person('c', 'آخر', { nationalId: '123' }),
    person('d', 'احمد علي'),
  ]);
  expect(pairs.map((p) => [p.keep.core.id, p.drop.core.id, p.reason])).toEqual([
    ['a', 'c', 'nationalId'],
    ['a', 'd', 'name'],
  ]);
});

test('shortest path follows links in both directions', async () => {
  const links = [edge('a', 'b'), edge('c', 'b'), edge('c', 'd'), edge('a', 'e'), edge('e', 'd'), edge('y', 'z')];
  expect((await shortestPath(links, 'd', 'a'))?.map((r) => r.id)).toEqual(['e-d-x', 'a-e-x']);
  expect(await shortestPath(links, 'a', 'z')).toBeNull();
});

test('dates count calendar days, and backups are asked for weekly', () => {
  const late = new Date(2026, 9, 28, 23, 59);
  expect([daysUntil('2026-10-28', late), daysUntil('2026-10-31', late), daysUntil('2026-10-27', late)]).toEqual([0, 3, -1]);
  const cases = state({
    cases: [
      { id: 'far', status: 'active', nextDate: '2026-12-01' },
      { id: 'soon', status: 'active', nextDate: '2026-10-30' },
      { id: 'past', status: 'pending', nextDate: '2026-10-01' },
      { id: 'closed', status: 'closed', nextDate: '2026-10-30' },
      { id: 'none', status: 'active' },
    ],
  }).cases;
  expect(dueCases(cases, late).map((c) => c.id)).toEqual(['past', 'soon']);

  const now = Date.parse('2026-10-28');
  const withData = (lastBackupAt?: string) => state({ entities: [person('a')], lastBackupAt });
  expect(needsBackup(state({}), now)).toBe(false);
  expect(needsBackup(withData(), now)).toBe(true);
  expect(needsBackup(withData('2026-10-25'), now)).toBe(false);
  expect(needsBackup(withData('2026-10-20'), now)).toBe(true);
});

test('import reads every sheet, and counts rows over the limit', async () => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['الاسم', 'x'], ['علي', ''], ['', '']]), 'أ');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['only header']]), 'فارغ');
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([['n'], ...Array.from({ length: 25 }, (_, i) => [i])]),
    'كبير'
  );
  const tables = await readImportTables(new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], 'a.xlsx'), 20);
  expect(tables.map((t) => [t.headers, t.rows.length, t.totalRows])).toEqual([
    [['الاسم', 'x'], 1, 1],
    [['n'], 20, 25],
  ]);

  const csv = new File(['name,phone\n"Ali, Jr",010\n,\nOmar,011'], 'a.csv');
  expect(await readImportTables(csv)).toEqual([
    {
      name: 'a.csv',
      headers: ['name', 'phone'],
      rows: [
        { name: 'Ali, Jr', phone: '010' },
        { name: 'Omar', phone: '011' },
      ],
      totalRows: 2,
    },
  ]);
});
