/**
 * Databases of many millions of rows. They stay encrypted on the disk, in files that only this
 * program can reach, and are never loaded as a whole: each search reads a few pages.
 */
import { Entity, RelationEdge } from '../types/schema';
import type { BuildMessage, BuildReply } from '../workers/largeStore.worker';
import { getFileExt } from './bigDbFormats';
import { createTextDecoder } from './decode';
import { createRecordAssembler, detectDelimiter, parseDelimitedLine } from './delimited';
import { familyAround, familyKeys, FamilySource, MAX_NAMESAKES, nameKeys, nameWords, readRelative, Relative } from './family';
import { FieldKind, fieldKind } from './fields';
import { MAX_MAP_PEOPLE } from './mapScope';
import { entityFromRow } from './parser';
import { readHeaders } from './records';
import { ROW_END, SegmentInfo, SegmentReader } from './segment';
import { compactValue } from './text';
import { openBytes, sealBytes } from './vault';

const DELIMITED = new Set(['csv', 'tsv', 'psv']);
const STREAMED = new Set([...DELIMITED, 'json', 'jsonl', 'ndjson', 'sql', 'xml']);
/** Excel, SQLite and Access files are opened as a whole, so they cannot be larger than the memory. */
export const canBeLargeStore = (fileName: string): boolean => STREAMED.has(getFileExt(fileName));

const LARGE_ID = 'big-';
export const isLargeId = (id: string): boolean => id.startsWith(LARGE_ID);

const DATE = /^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}/;
/** Card, phone and account numbers. */
const numberKey = (cell: string): string | null => {
  const value = compactValue(cell);
  return /^[a-z]{0,4}\d{5,}$/.test(value) ? `V|${value}` : null;
};
const twoWordsKey = (name: string[]) => `W|${name.slice(0, 2).join(' ')}`;

function relativeOf(id: string, cells: string[], kinds: Array<FieldKind | undefined>): Relative {
  const pairs: Array<[FieldKind | undefined, string]> = [];
  for (let i = 0; i < cells.length; i++) if (kinds[i] && cells[i]) pairs.push([kinds[i], cells[i]]);
  return readRelative(id, '', pairs);
}

/** Everything that a row can be found by. */
export function rowKeys(cells: string[], kinds: Array<FieldKind | undefined>): string[] {
  const person = relativeOf('', cells, kinds);
  const keys = familyKeys(person);
  if (person.name.length > 0) keys.push(twoWordsKey(person.name));
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    // Dates are the same in too many rows to find anybody.
    if (cell.length < 5 || cell.length > 40 || kinds[i] === 'birthDate' || !/[\d٠-٩]{4}/.test(cell) || DATE.test(cell)) continue;
    const key = numberKey(cell);
    if (key && !keys.includes(key)) keys.push(key);
  }
  return keys;
}

export interface LargeStoreInfo {
  id: string;
  name: string;
  rows: number;
  bytes: number;
  createdAt: string;
  segments: SegmentInfo[];
}

/** Rows that one search looks at */
const MAX_READ = 1_000;
const READ_TOGETHER = 64;

interface OpenStore {
  info: LargeStoreInfo;
  segments: Array<{ reader: SegmentReader; kinds: Array<FieldKind | undefined> }>;
}

/** All large databases together, as one searchable list of people. */
export class LargePeople implements FamilySource {
  private constructor(private stores: OpenStore[]) {}

  static async open(infos: LargeStoreInfo[], key: CryptoKey, fileOf: (store: string, file: string) => Promise<Blob>) {
    const stores = await Promise.all(
      infos.map(async (info) => ({
        info,
        segments: await Promise.all(
          info.segments.map(async (s) => ({
            reader: await SegmentReader.open(key, s, await fileOf(info.id, s.file.split('/')[1])),
            kinds: s.headers.map(fieldKind),
          }))
        ),
      }))
    );
    return new LargePeople(stores);
  }

  get isEmpty(): boolean {
    return this.stores.length === 0;
  }

