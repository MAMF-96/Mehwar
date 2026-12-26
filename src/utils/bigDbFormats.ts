import { uniqueHeaders } from './delimited';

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
    // A failed load must not be remembered, or SQLite stays broken until a restart.
    sqlJsPromise.catch(() => (sqlJsPromise = null));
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

/** Date cells hold a calendar date without a time zone, so read them in UTC. */
function formatCell(value: unknown): string {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '';
    const iso = value.toISOString();
    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso.slice(0, 16).replace('T', ' ');
  }
  // Pictures and other binary cells have no text to search or import.
  if (value instanceof Uint8Array) return '';
  return value === null || value === undefined ? '' : String(value).trim();
}

/** Return false to stop reading the file. */
export type BinaryRowHandler = (
  fields: Record<string, string>,
  subSource: string,
  rowNumber: number
) => boolean;

/**
 * Read every row of an Excel, SQLite or Access file.
 * shortcut: loads the whole file in memory, use a paged reader when files above ~1 GB matter.
 */
export async function readBinaryDatabase(file: File, onRow: BinaryRowHandler): Promise<void> {
  const { category } = getFormatInfo(file.name);

  if (category === 'excel') {
    const XLSX = await import('xlsx');
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true, UTC: true });
    for (const sheetName of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], {
        header: 1,
        defval: '',
        blankrows: false,
        UTC: true,
      });
      if (rows.length === 0) continue;
      const headers = uniqueHeaders(rows[0].map(formatCell));
      for (let r = 1; r < rows.length; r++) {
        const fields: Record<string, string> = {};
        const width = Math.max(headers.length, rows[r].length);
        for (let c = 0; c < width; c++) fields[headers[c] ?? `عمود_${c + 1}`] = formatCell(rows[r][c]);
        if (!onRow(fields, `ورقة: ${sheetName}`, r + 1)) return;
      }
    }
    return;
  }

  if (category === 'sqlite') {
    const SQL = await getSqlJs();
    const db = new SQL.Database(new Uint8Array(await file.arrayBuffer()));
    try {
      const tables = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
      for (const [name] of tables[0]?.values ?? []) {
        const tableName = String(name);
        const stmt = db.prepare(`SELECT * FROM "${tableName.replace(/"/g, '""')}"`);
        try {
          for (let r = 1; stmt.step(); r++) {
            const fields = Object.fromEntries(
              Object.entries(stmt.getAsObject()).map(([k, v]) => [k, formatCell(v)])
            );
            if (!onRow(fields, `جدول: ${tableName}`, r)) return;
          }
        } finally {
          stmt.free();
        }
      }
    } finally {
      db.close();
    }
    return;
  }

  // The stream and crypto libraries under mdb-reader expect these Node globals, which browsers
  // do not have, so they must exist before it loads.
  const { Buffer: PolyBuffer } = await import('buffer');
  const scope = globalThis as { process?: unknown; Buffer?: unknown };
  scope.Buffer ??= PolyBuffer;
  scope.process ??= {
    env: {},
    version: 'v20.0.0',
    nextTick: (fn: (...args: unknown[]) => void, ...args: unknown[]) => queueMicrotask(() => fn(...args)),
  };
  const { default: MDBReader } = await import('mdb-reader/browser');
  const reader = new MDBReader(PolyBuffer.from(await file.arrayBuffer()));
  for (const tableName of reader.getTableNames()) {
    const rows = reader.getTable(tableName).getData() as Array<Record<string, unknown>>;
    for (let r = 0; r < rows.length; r++) {
      const fields = Object.fromEntries(Object.entries(rows[r]).map(([k, v]) => [k, formatCell(v)]));
      if (!onRow(fields, `جدول: ${tableName}`, r + 1)) return;
    }
  }
}

/** More rows than this belong in the file search, not in the encrypted workspace. */
export const MAX_IMPORT_ROWS = 20_000;

export interface ImportTable {
  name: string;
  headers: string[];
  rows: Array<Record<string, string>>;
  /** Can be higher than rows.length: rows past MAX_IMPORT_ROWS are counted, not kept. */
  totalRows: number;
}

/** Sheets of an Excel file, or tables of a SQLite or Access database. Empty ones are left out. */
export async function readImportTables(file: File): Promise<ImportTable[]> {
  const tables = new Map<string, ImportTable & { headerSet: Set<string> }>();
  await readBinaryDatabase(file, (fields, name) => {
    let table = tables.get(name);
    if (!table) tables.set(name, (table = { name, headers: [], headerSet: new Set(), rows: [], totalRows: 0 }));
    if (!Object.values(fields).some(Boolean)) return true;
    table.totalRows++;
    if (table.rows.length < MAX_IMPORT_ROWS) {
      Object.keys(fields).forEach((h) => table.headerSet.add(h));
      table.rows.push(fields);
    }
    return true;
  });
  return [...tables.values()]
    .filter((t) => t.rows.length > 0)
    .map(({ name, headerSet, rows, totalRows }) => ({ name, headers: [...headerSet], rows, totalRows }));
}
