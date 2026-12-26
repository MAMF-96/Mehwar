import { expect, test } from 'bun:test';
import { Entity } from '../src/types/schema';
import { buildFamilyLinks, nameWords, readRelative, sameName, splitMarriages } from '../src/utils/family';
import { fieldKind } from '../src/utils/fields';
import { KIN_GROUPS, relativesOf } from '../src/utils/kinship';
import { applyDatabaseImport, parseTabularData, previewEntityResolution } from '../src/utils/parser';
import { createIndexer } from '../src/utils/peopleIndex';

async function imported(csv: string, before: Entity[] = [], keys: string[] = []): Promise<Entity[]> {
  const previews = await previewEntityResolution(parseTabularData(csv).rows, before, keys);
  return (await applyDatabaseImport(before, previews, 'test')).updatedEntities;
}

async function linksOf(entities: Entity[]) {
  const nameOf = new Map(entities.map((e) => [e.core.id, e.core.name]));
  const family = await buildFamilyLinks(createIndexer()(entities, []));
  const lines = family.edges.map((r) => `${nameOf.get(r.sourceId)} > ${nameOf.get(r.targetId)}: ${r.label}, ${r.strength}`);
  return { ...family, lines: lines.sort() };
}

const FAMILY = `الاسم,اسم الأب,اسم الأم,اسم الزوجة,اسم الزوج,النوع,تاريخ الميلاد
حسن علي سالم فهمي,,,ليلى عمر زكي,,ذكر,1930-01-01
ليلى عمر زكي سعد,,,,حسن علي سالم,أنثى,1935-01-01
كريم حسن علي سالم,حسن علي سالم,ليلى عمر زكي,هدى سامي نور,,ذكر,1960-01-01
هدى سامي نور يوسف,,,,,أنثى,1962-01-01
سلمى حسن علي سالم,حسن علي سالم,ليلى عمر زكي,,,أنثى,1965-01-01
مازن كريم حسن علي,كريم,هدى سامي نور,,,ذكر,1990-01-01
غريب وحيد فريد,شخص غير موجود,اسم غير موجود,,,,1990-01-01`;

test('columns of relatives are told apart from columns of the person', () => {
  const kinds = {
    'اسم الأب': 'fatherName',
    والده: 'fatherName',
    'اسم الوالدة': 'motherName',
    والدة: 'motherName',
    'اسم الزوج': 'husbandName',
    الزوجة: 'wifeName',
    'Father Name': 'fatherName',
    'mother_name': 'motherName',
    'رقم قومي الأب': undefined,
    'هاتف الزوجة': undefined,
    'Father ID': undefined,
    'الحالة الزوجية': undefined,
    'اسم الجد': undefined,
    الاسم: 'name',
    'الرقم القومي': 'nationalId',
  };
  expect(Object.fromEntries(Object.keys(kinds).map((h) => [h, fieldKind(h)]))).toEqual(kinds as never);
});

test('names match on three words, and never on fewer unless equal', () => {
  const same = (a: string, b: string) => sameName(nameWords(a), nameWords(b));
  expect(same('أحمد عبد الرحمن علي', 'احمد عبدالرحمن على حسن')).toBe(true);
  expect(same('أحمد علي', 'أحمد علي')).toBe(true);
  expect(same('أحمد علي', 'أحمد علي حسن')).toBe(false);
  expect(same('أحمد علي حسن', 'أحمد علي حسين')).toBe(false);
  expect(same('', '')).toBe(false);
});

test('a person is the child of the couple that the father and mother names belong to', async () => {
  const people = await imported(FAMILY);
  const { lines, children, marriages, unresolved } = await linksOf(people);
  expect(lines).toEqual(
    [
      'حسن علي سالم فهمي > ليلى عمر زكي سعد: زوج / زوجة, confirmed',
      'كريم حسن علي سالم > هدى سامي نور يوسف: زوج / زوجة, confirmed',
      'حسن علي سالم فهمي > كريم حسن علي سالم: ابن, confirmed',
      'ليلى عمر زكي سعد > كريم حسن علي سالم: ابن, confirmed',
      'حسن علي سالم فهمي > سلمى حسن علي سالم: ابنة, confirmed',
      'ليلى عمر زكي سعد > سلمى حسن علي سالم: ابنة, confirmed',
      'كريم حسن علي سالم > مازن كريم حسن علي: ابن, confirmed',
      'هدى سامي نور يوسف > مازن كريم حسن علي: ابن, confirmed',
    ].sort()
  );
  expect([children, marriages, unresolved]).toEqual([3, 2, 1]);

  // The map reads the levels from these links, and a second run adds nothing.
  const { edges } = await linksOf(people);
  const index = createIndexer()(people, edges);
  const mazen = people.find((e) => e.core.name.startsWith('مازن'))!;
  const kin = relativesOf(index, mazen.core.id, KIN_GROUPS.map((g) => g.id));
  expect([...kin].map(([id, k]) => `${index.get(id)!.core.name.split(' ')[0]} ${k}`).sort()).toEqual(
    ['كريم parents', 'هدى parents', 'حسن grandparents', 'ليلى grandparents', 'سلمى uncles'].sort()
  );
  expect((await buildFamilyLinks(index)).edges).toEqual([]);
});