  private async rowsWith(keys: string[], max: number) {
    const refs = await Promise.all(
      this.stores.flatMap(({ info, segments }) =>
        segments.flatMap(({ reader, kinds }, s) =>
          keys.map(async (key) =>
            (await reader.rowsWith(key, max)).map((row) => ({ reader, kinds, row, id: `${LARGE_ID}${info.id}-${s}-${row}` }))
          )
        )
      )
    );
    return [...new Map(refs.flat().map((ref) => [ref.id, ref])).values()];
  }

  async find(keys: string[], keep: (p: Relative) => boolean, max: number): Promise<Relative[]> {
    const refs = await this.rowsWith(keys, MAX_NAMESAKES + 1);
    return refs.length > MAX_NAMESAKES ? [] : this.read(refs, keep, max);
  }

  private async read(
    refs: Awaited<ReturnType<LargePeople['rowsWith']>>,
    keep: (p: Relative) => boolean,
    max: number,
    signal?: AbortSignal
  ): Promise<Relative[]> {
    const found: Relative[] = [];
    for (let i = 0; i < refs.length && found.length < max; i += READ_TOGETHER) {
      signal?.throwIfAborted();
      const people = await Promise.all(
        refs.slice(i, i + READ_TOGETHER).map(async ({ reader, kinds, row, id }) => {
          const cells = await reader.row(row);
          return cells && relativeOf(id, cells, kinds);
        })
      );
      for (const p of people) if (p && found.length < max && keep(p)) found.push(p);
    }
    return found;
  }

  private locate(id: string) {
    const [, storeId, segment, row] = id.split('-');
    const store = this.stores.find((s) => s.info.id === storeId);
    const at = store?.segments[Number(segment)];
    return store && at ? { store, ...at, row: Number(row) } : null;
  }

  async entity(id: string): Promise<Entity | null> {
    const at = this.locate(id);
    const cells = await at?.reader.row(at.row);
    if (!at || !cells) return null;
    const fields = Object.fromEntries(at.reader.info.headers.map((h, i) => [h, cells[i] ?? '']));
    const record = { id: `dyn-${id}`, sourceName: at.store.info.name, importedAt: at.store.info.createdAt, fields };
    return { domain: 'default', ...entityFromRow(id, fields, record, `سجل ${at.row + 1}`) };
  }

  private async entities(people: Relative[]): Promise<Entity[]> {
    return (await Promise.all(people.map((p) => this.entity(p.id)))).filter((e) => e !== null);
  }

  /** A name from its first word on, or a whole number. */
  async search(query: string, max: number, signal?: AbortSignal): Promise<Entity[]> {
    if (this.isEmpty) return [];
    const number = numberKey(query);
    const words = nameWords(query);
    if (!number && words.length === 0) return [];
    const keys = number ? [number] : words.length > 2 ? nameKeys(words) : [twoWordsKey(words)];
    const refs = (await this.rowsWith(keys, MAX_READ)).slice(0, MAX_READ);
    return this.entities(await this.read(refs, (p) => number !== null || words.every((w, i) => p.name[i] === w), max, signal));
  }

  /** The person with the relatives around, ready for the workspace. Null when the database was deleted. */
  async family(id: string): Promise<{ entities: Entity[]; relations: RelationEdge[] } | null> {
    const at = this.locate(id);
    const cells = await at?.reader.row(at.row);
    if (!at || !cells) return null;
    const { people, edges } = await familyAround(this, relativeOf(id, cells, at.kinds), MAX_MAP_PEOPLE);
    return { entities: await this.entities(people), relations: edges };
  }
}

/* ---------- The files ---------- */

const MANIFEST = 'manifest';
const manifestLabel = (id: string) => `large/${id}`;

async function largeFolder(): Promise<FileSystemDirectoryHandle> {
  return (await navigator.storage.getDirectory()).getDirectoryHandle('large', { create: true });
}

