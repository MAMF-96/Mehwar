import { expect, test } from 'bun:test';
import { Entity } from '../src/types/schema';
import { discoverAllLinks } from '../src/utils/autoLinker';
import { decodeText } from '../src/utils/decode';
import { fieldKind } from '../src/utils/fields';
import { applyDatabaseImport, isDefaultLinkKey, parseTabularData, previewEntityResolution } from '../src/utils/parser';
import { normalizeText, parseEgyptianNationalId } from '../src/utils/text';

const person = (id: string, name: string, identifiers = {}, modeFields = {}): Entity => ({
  core: { id, name, type: 'person', status: 'active', roleLabel: '', createdAt: '' },
  identifiers: { phones: [], ...identifiers },
  modeFields,
  dynamicRecords: [],
  notes: '',
  attachments: [],
});

const importText = (text: string, entities: Entity[] = [], keys?: string[]) => {
  const { headers, rows } = parseTabularData(text);
  return applyDatabaseImport(
    entities,
    previewEntityResolution(rows, entities, keys ?? headers.filter(isDefaultLinkKey)),
    'test'
  );
};

test('an empty first cell does not shift the row', () => {
  expect(parseTabularData('name\tphone\tcity\n\t0111\tGiza').rows).toEqual([{ name: '', phone: '0111', city: 'Giza' }]);
});

test('quotes: line breaks, inches and unclosed quotes', () => {
  expect(parseTabularData('name,address\nAli,"12 St\nCairo"\nOmar,x').rows).toEqual([
    { name: 'Ali', address: '12 St\nCairo' },
    { name: 'Omar', address: 'x' },
  ]);
  expect(parseTabularData('item,phone\n5" screen,010').rows).toEqual([{ item: '5" screen', phone: '010' }]);
  const broken = ['name,phone', '"Ali,010', ...Array.from({ length: 200 }, (_, i) => `n${i},${i}`)].join('\n');
  expect(parseTabularData(broken).rows.length).toBe(201);
});

test('repeated headers and extra cells keep every value', () => {
  expect(parseTabularData('phone,name,phone\n111,Ali,222,333').rows).toEqual([
    { phone: '111', name: 'Ali', phone_2: '222', 'عمود_4': '333' },
  ]);
});

test('a child is not merged into the mother or a sibling', () => {
  const db = [
    person('mother', 'سعاد حسن', { nationalId: '25001010100002' }),
    person('sibling', 'طارق علي', { nationalId: '27001010100003', motherName: 'سعاد حسن', phones: ['0100'] }),
  ];
  const csv = 'الاسم,الرقم القومي,اسم الأم,الهاتف\nكريم علي,29912120100011,سعاد حسن,0100';
  expect(importText(csv, db)).toMatchObject({ mergedCount: 0, createdCount: 1 });
  expect(importText(csv, db, ['الاسم', 'الرقم القومي', 'اسم الأم', 'الهاتف']).createdCount).toBe(1);
});

test('same name with another national ID stays separate even when name is a chosen key', () => {
  const db = [person('a', 'محمد أحمد', { nationalId: '28001010100001' })];
  expect(importText('الاسم,الرقم القومي\nمحمد أحمد,29905050100009', db, ['الاسم', 'الرقم القومي']).createdCount).toBe(1);
});

test('same national ID merges, also when typed in Arabic digits', () => {
  const db = [person('a', 'محمد', { nationalId: '28001010100001' })];
  const out = importText('الاسم,الرقم القومي\nمحمد أحمد,٢٨٠٠١٠١٠١٠٠٠٠١', db);
  expect(out.mergedCount).toBe(1);
  expect(db[0].dynamicRecords.length).toBe(0);
});

test('a person repeated inside one file is created once', () => {
  expect(importText('الاسم,الرقم القومي\nعلي,28001010100001\nعلي,28001010100001')).toMatchObject({
    createdCount: 1,
    mergedCount: 1,
  });
});

test('the person name is not the mother or a serial number', () => {
  expect(importText('mother_name,name\nFatma,Ali').updatedEntities[0].core.name).toBe('Ali');
  expect(importText('م,اسم العميل\n15,علي حسن').updatedEntities[0].core.name).toBe('علي حسن');
  expect(fieldKind('اسم الأم')).toBe('motherName');
  expect(fieldKind('رقم الهاتف')).toBe('phone');
  expect(fieldKind('اسم الشركة')).toBeUndefined();
});

test('Arabic encodings and digits', () => {
  const win1256 = new Uint8Array([0xc3, 0xcd, 0xe3, 0xcf]);
  expect(decodeText(win1256.buffer)).toBe('أحمد');
  expect(decodeText(new TextEncoder().encode('أحمد').buffer as ArrayBuffer)).toBe('أحمد');
  const utf16 = new Uint8Array([0xff, 0xfe, ...new Uint8Array(new Uint16Array([...'أحمد'].map((c) => c.charCodeAt(0))).buffer)]);
  expect(decodeText(utf16.buffer)).toBe('أحمد');
  expect(normalizeText('٠١٢ ۳۴')).toBe('012 34');
  expect(parseEgyptianNationalId('29913450100011')).toBeNull();
  expect(parseEgyptianNationalId('٢٨٠٠١٠١٠١٠٠٠١١')?.birthDate).toBe('1980-01-01');
});

test('a city shared by everyone creates no links, a shared phone does', () => {
  const many = Array.from({ length: 2000 }, (_, i) =>
    person(`e${i}`, `n${i}`, { phones: [`010${10000000 + Math.floor(i / 2)}`] }, { city: i % 2 ? 'القاهرة' : 'الجيزة' })
  );
  expect(discoverAllLinks(many, []).length).toBe(1000);
});
