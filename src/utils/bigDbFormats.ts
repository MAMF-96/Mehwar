import { createTextDecoder, decodeText } from './decode';
import { uniqueHeaders } from './delimited';
import { parseTabularData } from './parser';
import { createReaderFor } from './records';
import { createPauser } from './slice';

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

/** Android greys out files whose extension it does not know, such as .accdb, so there every file can be chosen. */
export const acceptFiles = (extensions: string): string | undefined =>
  /Android/.test(navigator.userAgent) ? undefined : extensions;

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

/** More rows than this belong in the file search: all people are in memory while the program is open. */
export const MAX_IMPORT_ROWS = 1_000_000;
/** An Excel file is unpacked in memory as a whole, which takes many times its size. */
export const MAX_EXCEL_IMPORT_ROWS = 200_000;

const TEXT_CHUNK = 256 * 1024;

export interface ImportTable {
  name: string;
  headers: string[];
  rows: Array<Record<string, string>>;
  /** Can be higher than rows.length: rows past the limit are counted, not kept. */
  totalRows: number;
}

export const importLimit = (fileName: string): number =>
  EXT_TO_FORMAT[getFileExt(fileName)]?.category === 'excel' ? MAX_EXCEL_IMPORT_ROWS : MAX_IMPORT_ROWS;

async function readRows(file: File, onRow: (fields: Record<string, string>, name: string) => boolean): Promise<void> {
  const ext = getFileExt(file.name);
  if (isBinaryDbFormat(file.name)) return readBinaryDatabase(file, onRow);
  if (ext !== 'csv' && ext !== 'tsv') {
    for (const row of parseTabularData(decodeText(await file.arrayBuffer())).rows) onRow(row, file.name);
    return;
  }
  const decoder = createTextDecoder();
  const reader = createReaderFor(ext, (fields) => void onRow(fields, file.name));
  const pause = createPauser();
  for (let at = 0; at < file.size; at += TEXT_CHUNK) {
    const bytes = new Uint8Array(await file.slice(at, at + TEXT_CHUNK).arrayBuffer());
    reader.push(decoder.decode(bytes, at + TEXT_CHUNK >= file.size));
    await pause();
  }
  reader.end();
}

/** Sheets of an Excel file, tables of a SQLite or Access database, or a text file as one table. Empty ones are left out. */
export async function readImportTables(file: File, maxRows = importLimit(file.name)): Promise<ImportTable[]> {
  const tables = new Map<string, ImportTable & { headerSet: Set<string> }>();
  await readRows(file, (fields, name) => {
    let table = tables.get(name);
    if (!table) tables.set(name, (table = { name, headers: [], headerSet: new Set(), rows: [], totalRows: 0 }));
    if (!Object.values(fields).some(Boolean)) return true;
    table.totalRows++;
    if (table.rows.length < maxRows) {
      Object.keys(fields).forEach((h) => table.headerSet.add(h));
      table.rows.push(fields);
    }
    return true;
  });
  return [...tables.values()]
    .filter((t) => t.rows.length > 0)
    .map(({ name, headerSet, rows, totalRows }) => ({ name, headers: [...headerSet], rows, totalRows }));
}
