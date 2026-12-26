import { expect, test } from 'bun:test';
import { Entity, RelationEdge } from '../src/types/schema';
import { Kin, KIN_GROUPS, kinOfLabel, relativesOf, toggleKin } from '../src/utils/kinship';
import { mapScope, MAX_MAP_PEOPLE } from '../src/utils/mapScope';
import { createIndexer } from '../src/utils/peopleIndex';

const person = (id: string): Entity => ({
  core: { id, name: id, type: 'person', status: 'active', roleLabel: '', createdAt: '' },
  identifiers: { phones: [] },
  modeFields: {},
  dynamicRecords: [],
  notes: '',
  attachments: [],
});
const indexOf = (links: Array<[string, string, string]>) => {
  const ids = new Set(links.flatMap(([a, b]) => [a, b]));
  const edges = links.map(
    ([sourceId, targetId, label], i): RelationEdge => ({ id: `r${i}`, sourceId, targetId, label, strength: 'confirmed' })
  );
  return createIndexer()([...ids].map(person), edges);
};
const ALL = KIN_GROUPS.map((g) => g.id);

// The mother is only linked to the father, as in the sample data. Labels say what the target is.
const family = indexOf([
  ['جد', 'أب', 'ابن'],
  ['جد', 'عمة', 'ابنة'],
  ['عمة', 'زوج عمة', 'زوج'],
  ['عمة', 'ابن عمة', 'ابن'],
  ['أم', 'جد لأم', 'والد'],
  ['جد لأم', 'خال', 'ابن'],
  ['أب', 'أم', 'زوج / زوجة'],
  ['أب', 'أنا', 'ابن أكبر'],
  ['أب', 'أخت', 'ابنة'],
  ['أخت', 'ابن أخت', 'ابن'],
  ['أنا', 'زوجتي', 'زوجة'],
  ['زوجتي', 'ابني', 'ابن'],
  ['ابني', 'حفيدي', 'ابن / ابنة'],
  ['أنا', 'خال ثان', 'خال'],
  ['أنا', 'شريك', 'شريك'],
  ['أنا', 'خصم', 'خصم / نزاع ميراث'],
]);

test('relatives are found through the links', () => {
  const groups: Partial<Record<Kin, string[]>> = {};
  for (const [id, kin] of relativesOf(family, 'أنا', ALL)) (groups[kin] ??= []).push(id);
  expect(groups).toEqual({
    parents: ['أب', 'أم'],
    spouses: ['زوجتي'],
    siblings: ['أخت'],
    children: ['ابني'],
    grandparents: ['جد', 'جد لأم'],
    uncles: ['خال ثان', 'عمة', 'خال'],
    nephews: ['ابن أخت'],
    grandchildren: ['حفيدي'],
    cousins: ['ابن عمة'],
    inlaws: ['زوج عمة'],
  });
  // Read from the other end.
  expect(relativesOf(family, 'خال ثان', ALL).get('أنا')).toBe('nephews');
  expect([...relativesOf(family, 'أنا', ['parents']).keys()]).toEqual(['أب', 'أم']);
});

test('labels', () => {
  const read = { 'ابن عم': 'cousins', 'بنت الأخت': 'nephews', 'زوج الأم': 'inlaws', شقيق: 'siblings', الجدة: 'grandparents' };
  for (const [label, kin] of Object.entries(read)) expect([label, kinOfLabel(label)]).toEqual([label, kin as Kin]);
  for (const label of ['شريك إداري 35%', 'تابع لـ', '', 'مدير مباشر']) expect(kinOfLabel(label)).toBeUndefined();
});

test('the relatives in between come and go with a choice', () => {
  expect(toggleKin([], 'cousins')).toEqual(['parents', 'grandparents', 'uncles', 'cousins']);
  expect(toggleKin(['parents', 'grandparents', 'uncles', 'cousins', 'children'], 'uncles')).toEqual([
    'parents',
    'grandparents',
    'children',
  ]);
});

test('the map draws a limited number of people around the centre', () => {
  const small = mapScope(family, undefined, null);
  expect([small.entities.length, small.relations.length]).toEqual([family.entities.length, family.relations.length]);
  const parents = mapScope(family, 'أنا', ['parents']);
  expect(parents.entities.map((e) => e.core.id)).toEqual(['أنا', 'أب', 'أم']);
  expect(parents.relations).toHaveLength(2);
  expect(parents.hidden.get('أب')).toBe(2);

  const star = indexOf(Array.from({ length: 5_000 }, (_, i) => ['hub', `n${i}`, 'x']));
  const scope = mapScope(star, 'n7', null);
  expect(scope.entities).toHaveLength(MAX_MAP_PEOPLE);
  expect(scope.entities[0].core.id).toBe('n7');
  expect(scope.hidden.get('hub')).toBe(5_000 - (MAX_MAP_PEOPLE - 1));
  expect(scope.leftOut).toBe(true);
});