/** Reads the list of databases, and deletes the files of an import that did not finish. */
export async function listLargeStores(key: CryptoKey): Promise<{ stores: LargeStoreInfo[]; unreadable: string[] }> {
  if (!navigator.storage?.getDirectory) return { stores: [], unreadable: [] };
  const folder = await largeFolder();
  const stores: LargeStoreInfo[] = [];
  const unreadable: string[] = [];
  const names: string[] = [];
  // Folders that this or another tab is filling right now.
  const inUse = new Set((await navigator.locks.query()).held?.map((lock) => lock.name));
  for await (const [name] of folder.entries()) names.push(name);
  for (const name of names) {
    const store = await folder.getDirectoryHandle(name);
    const manifest = await store.getFileHandle(MANIFEST).catch(() => null);
    const sealed = manifest && new Uint8Array(await (await manifest.getFile()).arrayBuffer());
    if (!sealed?.length) {
      if (!inUse.has(manifestLabel(name))) await folder.removeEntry(name, { recursive: true });
      continue;
    }
    try {
      stores.push(JSON.parse(new TextDecoder().decode(await openBytes(key, sealed, manifestLabel(name)))));
    } catch {
      unreadable.push(name); // Made with another password file. Never deleted without being asked.
    }
  }
  return { stores: stores.sort((a, b) => a.createdAt.localeCompare(b.createdAt)), unreadable };
}

export const openLargePeople = (infos: LargeStoreInfo[], key: CryptoKey): Promise<LargePeople> =>
  LargePeople.open(infos, key, async (store, file) => {
    const folder = await (await largeFolder()).getDirectoryHandle(store);
    return (await folder.getFileHandle(file)).getFile();
  });

export async function deleteLargeStore(id: string): Promise<void> {
  await (await largeFolder()).removeEntry(id, { recursive: true });
}

export interface BuildProgress {
  /** 0 to 1 */
  part: number;
  rows: number;
}

const READ_BYTES = 4 * 1024 * 1024;
/** Chunks that wait at one worker: enough to keep it busy, few enough to stay small in memory. */
const MAX_WAITING = 2;

/** Copies the file, encrypted and with its lookup tables, into the program's own storage. */
export async function buildLargeStore(
  file: File,
  key: CryptoKey,
  onProgress: (progress: BuildProgress) => void,
  signal: AbortSignal
): Promise<LargeStoreInfo> {
  // Asks the browser never to clear this data by itself when the disk gets full.
  // Not awaited: Firefox shows a question, and the import can go on without the answer.
  void navigator.storage.persist();
  const id = crypto.randomUUID().replaceAll('-', '');
  return navigator.locks.request(manifestLabel(id), () => build(file, key, onProgress, signal, id));
}

