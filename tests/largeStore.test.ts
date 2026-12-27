import { expect, test } from 'bun:test';
import { fieldKind } from '../src/utils/fields';
import { countWords, LargePeople, LargeStoreInfo, rowKeys, sealWords, WORDS_FILE } from '../src/utils/largeStore';
import { CELL_END, SegmentWriter } from '../src/utils/segment';
import { mergeRuns, packSorted, partBits, SealedFile, unpackSorted, writeRun } from '../src/utils/termIndex';
import { editDistance, WordCounter, wordsOf } from '../src/utils/words';

const HEADERS = ['الاسم', 'اسم الأب', 'اسم الأم', 'اسم الزوجة', 'رقم الهاتف', 'المدينة'];
const FAMILY = [
  ['حسن علي سالم', '', '', 'ليلى عمر زكي', '01012345678', 'أسوان'],
  ['ليلى عمر زكي', '', '', '', '', ''],
  ['كريم حسن علي', 'حسن علي سالم', 'ليلى عمر زكي', 'هدى سامي نور', '', ''],
  ['هدى سامي نور', '', '', '', '', ''],
  ['سلمى حسن علي', 'حسن علي سالم', 'ليلى عمر زكي', '', '', ''],
  ['مازن كريم حسن', 'كريم حسن علي', 'هدى سامي نور', '', '', ''],
];
// Enough rows for many blocks and pages between the members of the family.
const FILLER = 40_000;

async function store() {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const kinds = HEADERS.map(fieldKind);
  const files = new Map<string, Uint8Array<ArrayBuffer>[]>();
  const segments = [];
  const rows = Array.from({ length: FILLER }, (_, i) => [`شخص رقم${i} تجربة`, '', '', '', `011${String(i).padStart(8, '0')}`, 'طنطا']);
  FAMILY.forEach((row, i) => rows.splice(i * 7_000 + 13, 0, row));
  const create = (name: string) => {
    const parts: Uint8Array<ArrayBuffer>[] = [];
    files.set(name, parts);
    return new SealedFile(key, `s1/${name}`, (b) => void parts.push(b));
  };
  const runs = [];
  const counter = new WordCounter();
  for (const [n, part] of [rows.slice(0, 20_000), rows.slice(20_000)].entries()) {
    const writer = new SegmentWriter(create(`w-${n}`), new Float64Array(2 ** 20));
    for (const cells of part) {
      const keys = rowKeys(cells, kinds);
      countWords(keys, counter);
      writer.add(cells.join(CELL_END), keys);
    }
    const { info, cells } = await writer.finish(HEADERS);
    segments.push(info);
    const run = await writeRun(cells, create(`run-${n}`));
    runs.push({ info: run, blob: new Blob(files.get(`run-${n}`)!) });
  }
  // Two workers share the hash range.
  const parts = 2 ** partBits(runs.length);
  const index = [
    await mergeRuns(key, runs, { from: 0, to: 1 }, create('index-0'), () => {}),
    await mergeRuns(key, runs, { from: 1, to: parts }, create('index-1'), () => {}),
  ];
  files.set(WORDS_FILE, [await sealWords(key, 's1', counter.result().sort(([a], [b]) => (a < b ? -1 : 1)))]);
  const info: LargeStoreInfo = { id: 's1', name: 'big.csv', rows: rows.length, bytes: 0, createdAt: '2026-01-01', segments, index };
  const open = (k: CryptoKey) => LargePeople.open([info], k, async (_, file) => new Blob(files.get(file)!));
  return { people: await open(key), open, files };
}

test('finds people by name and number, and reads their family from the disk', async () => {
  const { people, open, files } = await store();
  const names = async (query: string) => (await people.search(query, 20)).map((e) => e.core.name);
  expect(await names('01012345678')).toEqual(['حسن علي سالم']);
  expect(await names('٠١١-٠٠٠٣٩٩٩٩')).toEqual(['شخص رقم39999 تجربة']);
  expect(await names('كريم حسن')).toEqual(['كريم حسن علي', 'مازن كريم حسن']);
  expect(await names('شخص رقم39998 تجربه')).toEqual(['شخص رقم39998 تجربة']);
  expect(await names('لا أحد هنا')).toEqual([]);
  // Any order, any column, an unfinished last word and a misspelt one.
  expect(await names('أسوان حسن')).toEqual(['حسن علي سالم']);
  expect(await names('علي كريم')).toEqual(['كريم حسن علي', 'مازن كريم حسن']);
  expect(await names('مازن كر')).toEqual(['مازن كريم حسن']);
  expect(await names('سلمي حسين علي')).toEqual(['سلمى حسن علي']);
  // Words of nearly every row, whose rows stay in the segments.
  expect(await names('تجربة')).toHaveLength(20);
  expect(await names('طنطا تجربه رقم39999')).toEqual(['شخص رقم39999 تجربة']);
  expect(await names('رقم5 طنطا ')).toEqual(['شخص رقم5 تجربة']);

  const [mazen] = await people.search('مازن كريم حسن', 1);
  const family = (await people.family(mazen.core.id))!;
  const nameOf = new Map(family.entities.map((e) => [e.core.id, e.core.name]));
  expect([...nameOf.values()].sort()).toEqual(FAMILY.map((r) => r[0]).sort());
  expect(family.relations.map((r) => `${nameOf.get(r.sourceId)} > ${nameOf.get(r.targetId)}: ${r.label}`).sort()).toEqual(
    [
      'حسن علي سالم > كريم حسن علي: ابن',
      'ليلى عمر زكي > كريم حسن علي: ابن',
      'حسن علي سالم > سلمى حسن علي: ابن / ابنة',
      'ليلى عمر زكي > سلمى حسن علي: ابن / ابنة',
      'كريم حسن علي > مازن كريم حسن: ابن / ابنة',
      'هدى سامي نور > مازن كريم حسن: ابن / ابنة',
      ...family.relations.filter((r) => r.label === 'زوج / زوجة').map((r) => `${nameOf.get(r.sourceId)} > ${nameOf.get(r.targetId)}: زوج / زوجة`),
    ].sort()
  );
  expect(family.relations.filter((r) => r.label === 'زوج / زوجة')).toHaveLength(2);
  expect(family.entities[0].dynamicRecords[0].fields).toHaveProperty('المدينة');

  // From the top down: the grandfather sees his grandson.
  const [hassan] = await people.search('01012345678', 1);
  expect((await people.family(hassan.core.id))!.entities).toHaveLength(6);

  // Encrypted on the disk, and closed to another key.
  const bytes = Buffer.concat([...files.values()].flat());
  expect(bytes.includes(Buffer.from('طنطا'))).toBe(false);
  const other = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  expect(open(other)).rejects.toThrow();
});

test('packs sorted numbers of any size', () => {
  const values = [0, 0, 1, 255, 511, 2 ** 24, 2 ** 32 + 7, 2 ** 33, 2 ** 53 - 1];
  expect([...unpackSorted(packSorted(values))]).toEqual(values);
  expect([...unpackSorted(packSorted([]))]).toEqual([]);
});

test('cuts text into words and measures typing mistakes', () => {
  expect(wordsOf('عبد الرحمن، شارع-26')).toEqual(['عبدالرحمن', 'شارع', '26']);
  expect(wordsOf('0100-112-2489 1990-05-12 a@b.com')).toEqual(['01001122489', '19900512', '1990', 'com']);
  expect(editDistance('محمد', 'محمود', 2)).toBe(1);
  expect(editDistance('احمد', 'امحد', 2)).toBe(1);
  expect(editDistance('كريم', 'سالم', 1)).toBe(2);
});
