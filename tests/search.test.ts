import { expect, test } from 'bun:test';
import * as XLSX from 'xlsx';
import { readBinaryDatabase } from '../src/utils/bigDbFormats';
import { csvCell } from '../src/utils/csv';
import { matchRow, prepareTerms } from '../src/utils/match';
import { createReaderFor } from '../src/utils/records';

/** Every format must give the same rows however the text is cut into chunks. */
function read(ext: string, text: string): Array<Record<string, string>> {
  const results = [1, 7, text.length].map((size) => {
    const rows: Array<Record<string, string>> = [];
    const reader = createReaderFor(ext, (fields) => rows.push(fields));
    for (let i = 0; i < text.length; i += size) reader.push(text.slice(i, i + size));
    reader.end();
    return rows;
  });
  expect(results[0]).toEqual(results[2]);
  expect(results[1]).toEqual(results[2]);
  return results[2];
}

test('csv: quoted line break, and a first row that is data', () => {
  expect(read('csv', 'name,note\r\nAli,"a\nb"\r\nOmar,c')).toEqual([
    { name: 'Ali', note: 'a\nb' },
    { name: 'Omar', note: 'c' },
  ]);
  expect(read('csv', 'علي,01001234567\nعمر,01112223334').length).toBe(2);
});

test('json: pretty array, wrapped array, single object, escaped Arabic', () => {
  const rows = [
    { name: 'Ali "x" {', tags: [{ a: 1 }] },
    { name: 'Omar\\', n: 5 },
  ];
  const expected: Array<Record<string, string>> = [
    { name: 'Ali "x" {', tags: '[{"a":1}]' },
    { name: 'Omar\\', n: '5' },
  ];
  expect(read('json', JSON.stringify(rows, null, 2))).toEqual(expected);
  expect(read('json', JSON.stringify({ total: 2, data: rows }, null, 2))).toEqual(expected);
  expect(read('json', '{\n "name": "\\u0639\\u0644\\u064a"\n}')).toEqual([{ name: 'علي' }]);
  expect(read('json', '{"a":1}\n{"a":2}')).toEqual([{ a: '1' }, { a: '2' }]);
  expect(read('jsonl', '{"a":1,"b":[{"c":2}]}\nnot json')).toEqual([{ a: '1', b: '[{"c":2}]' }, { السطر: 'not json' }]);
});

test('sql: multi-row insert, brackets, casts, copy', () => {
  expect(read('sql', "INSERT INTO `t` (`id`, `name`)\nVALUES\n(1,'O\\'Neil; (x)'),\n(2,NULL);\n")).toEqual([
    { id: '1', name: "O'Neil; (x)" },
    { id: '2', name: '' },
  ]);
  expect(
    read('sql', "INSERT [dbo].[My Table] ([id], [n], [d]) VALUES (1, N'علي', CAST(N'2020-01-01' AS Date))\nGO\n")
  ).toEqual([{ id: '1', n: 'علي', d: '2020-01-01' }, { SQL: 'GO' }]);
  expect(read('sql', "insert into p values ('C:\\', 'it''s');")).toEqual([{ عمود_1: 'C:\\', عمود_2: "it's" }]);
  expect(read('sql', 'COPY public.p (id, name) FROM stdin;\n1\tAli\n2\t\\N\n\\.\nSELECT 1;')).toEqual([
    { id: '1', name: 'Ali' },
    { id: '2', name: '' },
    { SQL: 'SELECT 1;' },
  ]);
});

test('xml: indented records, attributes, entities, CDATA', () => {
  const xml = `<?xml version="1.0"?>
<people>
  <!-- <person><name>No</name></person> -->
  <person id="7">
    <name>&#1593;لي &amp; co</name>
    <phone>010</phone>
    <phone>011</phone>
  </person>
  <row Name="a > b" />
  <person><name><![CDATA[x < y &amp;]]></name></person>
</people>`;
  expect(read('xml', xml)).toEqual([
    { id: '7', name: 'علي & co', phone: '010', phone_2: '011' },
    { Name: 'a > b' },
    { name: 'x < y &amp;' },
  ]);
});

test('damaged files end instead of losing the rest', () => {
  expect(read('json', '[{"a":"1"},{"a":"2').length).toBe(2);
  expect(read('xml', '<r><p><n>1</n><p><n>2</n></p></r>').length).toBe(2);
});

test('matching: digits, columns and neighbouring numbers', () => {
  const row = { name: 'أحمد علي', phone: '٠١٠-٠١٢٣' };
  const find = (q: string, mode: 'any' | 'all' | 'exact' | 'compact', column = '') =>
    matchRow(row, prepareTerms(q, mode), mode, column);
  expect(find('0100123', 'compact')).toBe('phone');
  expect(find('احمد', 'any')).toBe('name');
  expect(find('احمد 010', 'all')).toBe('name');
  expect(find('احمد', 'any', 'phone')).toBeNull();
  expect(find('name', 'any')).toBeNull();
  expect(matchRow({ a: '12', b: '34' }, ['1234'], 'compact', '')).toBeNull();
});

test.each(['Africa/Cairo', 'America/New_York', 'UTC'])('Excel dates and long numbers, %s', async (tz) => {
  const before = process.env.TZ;
  process.env.TZ = tz;
  try {
    const ws = XLSX.utils.aoa_to_sheet([
      ['name', 'born', 'id'],
      ['Ali', { t: 'n', v: 45292, z: 'yyyy-mm-dd' }, 28001010100001],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'S');
    const file = new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], 'a.xlsx');
    const rows: Array<Record<string, string>> = [];
    await readBinaryDatabase(file, (fields) => rows.push(fields) > 0);
    expect(rows).toEqual([{ name: 'Ali', born: '2024-01-01', id: '28001010100001' }]);
  } finally {
    process.env.TZ = before ?? 'UTC';
  }
});

test('exported cells cannot run as formulas', () => {
  expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
  expect(csvCell('+20 100 123')).toBe('"+20 100 123"');
});
