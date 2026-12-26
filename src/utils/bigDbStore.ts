import { ExternalDbFileMeta } from '../types/schema';
import {
  getFileExt,
  isSupportedDbFile,
  createDemoExcelFile,
  createDemoSqliteFile,
} from './bigDbFormats';

export { isSupportedDbFile };

const BIG_DB_NAME = 'mihwar_bigdb_catalog_v1';
const BIG_DB_VERSION = 1;
const STORE_META = 'file_catalog';
const STORE_HANDLES = 'file_handles';
const STORE_DEMO_BLOBS = 'demo_blobs';

export interface StoredFileEntry {
  meta: ExternalDbFileMeta;
  /** Available for current session (drag-drop / <input type="file">) or reconstructed from handle/demo */
  file?: File;
}

function openBigDB(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(BIG_DB_NAME, BIG_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_HANDLES)) {
          db.createObjectStore(STORE_HANDLES);
        }
        if (!db.objectStoreNames.contains(STORE_DEMO_BLOBS)) {
          db.createObjectStore(STORE_DEMO_BLOBS);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadCatalogMetas(): Promise<ExternalDbFileMeta[]> {
  const db = await openBigDB();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).getAll();
      req.onsuccess = () => resolve((req.result as ExternalDbFileMeta[]) || []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function saveCatalogEntries(
  entries: Array<{
    meta: ExternalDbFileMeta;
    handle?: FileSystemFileHandle;
    demoBlob?: Blob;
  }>
): Promise<void> {
  const db = await openBigDB();
  if (!db || entries.length === 0) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction([STORE_META, STORE_HANDLES, STORE_DEMO_BLOBS], 'readwrite');
      const metaStore = tx.objectStore(STORE_META);
      const handleStore = tx.objectStore(STORE_HANDLES);
      const demoStore = tx.objectStore(STORE_DEMO_BLOBS);
      entries.forEach(({ meta, handle, demoBlob }) => {
        metaStore.put(meta);
        if (handle) handleStore.put(handle, meta.id);
        if (demoBlob) demoStore.put(demoBlob, meta.id);
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function removeCatalogEntry(fileId: string): Promise<void> {
  const db = await openBigDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction([STORE_META, STORE_HANDLES, STORE_DEMO_BLOBS], 'readwrite');
      tx.objectStore(STORE_META).delete(fileId);
      tx.objectStore(STORE_HANDLES).delete(fileId);
      tx.objectStore(STORE_DEMO_BLOBS).delete(fileId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearAllCatalogEntries(): Promise<void> {
  const db = await openBigDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction([STORE_META, STORE_HANDLES, STORE_DEMO_BLOBS], 'readwrite');
      tx.objectStore(STORE_META).clear();
      tx.objectStore(STORE_HANDLES).clear();
      tx.objectStore(STORE_DEMO_BLOBS).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function resolveFileForSearch(
  meta: ExternalDbFileMeta,
  sessionFiles: Map<string, File>
): Promise<File | null> {
  const direct = sessionFiles.get(meta.id);
  if (direct) return direct;

  const db = await openBigDB();
  if (!db) return null;

  if (meta.isDemo) {
    const blob = await new Promise<Blob | undefined>((resolve) => {
      try {
        const tx = db.transaction(STORE_DEMO_BLOBS, 'readonly');
        const req = tx.objectStore(STORE_DEMO_BLOBS).get(meta.id);
        req.onsuccess = () => resolve(req.result as Blob | undefined);
        req.onerror = () => resolve(undefined);
      } catch {
        resolve(undefined);
      }
    });
    if (blob) {
      return new File([blob], meta.name, { type: blob.type || 'application/octet-stream', lastModified: meta.lastModified });
    }
  }

  if (meta.hasPersistentHandle) {
    const handle = await new Promise<FileSystemFileHandle | undefined>((resolve) => {
      try {
        const tx = db.transaction(STORE_HANDLES, 'readonly');
        const req = tx.objectStore(STORE_HANDLES).get(meta.id);
        req.onsuccess = () => resolve(req.result as FileSystemFileHandle | undefined);
        req.onerror = () => resolve(undefined);
      } catch {
        resolve(undefined);
      }
    });
    if (handle) {
      try {
        const anyHandle = handle as FileSystemFileHandle & {
          queryPermission?: (desc: { mode: string }) => Promise<string>;
          requestPermission?: (desc: { mode: string }) => Promise<string>;
        };
        if (anyHandle.queryPermission) {
          let perm = await anyHandle.queryPermission({ mode: 'read' });
          if (perm !== 'granted' && anyHandle.requestPermission) {
            perm = await anyHandle.requestPermission({ mode: 'read' });
          }
          if (perm !== 'granted') return null;
        }
        return await handle.getFile();
      } catch {
        return null;
      }
    }
  }

  return null;
}

export function supportsDirectoryPicker(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

/**
 * Recursively collect supported database files from a local folder handle (works with 1,000+ files).
 */
export async function pickFolderWithHandles(): Promise<
  Array<{ meta: ExternalDbFileMeta; handle: FileSystemFileHandle; file: File }>
> {
  const picker = (window as unknown as {
    showDirectoryPicker: (opts?: { mode?: string }) => Promise<FileSystemDirectoryHandle>;
  }).showDirectoryPicker;
  const rootDir = await picker({ mode: 'read' });
  const collected: Array<{ meta: ExternalDbFileMeta; handle: FileSystemFileHandle; file: File }> = [];
  const nowIso = new Date().toISOString();

  async function walk(dirHandle: FileSystemDirectoryHandle, prefix: string) {
    const iterable = dirHandle as unknown as AsyncIterable<[string, FileSystemHandle]>;
    for await (const [name, entry] of iterable) {
      if (entry.kind === 'directory') {
        await walk(entry as FileSystemDirectoryHandle, `${prefix}${name}/`);
      } else if (entry.kind === 'file' && isSupportedDbFile(name)) {
        try {
          const fileHandle = entry as FileSystemFileHandle;
          const file = await fileHandle.getFile();
          const relativePath = `${prefix}${name}`;
          const id = `ext-${relativePath.length}-${hashQuick(relativePath)}-${file.size}`;
          collected.push({
            meta: {
              id,
              name,
              relativePath,
              sizeBytes: file.size,
              ext: getFileExt(name),
              lastModified: file.lastModified,
              addedAt: nowIso,
              hasPersistentHandle: true,
            },
            handle: fileHandle,
            file,
          });
        } catch {
          // Skip unreadable files
        }
      }
    }
  }

  await walk(rootDir, `${rootDir.name}/`);
  return collected;
}

function hashQuick(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function buildMetasFromFileList(
  fileList: FileList | File[]
): Array<{ meta: ExternalDbFileMeta; file: File }> {
  const arr = Array.from(fileList);
  const nowIso = new Date().toISOString();
  const out: Array<{ meta: ExternalDbFileMeta; file: File }> = [];

  for (const file of arr) {
    if (!isSupportedDbFile(file.name)) continue;
    const rel =
      (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const id = `ext-${rel.length}-${hashQuick(rel)}-${file.size}`;
    out.push({
      meta: {
        id,
        name: file.name,
        relativePath: rel,
        sizeBytes: file.size,
        ext: getFileExt(file.name),
        lastModified: file.lastModified,
        addedAt: nowIso,
        hasPersistentHandle: false,
      },
      file,
    });
  }
  return out;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

const FIRST_NAMES = ['أحمد', 'محمد', 'محمود', 'خالد', 'طارق', 'ياسر', 'كريم', 'هشام', 'عمر', 'مصطفى', 'سامي', 'شريف', 'رامي', 'وليد', 'تامر'];
const LAST_NAMES = ['المنصوري', 'الشاذلي', 'الدسوقي', 'إبراهيم', 'عبدالله', 'سليمان', 'حسن', 'فؤاد', 'رضوان', 'البدري', 'عطية', 'العطار', 'ماهر', 'صالح', 'حمدي'];
const CITIES = ['الجيزة — المهندسين', 'القاهرة — مصر الجديدة', 'القاهرة — مدينة نصر', 'القاهرة الجديدة — التجمع', 'الإسكندرية — سموحة', 'طنطا', 'المنصورة'];

/**
 * Generates a real multi-format database pack:
 * - 2 large CSV files (20,000 rows each)
 * - 1 Excel .xlsx workbook (2 sheets)
 * - 1 SQL dump .sql file (INSERT INTO statements)
 * - 1 real binary SQLite .sqlite database (2 tables via sql.js WASM)
 */
export async function generateDemoBigDatabases(): Promise<
  Array<{ meta: ExternalDbFileMeta; file: File; blob: Blob }>
> {
  const nowIso = new Date().toISOString();
  const results: Array<{ meta: ExternalDbFileMeta; file: File; blob: Blob }> = [];

  // 1) Two 20,000-row CSV files
  const csvSpecs = [
    {
      id: 'demo-multi-csv-1',
      name: 'سجل_الاتصالات_2025_جزء1.csv',
      folder: 'قواعد_تجريبية/الاتصالات/',
      header: 'الاسم,الرقم القومي,رقم الهاتف,المحافظة,رقم الشريحة,ملاحظة',
      planted: [
        'خالد عبدالرحمن المنصوري,27809150102217,01119044521,القاهرة — مصر الجديدة,SIM-88401,تواصل متكرر خلال نوفمبر',
        'ياسر فؤاد الدسوقي,28211270104119,01119044521,القاهرة — مدينة نصر,SIM-88409,نفس رقم الهاتف الثانوي المرصود',
      ],
    },
    {
      id: 'demo-multi-csv-2',
      name: 'كشف_التحويلات_البنكية_2025.csv',
      folder: 'قواعد_تجريبية/المالية/',
      header: 'الاسم,الرقم القومي,رقم الهاتف,الجهة,المرجع,ملاحظة',
      planted: [
        'شركة المنصوري للتطوير العقاري,CR-88412,0233049812,القرية الذكية,WIRE-9082,تحويلات الربع الرابع 2023 بقيمة 6.4 مليون',
        'المحاسب ياسر فؤاد الدسوقي,28211270104119,01005543219,مكتب محاسبة,WIRE-9083,دفعة استشارية غير مرفقة بمحضر',
      ],
    },
  ];

  csvSpecs.forEach((spec, sIdx) => {
    const lines: string[] = [spec.header];
    const plantPositions = new Set([3500 + sIdx * 700, 14200 + sIdx * 400]);
    let pIdx = 0;

    for (let r = 1; r <= 20000; r++) {
      if (plantPositions.has(r) && pIdx < spec.planted.length) {
        lines.push(spec.planted[pIdx++]);
        continue;
      }
      const fn = FIRST_NAMES[(r + sIdx * 3) % FIRST_NAMES.length];
      const mn = FIRST_NAMES[(r * 7 + sIdx) % FIRST_NAMES.length];
      const ln = LAST_NAMES[(r * 5 + sIdx * 2) % LAST_NAMES.length];
      const nid = `2${80 + (r % 20)}${String(((r % 12) + 1)).padStart(2, '0')}${String(((r % 27) + 1)).padStart(2, '0')}010${String(10000 + ((r * 13 + sIdx * 97) % 89999))}`;
      const phone = `01${(r % 3)}${String(10000000 + ((r * 7919 + sIdx * 1013) % 89999999))}`;
      const city = CITIES[(r + sIdx) % CITIES.length];
      const ref = `REF-${sIdx + 1}-${100000 + r}`;
      lines.push(`${fn} ${mn} ${ln},${nid},${phone},${city},${ref},سجل أرشيفي اعتيادي`);
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const file = new File([blob], spec.name, { type: 'text/csv', lastModified: Date.now() });
    results.push({
      meta: {
        id: spec.id,
        name: spec.name,
        relativePath: `${spec.folder}${spec.name}`,
        sizeBytes: blob.size,
        ext: 'csv',
        lastModified: Date.now(),
        addedAt: nowIso,
        hasPersistentHandle: false,
        isDemo: true,
      },
      file,
      blob,
    });
  });

  // 2) Real SQL Dump (.sql) with INSERT INTO statements
  const sqlLines: string[] = [
    '-- SQL Dump generated for multi-format federated search demo',
    'CREATE TABLE travel_logs (id INT, passenger_name VARCHAR(200), national_id VARCHAR(30), phone VARCHAR(30), airport VARCHAR(120), flight_no VARCHAR(30), notes TEXT);',
    "INSERT INTO travel_logs (id, passenger_name, national_id, phone, airport, flight_no, notes) VALUES (1, 'د. نادين طارق المنصوري', '29704180102884', '01023487651', 'مطار القاهرة الدولي', 'MS-777', 'وصول من لندن قبل تاريخ الفحص الطبي');",
    "INSERT INTO travel_logs (id, passenger_name, national_id, phone, airport, flight_no, notes) VALUES (2, 'هبة محمود كامل', '28006190101842', '01007812394', 'مطار القاهرة الدولي', 'MS-804', 'رحلة عائلية موثقة');",
  ];
  for (let i = 3; i <= 4000; i++) {
    const fn = FIRST_NAMES[i % FIRST_NAMES.length];
    const ln = LAST_NAMES[(i * 3) % LAST_NAMES.length];
    sqlLines.push(
      `INSERT INTO travel_logs (id, passenger_name, national_id, phone, airport, flight_no, notes) VALUES (${i}, '${fn} ${ln}', '2900101010${String(1000 + (i % 8999))}', '010${String(10000000 + ((i * 5113) % 89999999))}', 'مطار القاهرة الدولي', 'MS-${100 + (i % 899)}', 'حركة سفر اعتيادية');`
    );
  }
  const sqlBlob = new Blob([sqlLines.join('\n')], { type: 'application/sql;charset=utf-8' });
  const sqlFile = new File([sqlBlob], 'سجل_السفر_والمطارات_2024.sql', {
    type: 'application/sql',
    lastModified: Date.now(),
  });
  results.push({
    meta: {
      id: 'demo-multi-sql-1',
      name: sqlFile.name,
      relativePath: `قواعد_تجريبية/SQL/${sqlFile.name}`,
      sizeBytes: sqlBlob.size,
      ext: 'sql',
      lastModified: Date.now(),
      addedAt: nowIso,
      hasPersistentHandle: false,
      isDemo: true,
    },
    file: sqlFile,
    blob: sqlBlob,
  });

  // 3) Real Excel (.xlsx) workbook with 2 sheets
  const excel = await createDemoExcelFile();
  results.push({
    meta: {
      id: 'demo-multi-xlsx-1',
      name: excel.file.name,
      relativePath: `قواعد_تجريبية/Excel/${excel.file.name}`,
      sizeBytes: excel.blob.size,
      ext: 'xlsx',
      lastModified: Date.now(),
      addedAt: nowIso,
      hasPersistentHandle: false,
      isDemo: true,
    },
    file: excel.file,
    blob: excel.blob,
  });

  // 4) Real binary SQLite (.sqlite) database with 2 tables
  const sqlite = await createDemoSqliteFile();
  results.push({
    meta: {
      id: 'demo-multi-sqlite-1',
      name: sqlite.file.name,
      relativePath: `قواعد_تجريبية/SQLite/${sqlite.file.name}`,
      sizeBytes: sqlite.blob.size,
      ext: 'sqlite',
      lastModified: Date.now(),
      addedAt: nowIso,
      hasPersistentHandle: false,
      isDemo: true,
    },
    file: sqlite.file,
    blob: sqlite.blob,
  });

  return results;
}
