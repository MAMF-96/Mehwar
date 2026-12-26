import { ExternalDbFileMeta } from '../types/schema';
import {
  getFileExt,
  isSupportedDbFile,
} from './bigDbFormats';

export { isSupportedDbFile };

const BIG_DB_NAME = 'mihwar_bigdb_catalog_v1';
const BIG_DB_VERSION = 2;
const STORE_META = 'file_catalog';
const STORE_HANDLES = 'file_handles';

export interface StoredFileEntry {
  meta: ExternalDbFileMeta;
  /** Available for current session (drag-drop / <input type="file">) or reconstructed from handle */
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
        // Version 1 could add sample files. They are not the user's data, so they go.
        if (db.objectStoreNames.contains('demo_blobs')) {
          db.deleteObjectStore('demo_blobs');
          const cursor = req.transaction!.objectStore(STORE_META).openCursor();
          cursor.onsuccess = () => {
            if (!cursor.result) return;
            if (cursor.result.value.isDemo) cursor.result.delete();
            cursor.result.continue();
          };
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
  }>
): Promise<void> {
  const db = await openBigDB();
  if (!db || entries.length === 0) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction([STORE_META, STORE_HANDLES], 'readwrite');
      const metaStore = tx.objectStore(STORE_META);
      const handleStore = tx.objectStore(STORE_HANDLES);
      entries.forEach(({ meta, handle }) => {
        metaStore.put(meta);
        if (handle) handleStore.put(handle, meta.id);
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
      const tx = db.transaction([STORE_META, STORE_HANDLES], 'readwrite');
      tx.objectStore(STORE_META).delete(fileId);
      tx.objectStore(STORE_HANDLES).delete(fileId);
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
      const tx = db.transaction([STORE_META, STORE_HANDLES], 'readwrite');
      tx.objectStore(STORE_META).clear();
      tx.objectStore(STORE_HANDLES).clear();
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
