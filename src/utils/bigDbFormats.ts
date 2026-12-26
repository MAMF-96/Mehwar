import { BigSearchHit, BigSearchQueryMode } from '../types/schema';
import { normalizeText } from './text';

export type DbFormatCategory = 'text' | 'sql_dump' | 'xml' | 'excel' | 'sqlite' | 'access';

export interface FormatInfo {
  category: DbFormatCategory;
  label: string;
  badgeClass: string;
}

const EXT_TO_FORMAT: Record<string, FormatInfo> = {
  // Delimited & structured text (streamed via Web Worker)
  csv: { category: 'text', label: 'CSV', badgeClass: 'text-slate-700 bg-slate-100' },
  tsv: { category: 'text', label: 'TSV', badgeClass: 'text-slate-700 bg-slate-100' },
  psv: { category: 'text', label: 'PSV', badgeClass: 'text-slate-700 bg-slate-100' },
  txt: { category: 'text', label: 'TXT', badgeClass: 'text-slate-700 bg-slate-100' },
  log: { category: 'text', label: 'LOG', badgeClass: 'text-slate-700 bg-slate-100' },
  jsonl: { category: 'text', label: 'JSONL', badgeClass: 'text-indigo-800 bg-indigo-50' },
  ndjson: { category: 'text', label: 'NDJSON', badgeClass: 'text-indigo-800 bg-indigo-50' },
  json: { category: 'text', label: 'JSON', badgeClass: 'text-indigo-800 bg-indigo-50' },
  // SQL dumps (streamed via Web Worker with INSERT parser)
  sql: { category: 'sql_dump', label: 'SQL', badgeClass: 'text-blue-800 bg-blue-50' },
  // XML records (streamed via Web Worker)
  xml: { category: 'xml', label: 'XML', badgeClass: 'text-violet-800 bg-violet-50' },
  // Excel & OpenDocument spreadsheets (SheetJS)
  xlsx: { category: 'excel', label: 'Excel', badgeClass: 'text-emerald-800 bg-emerald-50' },
  xls: { category: 'excel', label: 'Excel', badgeClass: 'text-emerald-800 bg-emerald-50' },
  xlsm: { category: 'excel', label: 'Excel', badgeClass: 'text-emerald-800 bg-emerald-50' },
  xlsb: { category: 'excel', label: 'Excel', badgeClass: 'text-emerald-800 bg-emerald-50' },
  ods: { category: 'excel', label: 'ODS', badgeClass: 'text-emerald-800 bg-emerald-50' },
  // SQLite binary databases (sql.js WASM)
  sqlite: { category: 'sqlite', label: 'SQLite', badgeClass: 'text-sky-800 bg-sky-50' },
  sqlite3: { category: 'sqlite', label: 'SQLite', badgeClass: 'text-sky-800 bg-sky-50' },
  db: { category: 'sqlite', label: 'SQLite', badgeClass: 'text-sky-800 bg-sky-50' },
  db3: { category: 'sqlite', label: 'SQLite', badgeClass: 'text-sky-800 bg-sky-50' },
  s3db: { category: 'sqlite', label: 'SQLite', badgeClass: 'text-sky-800 bg-sky-50' },
  sl3: { category: 'sqlite', label: 'SQLite', badgeClass: 'text-sky-800 bg-sky-50' },
  // Microsoft Access binary databases (mdb-reader)
  mdb: { category: 'access', label: 'Access', badgeClass: 'text-rose-800 bg-rose-50' },
  accdb: { category: 'access', label: 'Access', badgeClass: 'text-rose-800 bg-rose-50' },
};

export const SUPPORTED_EXTENSIONS = new Set(Object.keys(EXT_TO_FORMAT));

export const FILE_INPUT_ACCEPT = Object.keys(EXT_TO_FORMAT)
  .map((ext) => `.${ext}`)
  .join(',');