test('namesakes are not guessed at', async () => {
  // A second couple with the same names, so nobody knows whose son he is.
  const twice = await linksOf(
    await imported(`الاسم,اسم الأب,اسم الأم,اسم الزوجة,تاريخ الميلاد
حسن علي سالم,,,ليلى عمر زكي,1930-01-01
حسن علي سالم,,,ليلى عمر زكي,1940-01-01
كريم حسن علي,حسن علي سالم,ليلى عمر زكي,,1970-01-01`)
  );
  expect(twice.lines).toEqual([]);
  expect(twice.unresolved).toBe(1);

  // Too young to be the father: only the other one is left.
  const older = await linksOf(
    await imported(`الاسم,اسم الأب,اسم الأم,اسم الزوجة,تاريخ الميلاد
حسن علي سالم,,,ليلى عمر زكي,1930-01-01
حسن علي سالم,,,ليلى عمر زكي,1965-01-01
كريم حسن علي,حسن علي سالم,ليلى عمر زكي,,1970-01-01`)
  );
  expect(older.lines).toHaveLength(1);
});

test('without a recorded marriage the link is only a suspected one', async () => {
  const { lines } = await linksOf(
    await imported(`name,father name,mother name
Hassan Ali Salem,,
Laila Omar Zaki,,
Karim Hassan,Hassan Ali Salem,Laila Omar Zaki
Nour Said,Hassan Ali Salem,Someone Not Here`)
  );
  expect(lines).toEqual([
    'Hassan Ali Salem > Karim Hassan: ابن / ابنة, suspected',
    'Laila Omar Zaki > Karim Hassan: ابن / ابنة, suspected',
  ]);
});

test('children of the same two unknown parents are linked as siblings', async () => {
  const { lines } = await linksOf(
    await imported(`الاسم,اسم الأب,اسم الأم
سعد فؤاد نبيل,فؤاد نبيل حامد,منى رفعت عادل
رنا فؤاد نبيل,فؤاد نبيل حامد,منى رفعت عادل
علا فؤاد نبيل,فؤاد نبيل حامد,زينب رفعت عادل`)
  );
  expect(lines).toEqual(['سعد فؤاد نبيل > رنا فؤاد نبيل: أخ / أخت, suspected']);
});

test('a marriage register gives both people and joins those who are already there', async () => {
  const people = await imported(`الاسم,اسم الأب,اسم الأم
حسن علي سالم,,
ليلى عمر زكي,,
كريم حسن علي,حسن علي سالم,ليلى عمر زكي`);
  const register = splitMarriages(parseTabularData('اسم الزوج,اسم الزوجة,رقم العقد\nحسن علي سالم,ليلى عمر زكي,77'))!;
  expect(register.rows).toHaveLength(2);
  const previews = await previewEntityResolution(register.rows, people, ['الاسم']);
  const { updatedEntities, createdCount } = await applyDatabaseImport(people, previews, 'register');
  expect(createdCount).toBe(0);
  expect((await linksOf(updatedEntities)).lines).toEqual(
    [
      'حسن علي سالم > كريم حسن علي: ابن / ابنة, confirmed',
      'ليلى عمر زكي > كريم حسن علي: ابن / ابنة, confirmed',
      'حسن علي سالم > ليلى عمر زكي: زوج / زوجة, confirmed',
    ].sort()
  );
  // A normal table stays as it is.
  expect(splitMarriages(parseTabularData('الاسم,اسم الزوج,اسم الزوجة\nأ,ب,ج'))).toBeNull();
  expect(readRelative('x', '', [['husbandName', 'أ ب ج'], ['wifeName', 'د ه و']]).marriage).toHaveLength(2);
});
