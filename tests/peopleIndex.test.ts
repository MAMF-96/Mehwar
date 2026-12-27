import { expect, test } from 'bun:test';
import { Entity, RelationEdge } from '../src/types/schema';
import { createIndexer } from '../src/utils/peopleIndex';

const person = (i: number, over: Partial<Entity> = {}): Entity => ({
  core: { id: `p${i}`, name: `شخص ${i}`, type: i % 2 ? 'person' : 'company', status: 'active', roleLabel: '', createdAt: '' },
  identifiers: { phones: [`0100${1000000 + i}`] },
  modeFields: {},
  dynamicRecords: [],
  notes: '',
  attachments: [],
  ...over,
});
const link = (a: number, b: number): RelationEdge => ({
  id: `r${a}-${b}`,
  sourceId: `p${a}`,
  targetId: `p${b}`,
  label: 'x',
  strength: 'confirmed',
});

const people = Array.from({ length: 20_000 }, (_, i) => person(i));
const links = Array.from({ length: 19_999 }, (_, i) => link(i, i + 1));

test('finds people and their links, also after edits', () => {
  const indexer = createIndexer();
  const index = indexer(people, links);
  for (const i of [0, 777, 9_999, 19_999]) expect(index.get(`p${i}`)).toBe(people[i]);
  expect(index.get('nobody')).toBeUndefined();
  expect(index.relationsOf('p500').map((r) => r.id)).toEqual(['r499-500', 'r500-501']);
  expect(indexer(people, [...links, link(3, 3)]).relationsOf('p3')).toHaveLength(3);

  const edited = people.filter((_, i) => i !== 40).map((e) => (e.core.id === 'p41' ? person(41, { notes: 'n' }) : e));
  const next = indexer([...edited, person(50_000)], links.slice(1));
  expect(next.get('p40')).toBeUndefined();
  expect(next.get('p41')?.notes).toBe('n');
  expect(next.get('p50000')).toBeDefined();
  expect(next.relationsOf('p0')).toEqual([]);
});

test('search reads every field, forgives spelling, and stops when told to', async () => {
  const index = createIndexer()(
    [
      ...people,
      person(30_001, {
        notes: 'مُراقَب منذ عام',
        dynamicRecords: [{ id: 'd', sourceName: 's', importedAt: '', fields: { x: 'أحمد', y: null } }],
      }),
    ],
    []
  );
  const found = async (q: string, options = {}) => (await index.search(q, options)).map((e) => e.core.id);
  expect(await found('احمد')).toEqual(['p30001']);
  expect(await found('مراقب')).toEqual(['p30001']);
  expect(await found('احمد عام مراقب')).toEqual(['p30001']);
  expect(await found('777 شخص 01001000777')).toEqual(['p777']);
  expect(await found('احمد 01001000777')).toEqual([]);
  expect(await found('01001000777')).toEqual(['p777']);
  expect(await found('شخص', { max: 3 })).toEqual(['p0', 'p1', 'p2']);
  expect(await found('شخص', { type: 'company' })).toHaveLength(10_000);
  expect(await found('لا أحد')).toEqual([]);
});