export function getFileExt(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function getFormatInfo(nameOrExt: string): FormatInfo {
  const ext = nameOrExt.includes('.') ? getFileExt(nameOrExt) : nameOrExt.toLowerCase();
  return EXT_TO_FORMAT[ext] || { category: 'text', label: ext.toUpperCase() || 'FILE', badgeClass: 'text-slate-700 bg-slate-100' };
}

export function isBinaryDbFormat(nameOrExt: string): boolean {
  const cat = getFormatInfo(nameOrExt).category;
  return cat === 'excel' || cat === 'sqlite' || cat === 'access';
}

export function isSupportedDbFile(name: string): boolean {
  return SUPPORTED_EXTENSIONS.has(getFileExt(name));
}

function compactDigits(input: string): string {
  return (input || '').replace(/[\s\-_()/\\.+]/g, '').toLowerCase();
}

function prepareTerms(query: string, mode: BigSearchQueryMode): string[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  if (mode === 'exact') return [normalizeText(trimmed)];
  if (mode === 'compact') {
    const c = compactDigits(trimmed);
    return c ? [c] : [];
  }
  const parts = trimmed
    .split(/\s+(?:OR|or|أو)\s+|\s+/)
    .map((p) => normalizeText(p.trim()))
    .filter(Boolean);
  return parts.length > 0 ? parts : [normalizeText(trimmed)];
}

function matchesTerms(text: string, terms: string[], mode: BigSearchQueryMode): boolean {
  if (terms.length === 0) return false;
  if (mode === 'compact') return compactDigits(text).includes(terms[0]);
  const hay = normalizeText(text);
  if (mode === 'exact') return hay.includes(terms[0]);
  if (mode === 'all') return terms.every((t) => hay.includes(t));
  return terms.some((t) => hay.includes(t));
}

function findMatchedColumn(
  fields: Record<string, string>,
  terms: string[],
  mode: BigSearchQueryMode
): string {
  for (const [k, v] of Object.entries(fields)) {
    if (matchesTerms(v, terms, mode)) return k;
  }
  return Object.keys(fields)[0] || 'القيمة';
}

let sqlJsPromise: Promise<typeof import('sql.js').default extends (...args: never[]) => Promise<infer R> ? R : never> | null = null;

async function getSqlJs() {
  if (!sqlJsPromise) {
    sqlJsPromise = (async () => {
      const [{ default: initSqlJs }, { default: wasmUrl }] = await Promise.all([
        import('sql.js'),
        import('sql.js/dist/sql-wasm-browser.wasm?url'),
      ]);
      return initSqlJs({
        locateFile: () => wasmUrl,
      });
    })();
  }
  return sqlJsPromise;
}

export async function createDemoSqliteFile(): Promise<{ blob: Blob; file: File }> {
  const SQL = await getSqlJs();
  const db = new SQL.Database();
  db.run(`
    CREATE TABLE vehicles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_name TEXT,
      national_id TEXT,
      phone TEXT,
      plate_number TEXT,
      city TEXT,
      notes TEXT
    );
    CREATE TABLE licenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_name TEXT,
      code TEXT,
      issue_date TEXT,
      status TEXT,
      notes TEXT
    );
  `);

  const insertVeh = db.prepare(
    'INSERT INTO vehicles (owner_name, national_id, phone, plate_number, city, notes) VALUES (?, ?, ?, ?, ?, ?)'
  );
  insertVeh.run([
    'عمر طارق المنصوري',
    '30001090103152',
    '01288904321',
    'س ط ر 4812',
    'الجيزة — المهندسين',
    'رخصة سارية حتى 2028',
  ]);
  insertVeh.run([
    'خالد عبدالرحمن المنصوري',
    '27809150102217',
    '01119044521',
    'ق هـ م 9082',
    'القاهرة الجديدة — التجمع',
    'لوحة رُصدت بمحيط مكتب التوثيق',
  ]);
  const firstNames = ['أحمد', 'محمد', 'محمود', 'ياسر', 'كريم', 'هشام', 'مصطفى', 'شريف'];
  const lastNames = ['علي', 'حسن', 'سليمان', 'رضوان', 'البدري', 'عطية', 'صالح', 'حمدي'];
  db.run('BEGIN TRANSACTION');
  for (let i = 1; i <= 5000; i++) {
    insertVeh.run([
      `${firstNames[i % firstNames.length]} ${lastNames[(i * 3) % lastNames.length]}`,
      `2${80 + (i % 20)}05${String((i % 27) + 1).padStart(2, '0')}010${String(10000 + i)}`,
      `010${String(10000000 + ((i * 7919) % 89999999))}`,
      `أ ب ج ${1000 + (i % 8999)}`,
      i % 2 === 0 ? 'القاهرة' : 'الجيزة',
      'مركبة مسجلة اعتيادية',
    ]);
  }
  db.run('COMMIT');
  insertVeh.free();

  const insertLic = db.prepare(
    'INSERT INTO licenses (entity_name, code, issue_date, status, notes) VALUES (?, ?, ?, ?, ?)'
  );
  insertLic.run([
    'شركة المنصوري للتطوير العقاري',
    'CR-88412',
    '2019-04-12',
    'سارية',
    'سجل تجاري مرتبط بحسابات الربع الرابع',
  ]);
  insertLic.run([
    'المستشار طارق عبدالرحمن المنصوري',
    '4128 / ب لسنة 2024',
    '2024-03-01',
    'موثق',
    'توكيل رسمي — مكتب توثيق الدقي',
  ]);
  insertLic.free();

  const bytes = db.export();
  db.close();
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([ab], { type: 'application/x-sqlite3' });
  const file = new File([blob], 'سجل_المركبات_والتراخيص_2026.sqlite', {
    type: 'application/x-sqlite3',
    lastModified: Date.now(),
  });
  return { blob, file };
}

export async function createDemoExcelFile(): Promise<{ blob: Blob; file: File }> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();

  const sheet1Rows: Array<Record<string, string>> = [
    {
      الاسم: 'طارق عبدالرحمن المنصوري',
      'الرقم القومي': '27403110101453',
      'رقم الهاتف': '01224568901',
      'اسم الأم': 'سعاد حسن الشاذلي',
      'رقم المشهر': 'NOTARY-4128',
      ملاحظة: 'توكيل عام رسمي موثق',
    },
    {
      الاسم: 'سعاد حسن الشاذلي',
      'الرقم القومي': '25408220100728',
      'رقم الهاتف': '01003457812',
      'اسم الأم': 'أمينة عبدالفتاح العطار',
      'رقم المشهر': 'NOTARY-2190',
      ملاحظة: 'عقار شارع شهاب المهندسين',
    },
  ];
  for (let i = 1; i <= 2500; i++) {
    sheet1Rows.push({
      الاسم: `مالك عقار رقم ${i}`,
      'الرقم القومي': `2850101010${String(1000 + i).slice(-4)}`,
      'رقم الهاتف': `012${String(10000000 + ((i * 3571) % 89999999))}`,
      'اسم الأم': `فاطمة حسن ${i % 40}`,
      'رقم المشهر': `NOTARY-${10000 + i}`,
      ملاحظة: 'سجل موثق اعتيادي',
    });
  }

  const sheet2Rows: Array<Record<string, string>> = [
    {
      المالك: 'شركة المنصوري للتطوير العقاري',
      'الكود المرجعي': 'CR-88412',
      العنوان: 'القرية الذكية — مبنى B14، الجيزة',
      'رقم الهاتف': '0233049812',
      ملاحظة: 'أصل رئيسي ضمن ملف التركة',
    },
    {
      المالك: 'خالد عبدالرحمن المنصوري',
      'الكود المرجعي': '9082 / ج لسنة 2023',
      العنوان: 'التجمع الخامس — القاهرة الجديدة',
      'رقم الهاتف': '01119044521',
      ملاحظة: 'تصرف مطعون عليه بالتزوير',
    },
  ];

  const ws1 = XLSX.utils.json_to_sheet(sheet1Rows);
  const ws2 = XLSX.utils.json_to_sheet(sheet2Rows);
  XLSX.utils.book_append_sheet(wb, ws1, 'توكيلات_موثقة');
  XLSX.utils.book_append_sheet(wb, ws2, 'عقارات_وملكيات');

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const blob = new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const file = new File([blob], 'سجل_الشهر_العقاري_2024.xlsx', {
    type: blob.type,
    lastModified: Date.now(),
  });
  return { blob, file };
}