async function build(
  file: File,
  key: CryptoKey,
  onProgress: (progress: BuildProgress) => void,
  signal: AbortSignal,
  id: string
): Promise<LargeStoreInfo> {
  const folder = await largeFolder();
  await folder.getDirectoryHandle(id, { create: true });
  const ext = getFileExt(file.name);
  const delimited = DELIMITED.has(ext);
  const workers: Array<{ worker: Worker; waiting: number; rows: number; segments?: SegmentInfo[] }> = [];
  let failure: Error | undefined;
  let wake = () => {};
  const changed = () => new Promise<void>((resolve) => (wake = resolve));
  const until = async (ready: () => boolean) => {
    for (;;) {
      signal.throwIfAborted();
      if (failure) throw failure;
      if (ready()) return;
      await changed();
    }
  };
  const onAbort = () => wake();
  signal.addEventListener('abort', onAbort);

  const start = (settings: { headers?: string[]; delimiter?: string }) => {
    // Other formats keep their state from one row to the next, so one worker reads them.
    // Each worker needs about 250 MB. Only Chromium browsers tell how much memory there is.
    const { hardwareConcurrency = 2, deviceMemory = 4 } = navigator as Navigator & { deviceMemory?: number };
    const count = settings.headers ? Math.min(6, Math.max(1, Math.min(hardwareConcurrency - 1, Math.floor(deviceMemory / 1.5)))) : 1;
    for (let i = 0; i < count; i++) {
      const worker = new Worker(new URL('../workers/largeStore.worker.ts', import.meta.url), { type: 'module' });
      const state: (typeof workers)[number] = { worker, waiting: 0, rows: 0 };
      worker.onmessage = ({ data }: MessageEvent<BuildReply>) => {
        if (data.type === 'read') {
          state.waiting--;
          state.rows = data.rows;
        } else if (data.type === 'done') state.segments = data.segments;
        else if (data.type === 'error') failure ??= new Error(data.error);
        wake();
      };
      worker.onerror = (e) => {
        failure ??= new Error(e.message || 'توقف تجهيز الملف');
        wake();
      };
      worker.postMessage({ type: 'start', key, folder: id, name: `w${i}`, ext, ...settings } satisfies BuildMessage);
      workers.push(state);
    }
  };
  const send = async (text: string, divider: string) => {
    if (!text) return;
    await until(() => workers.some((w) => w.waiting < MAX_WAITING));
    const next = workers.reduce((a, b) => (b.waiting < a.waiting ? b : a));
    next.waiting++;
    next.worker.postMessage({ type: 'text', text, divider } satisfies BuildMessage);
  };

  try {
    const decoder = createTextDecoder();
    let rest = '';
    let records: string[] = [];
    let assembler: ReturnType<typeof createRecordAssembler> | undefined;
    const sendRecords = async () => {
      const text = records.join(ROW_END);
      records = [];
      await send(text, ROW_END);
    };
    if (!delimited) start({});

    for (let at = 0; at < file.size; at += READ_BYTES) {
      const last = at + READ_BYTES >= file.size;
      const bytes = new Uint8Array(await file.slice(at, at + READ_BYTES).arrayBuffer());
      let text = decoder.decode(bytes, last);
      if (!delimited) await send(text, '');
      else {
        text = rest + text;
        const end = last ? text.length : text.lastIndexOf('\n') + 1;
        rest = text.slice(end);
        text = text.slice(0, end).replaceAll('\r\n', '\n');
        while (!assembler && text) {
          const lineEnd = text.indexOf('\n');
          const line = lineEnd < 0 ? text : text.slice(0, lineEnd);
          const after = lineEnd < 0 ? '' : text.slice(lineEnd + 1);
          if (line.trim()) {
            const delimiter = ext === 'tsv' ? '\t' : ext === 'psv' ? '|' : detectDelimiter(line);
            const { headers, isData } = readHeaders(parseDelimitedLine(line.replace(/^\uFEFF/, ''), delimiter));
            assembler = createRecordAssembler(delimiter, (r) => void records.push(r));
            start({ headers, delimiter });
            if (isData) break;
          }
          text = after;
        }
        // Only quotes can put a line break inside a record. Without them the text goes on as it is.
        if (assembler && (assembler.isOpen() || text.includes('"'))) {
          const lines = text.split('\n');
          if (lines.at(-1) === '') lines.pop();
          lines.forEach(assembler.push);
          await sendRecords();
        } else await send(text, '\n');
      }
      onProgress({ part: Math.min(1, (at + READ_BYTES) / file.size), rows: workers.reduce((n, w) => n + w.rows, 0) });
    }
    assembler?.end();
    await sendRecords();
    workers.forEach((w) => w.worker.postMessage({ type: 'end' } satisfies BuildMessage));
    await until(() => workers.every((w) => w.segments));

    const segments = workers.flatMap((w) => w.segments!);
    const info: LargeStoreInfo = {
      id,
      name: file.name,
      rows: segments.reduce((n, s) => n + s.rows, 0),
      bytes: segments.reduce((n, s) => n + s.size, 0),
      createdAt: new Date().toISOString(),
      segments,
    };
    if (info.rows === 0) throw new Error('لا توجد صفوف في الملف');
    // Written last: without it the import never happened.
    // A worker writes it, because pages cannot write files in Safari.
    let sealed = false;
    workers[0].worker.onmessage = ({ data }: MessageEvent<BuildReply>) => {
      if (data.type === 'error') failure ??= new Error(data.error);
      else if (data.type === 'sealed') sealed = true;
      wake();
    };
    const bytes = await sealBytes(key, new TextEncoder().encode(JSON.stringify(info)), manifestLabel(id));
    workers[0].worker.postMessage({ type: 'manifest', name: MANIFEST, bytes } satisfies BuildMessage);
    await until(() => sealed);
    return info;
  } catch (err) {
    workers.forEach((w) => w.worker.terminate());
    // A stopped worker lets go of its files a moment later. What still stays goes at the next unlock.
    for (let tries = 0; tries < 10; tries++) {
      const removed = await folder.removeEntry(id, { recursive: true }).then(() => true, () => false);
      if (removed) break;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw err;
  } finally {
    signal.removeEventListener('abort', onAbort);
    workers.forEach((w) => w.worker.terminate());
  }
}