export interface BinarySearchOptions {
  fileId: string;
  fileName: string;
  relativePath: string;
  file: File;
  query: string;
  mode: BigSearchQueryMode;
  columnFilter?: string;
  maxHits: number;
  isCancelled: () => boolean;
}

export async function searchBinaryDatabaseFile(
  opts: BinarySearchOptions
): Promise<{ hits: BigSearchHit[]; rowsScanned: number; error?: string }> {
  const { fileId, fileName, relativePath, file, query, mode, columnFilter, maxHits, isCancelled } = opts;
  const terms = prepareTerms(query, mode);
  if (terms.length === 0) return { hits: [], rowsScanned: 0 };

  const format = getFormatInfo(fileName);
  const normColFilter = columnFilter ? normalizeText(columnFilter.trim()) : '';
  const hits: BigSearchHit[] = [];
  let rowsScanned = 0;

  const checkRow = (fields: Record<string, string>, subSource: string, rowNum: number) => {
    rowsScanned++;
    if (hits.length >= maxHits) return;

    const joined = Object.values(fields).join(' ');
    if (!matchesTerms(joined, terms, mode)) return;

    if (normColFilter) {
      const targetCols = Object.entries(fields).filter(([col]) =>
        normalizeText(col).includes(normColFilter)
      );
      if (targetCols.length === 0) return;
      if (!targetCols.some(([, val]) => matchesTerms(val, terms, mode))) return;
    }

    const matchedColumn = findMatchedColumn(fields, terms, mode);
    const previewRaw = Object.entries(fields)
      .slice(0, 8)
      .map(([k, v]) => `${k}: ${v}`)
      .join(' | ');
    hits.push({
      id: `${fileId}-${subSource}-${rowNum}`,
      fileId,
      fileName,
      relativePath,
      subSource,
      rowNumber: rowNum,
      matchedColumn,
      rawLine: previewRaw.length > 600 ? `${previewRaw.slice(0, 600)}…` : previewRaw,
      fields,
    });
  };

  try {
    if (format.category === 'excel') {
      const XLSX = await import('xlsx');
      const buf = await file.arrayBuffer();
      if (isCancelled()) return { hits, rowsScanned };
      const wb = XLSX.read(buf, { type: 'array', cellDates: true });

      for (const sheetName of wb.SheetNames) {
        if (isCancelled() || hits.length >= maxHits) break;
        const sheet = wb.Sheets[sheetName];
        if (!sheet) continue;
        const rows2d = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
          header: 1,
          defval: '',
          blankrows: false,
        });
        if (rows2d.length === 0) continue;

        const headerRow = (rows2d[0] as unknown[]).map((h, i) =>
          String(h ?? '').trim() || `عمود_${i + 1}`
        );
        for (let r = 1; r < rows2d.length; r++) {
          if (isCancelled() || hits.length >= maxHits) break;
          const rowArr = rows2d[r] as unknown[];
          const fields: Record<string, string> = {};
          const maxLen = Math.max(headerRow.length, rowArr.length);
          for (let c = 0; c < maxLen; c++) {
            const val = rowArr[c];
            fields[headerRow[c] || `عمود_${c + 1}`] =
              val instanceof Date ? val.toISOString().slice(0, 10) : String(val ?? '').trim();
          }
          checkRow(fields, `ورقة: ${sheetName}`, r + 1);
        }
      }
      return { hits, rowsScanned };
    }

    if (format.category === 'sqlite') {
      const SQL = await getSqlJs();
      const buf = await file.arrayBuffer();
      if (isCancelled()) return { hits, rowsScanned };
      const db = new SQL.Database(new Uint8Array(buf));
      try {
        const tablesRes = db.exec(
          "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
        );
        const tableNames: string[] =
          tablesRes[0]?.values?.map((v) => String(v[0])) || [];

        for (const tableName of tableNames) {
          if (isCancelled() || hits.length >= maxHits) break;
          const safeTable = `"${tableName.replace(/"/g, '""')}"`;
          const stmt = db.prepare(`SELECT * FROM ${safeTable}`);
          let rowIdx = 0;
          try {
            while (stmt.step()) {
              if (isCancelled() || hits.length >= maxHits) break;
              rowIdx++;
              const rowObj = stmt.getAsObject();
              const fields: Record<string, string> = {};
              for (const [k, v] of Object.entries(rowObj)) {
                fields[k] = v === null || v === undefined ? '' : String(v);
              }
              checkRow(fields, `جدول: ${tableName}`, rowIdx);
            }
          } finally {
            stmt.free();
          }
        }
      } finally {
        db.close();
      }
      return { hits, rowsScanned };
    }

    if (format.category === 'access') {
      const [{ default: MDBReader }, { Buffer: PolyBuffer }] = await Promise.all([
        import('mdb-reader/browser'),
        import('buffer'),
      ]);
      const buf = await file.arrayBuffer();
      if (isCancelled()) return { hits, rowsScanned };
      const reader = new MDBReader(PolyBuffer.from(buf));
      const tableNames = reader.getTableNames();

      for (const tableName of tableNames) {
        if (isCancelled() || hits.length >= maxHits) break;
        const table = reader.getTable(tableName);
        const rows = table.getData();
        for (let r = 0; r < rows.length; r++) {
          if (isCancelled() || hits.length >= maxHits) break;
          const rawObj = rows[r] as Record<string, unknown>;
          const fields: Record<string, string> = {};
          for (const [k, v] of Object.entries(rawObj)) {
            if (v instanceof Date) fields[k] = v.toISOString().slice(0, 10);
            else if (v !== null && v !== undefined) fields[k] = String(v);
            else fields[k] = '';
          }
          checkRow(fields, `جدول: ${tableName}`, r + 1);
        }
      }
      return { hits, rowsScanned };
    }

    return { hits, rowsScanned };
  } catch (err) {
    return {
      hits,
      rowsScanned,
      error: err instanceof Error ? err.message : 'تعذرت قراءة قاعدة البيانات',
    };
  }
}
