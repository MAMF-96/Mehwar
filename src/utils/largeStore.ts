/**
 * Databases of many millions of rows. They stay encrypted on the disk, in files that only this
 * program can reach, and are never loaded as a whole: each search reads a few pages of an index, however many rows there are.
 */
import { Entity, RelationEdge } from '../types/schema';
import type { BuildMessage, BuildReply } from '../workers/largeStore.worker';
import { getFileExt } from './bigDbFormats';
import { createTextDecoder } from './decode';
import { createRecordAssembler, detectDelimiter, parseDelimitedLine } from './delimited';
import { familyAround, familyKeys, FamilySource, MAX_NAMESAKES, nameKeys, readRelative, Relative } from './family';
import { FieldKind, fieldKind } from './fields';
import { MAX_MAP_PEOPLE } from './mapScope';
import { entityFromRow } from './parser';
import { readHeaders } from './records';
import { ROW_END, SegmentInfo, SegmentReader, through } from './segment';
import { Bytes, COMMON, IndexFile, IndexReader, partBits, Places } from './termIndex';
import { openBytes, sealBytes } from './vault';
import { mergeWords, Vocabulary, WordCounter, wholeNumber, wordsOf } from './words';

const DELIMITED = new Set(['csv', 'tsv', 'psv']);
const STREAMED = new Set([...DELIMITED, 'json', 'jsonl', 'ndjson', 'sql', 'xml']);
/** Excel, SQLite and Access files are opened as a whole, so they cannot be larger than the memory. */
export const canBeLargeStore = (fileName: string): boolean => STREAMED.has(getFileExt(fileName));

const LARGE_ID = 'big-';
export const isLargeId = (id: string): boolean => id.startsWith(LARGE_ID);

const nameKey = (words: string[]) => `W|${words.join(' ')}`;
const WORD = 'T|';

function relativeOf(id: string, cells: string[], kinds: Array<FieldKind | undefined>): Relative {
  const pairs: Array<[FieldKind | undefined, string]> = [];
  for (let i = 0; i < cells.length; i++) if (kinds[i] && cells[i]) pairs.push([kinds[i], cells[i]]);
  return readRelative(id, '', pairs);
}

/** Everything that a row can be found by. */
export function rowKeys(cells: string[], kinds: Array<FieldKind | undefined>): Set<string> {
  const person = relativeOf('', cells, kinds);
  const keys = new Set(familyKeys(person));
  // Whose name begins with one or two words, to put these people first.
  for (const count of [1, 2]) if (person.name.length >= count) keys.add(nameKey(person.name.slice(0, count)));
  for (const word of rowWords(cells)) keys.add(WORD + word);
  return keys;
}

function rowWords(cells: string[]): Set<string> {
  // The whole row at once: this runs for every row of an import.
  const words = new Set(wordsOf(cells.join(' | ')));
  for (const cell of cells) {
    const number = cell.includes(' ') && wholeNumber(cell);
    if (number) words.add(number);
  }
  return words;
}

export function countWords(keys: Iterable<string>, counter: WordCounter): void {
  for (const key of keys) if (key.startsWith(WORD) && !/\d/.test(key)) counter.add(key.slice(WORD.length));
}

export interface LargeStoreInfo {
  id: string;
  name: string;
  rows: number;
  bytes: number;
  createdAt: string;
  segments: SegmentInfo[];
  /** Databases from before the index have none, and must be imported again. */
  index?: IndexFile[];
}

/** File in the folder of the database that holds its vocabulary */
export const WORDS_FILE = 'words';
const wordsLabel = (store: string) => `${store}/${WORDS_FILE}`;

export async function sealWords(key: CryptoKey, store: string, words: Array<[string, number]>): Promise<Bytes> {
  return sealBytes(key, await through(new TextEncoder().encode(JSON.stringify(words)), new CompressionStream('deflate-raw')), wordsLabel(store));
}

const READ_TOGETHER = 64;
const SEGMENTS_TOGETHER = 8;
/** Directories of segments in memory, under half a megabyte each */
const MAX_OPEN = 128;
const MAX_COMPLETIONS = 8;
const MAX_CORRECTIONS = 5;
/** Ways to read a name whose words have several meanings */
const MAX_NAMES = 40;

/** Every choice of one word from each list. */
const combine = (lists: string[][]): string[][] =>
  lists.reduce<string[][]>((all, list) => all.flatMap((name) => list.map((w) => [...name, w])).slice(0, MAX_NAMES), [[]]);

type FileOf = (store: string, file: string) => Promise<Blob>;

interface Segment {
  reader: SegmentReader;
  kinds: Array<FieldKind | undefined>;
}

/** Where the rows with any of some keys are. */
type Term = Array<{ key: string; places: Places }>;

class Store {
  private opened = new Map<number, Promise<Segment>>();

  private constructor(
    readonly info: LargeStoreInfo,
    private key: CryptoKey,
    private fileOf: FileOf,
    private index: IndexReader,
    private vocabulary: Vocabulary
  ) {}

  static async open(info: LargeStoreInfo, key: CryptoKey, fileOf: FileOf): Promise<Store> {
    const files = await Promise.all(info.index!.map(async (f) => ({ info: f, blob: await fileOf(info.id, f.file.split('/')[1]) })));
    const sealed = new Uint8Array(await (await fileOf(info.id, WORDS_FILE)).arrayBuffer());
    const words = await through(await openBytes(key, sealed, wordsLabel(info.id)), new DecompressionStream('deflate-raw'));
    return new Store(
      info,
      key,
      fileOf,
      await IndexReader.open(key, info.segments.length, files),
      new Vocabulary(JSON.parse(new TextDecoder().decode(words)))
    );
  }

  segment(number: number): Promise<Segment> {
    let segment = this.opened.get(number);
    if (segment) this.opened.delete(number);
    else {
      const info = this.info.segments[number];
      segment = this.fileOf(this.info.id, info.file.split('/')[1])
        .then((blob) => SegmentReader.open(this.key, info, blob))
        .then((reader) => ({ reader, kinds: info.headers.map(fieldKind) }));
    }
    this.opened.set(number, segment);
    if (this.opened.size > MAX_OPEN) this.opened.delete(this.opened.keys().next().value!);
    return segment;
  }

  private async term(keys: string[]): Promise<Term> {
    const all = await Promise.all(keys.map(async (key) => ({ key, places: await this.index.places(key) })));
    return all.filter(({ places }) => places.size > 0);
  }

  async people(rows: Array<[segment: number, row: number]>): Promise<Array<{ person: Relative; cells: string[] }>> {
    const found = await Promise.all(
      rows.map(async ([s, row]) => {
        const { reader, kinds } = await this.segment(s);
        const cells = await reader.row(row);
        return cells && { person: relativeOf(`${LARGE_ID}${this.info.id}-${s}-${row}`, cells, kinds), cells };
      })
    );
    return found.filter((p) => p !== undefined);
  }

  /** Every row with one of the keys, or null when there are more than `max`. */
  async rowsWith(keys: string[], max: number): Promise<Array<[number, number]> | null> {
    const rows = new Map<string, [number, number]>();
    for (const { places } of await this.term(keys)) {
      for (const [s, inSegment] of places) {
        if (inSegment[0] === COMMON) return null;
        for (const row of inSegment) rows.set(`${s}-${row}`, [s, row]);
        if (rows.size > max) return null;
      }
    }
    return [...rows.values()];
  }

  /** The first rows that have all terms. Only segments that have them all are read. */
  private async rowsWithAll(terms: Term[], max: number, signal?: AbortSignal): Promise<Array<[number, number]>> {
    const segments = [...new Set(terms[0].flatMap(({ places }) => [...places.keys()]))]
      .filter((s) => terms.every((term) => term.some(({ places }) => places.has(s))))
      .sort((a, b) => a - b);
    const rows: Array<[number, number]> = [];
    // Often the first segment is enough, so begin with it alone.
    for (let i = 0, step = 1; i < segments.length && rows.length < max; i += step, step = Math.min(step * 2, SEGMENTS_TOGETHER)) {
      signal?.throwIfAborted();
      const found = await Promise.all(segments.slice(i, i + step).map((s) => this.rowsInSegment(s, terms, max)));
      rows.push(...found.flat());
    }
    return rows.slice(0, max);
  }

  private async rowsInSegment(s: number, terms: Term[], max: number): Promise<Array<[number, number]>> {
    const lists = await Promise.all(
      terms.map((term) =>
        Promise.all(
          term.map(async ({ key, places }) => {
            const here = places.get(s) ?? [];
            return here[0] === COMMON ? (await this.segment(s)).reader.commonRows(key) : here;
          })
        )
      )
    );
    // How many of the terms, one after another, each row has.
    const has = new Uint8Array(this.info.segments[s].rows);
    const both: Array<[number, number]> = [];
    lists.forEach((term, t) => {
      for (const list of term) {
        for (let n = 0; n < list.length && both.length < max; n++) {
          if (has[list[n]] !== t) continue;
          has[list[n]]++;
          if (t === lists.length - 1) both.push([s, list[n]]);
        }
      }
    });
    return both;
  }

  /** People with all the words, about `max` of them. */
  async search(query: string, max: number, signal?: AbortSignal): Promise<Array<{ person: Relative; rank: number }>> {
    const number = wholeNumber(query);
    const words = number ? [number] : wordsOf(query, true);
    if (words.length === 0) return [];
    const meant = await Promise.all(
      words.map(async (word, i) => {
        const more = i === words.length - 1 && !/\s$/.test(query) ? this.vocabulary.completions(word, MAX_COMPLETIONS) : [];
        const written = await this.term([word, ...more].map((w) => WORD + w));
        return written.length > 0 ? written : this.term(this.vocabulary.corrections(word, MAX_CORRECTIONS).map((w) => WORD + w));
      })
    );
    if (meant.some((term) => term.length === 0)) return [];
    signal?.throwIfAborted();
    const choices = meant.map((term) => term.map(({ key }) => key.slice(WORD.length)));

    // From the narrowest question to the widest: names that begin so, then the words anywhere.
    const steps = [meant];
    steps.unshift([await this.term(combine(choices.slice(0, 2)).map(nameKey)), ...meant.slice(2)]);
    if (words.length > 2) steps.unshift([await this.term(combine(choices.slice(0, 4)).map((name) => nameKeys(name)[0])), ...meant.slice(4)]);
    const found = new Map<string, { person: Relative; rank: number }>();
    for (const terms of steps) {
      if (terms[0].length === 0 || found.size >= max) continue;
      const rows = await this.rowsWithAll(terms, max, signal);
      for (let i = 0; i < rows.length; i += READ_TOGETHER) {
        signal?.throwIfAborted();
        for (const { person, cells } of await this.people(rows.slice(i, i + READ_TOGETHER))) {
          const has = rowWords(cells);
          if (!choices.every((choice) => choice.some((w) => has.has(w)))) continue;
          const written = words.filter((w) => has.has(w)).length;
          const place = choices.every((choice, w) => choice.includes(person.name[w]))
            ? 2
            : choices.every((choice) => choice.some((w) => person.name.includes(w)))
              ? 1
              : 0;
          // Words as they were typed, then the place in the name, then the shortest name.
          found.set(person.id, { person, rank: written * 1000 + place * 100 - Math.min(person.name.length, 99) });
        }
      }
    }
    return [...found.values()];
  }
}

/** All large databases together, as one searchable list of people. */
export class LargePeople implements FamilySource {
  private constructor(private stores: Store[]) {}

  static async open(infos: LargeStoreInfo[], key: CryptoKey, fileOf: FileOf): Promise<LargePeople> {
    return new LargePeople(await Promise.all(infos.filter((i) => i.index).map((info) => Store.open(info, key, fileOf))));
  }

  async find(keys: string[], keep: (p: Relative) => boolean, max: number): Promise<Relative[]> {
    const rows = await Promise.all(this.stores.map((store) => store.rowsWith(keys, MAX_NAMESAKES)));
    if (rows.some((r) => r === null) || rows.reduce((n, r) => n + r!.length, 0) > MAX_NAMESAKES) return [];
    const people = await Promise.all(this.stores.map((store, i) => store.people(rows[i]!)));
    return people
      .flat()
      .map((p) => p.person)
      .filter(keep)
      .slice(0, max);
  }

  private async read(id: string) {
    const [, storeId, segment, row] = id.split('-');
    const store = this.stores.find((s) => s.info.id === storeId);
    if (!store?.info.segments[Number(segment)]) return null;
    const { reader, kinds } = await store.segment(Number(segment));
    const cells = await reader.row(Number(row));
    return cells ? { store, reader, kinds, cells, row: Number(row) } : null;
  }

  async entity(id: string): Promise<Entity | null> {
    const at = await this.read(id);
    if (!at) return null;
    const fields = Object.fromEntries(at.reader.info.headers.map((h, i) => [h, at.cells[i] ?? '']));
    const record = { id: `dyn-${id}`, sourceName: at.store.info.name, importedAt: at.store.info.createdAt, fields };
    return { domain: 'default', ...entityFromRow(id, fields, record, `سجل ${at.row + 1}`) };
  }

  private async entities(people: Relative[]): Promise<Entity[]> {
    return (await Promise.all(people.map((p) => this.entity(p.id)))).filter((e) => e !== null);
  }

  /** Any words of any column in any order, the last one perhaps unfinished; or a whole number. */
  async search(query: string, max: number, signal?: AbortSignal): Promise<Entity[]> {
    const found = (await Promise.all(this.stores.map((store) => store.search(query, max, signal)))).flat();
    found.sort((a, b) => b.rank - a.rank);
    return this.entities(found.slice(0, max).map((f) => f.person));
  }

  /** The person with the relatives around, ready for the workspace. Null when the database was deleted. */
  async family(id: string): Promise<{ entities: Entity[]; relations: RelationEdge[] } | null> {
    const at = await this.read(id);
    if (!at) return null;
    const { people, edges } = await familyAround(this, relativeOf(id, at.cells, at.kinds), MAX_MAP_PEOPLE);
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

/** Share of the work that is done when the file has been read. The rest is the merge of the index. */
const READING = 0.8;
const gigabytes = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;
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
  interface BuildWorker {
    worker: Worker;
    waiting: number;
    rows: number;
    bytes: number;
    parts: number;
    done?: Extract<BuildReply, { type: 'done' }>;
    index?: IndexFile;
    saved?: boolean;
  }
  const workers: BuildWorker[] = [];
  let failure: Error | undefined;
  let wake = () => {};
  const sum = (of: (w: BuildWorker) => number) => workers.reduce((n, w) => n + of(w), 0);
  const { quota = Infinity, usage = 0 } = await navigator.storage.estimate();
  const free = quota - usage;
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
      const state: BuildWorker = { worker, waiting: 0, rows: 0, bytes: 0, parts: 0 };
      worker.onmessage = ({ data }: MessageEvent<BuildReply>) => {
        if (data.type === 'read') {
          state.waiting--;
          state.rows = data.rows;
          state.bytes = data.bytes;
        } else if (data.type === 'done') state.done = data;
        else if (data.type === 'part') state.parts++;
        else if (data.type === 'merged') state.index = data.index;
        else if (data.type === 'saved') state.saved = true;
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
      const read = Math.min(1, (at + READ_BYTES) / file.size);
      const needed = sum((w) => w.bytes) / read;
      if (needed > free) {
        throw new Error(`تحتاج القاعدة نحو ${gigabytes(needed)} والمتاح للمتصفح ${gigabytes(free)}. فرّغ مساحة على القرص أو قسّم الملف`);
      }
      onProgress({ part: read * READING, rows: sum((w) => w.rows) });
    }
    assembler?.end();
    await sendRecords();
    workers.forEach((w) => w.worker.postMessage({ type: 'end' } satisfies BuildMessage));
    await until(() => workers.every((w) => w.done));

    const segments = workers.flatMap((w) => w.done!.segments);
    const runs = workers.flatMap((w) => w.done!.runs);
    const rows = segments.reduce((n, s) => n + s.rows, 0);
    if (rows === 0) throw new Error('لا توجد صفوف في الملف');
    const parts = 2 ** partBits(runs.length);
    workers.forEach(({ worker }, i) => {
      const [from, to] = [i, i + 1].map((n) => Math.floor((n * parts) / workers.length));
      worker.postMessage({ type: 'merge', runs, from, to } satisfies BuildMessage);
    });
    await until(() => {
      onProgress({ part: READING + (1 - READING) * (sum((w) => w.parts) / parts), rows });
      return workers.every((w) => w.index);
    });
    const index = workers.map((w) => w.index!);
    const store = await folder.getDirectoryHandle(id);
    for (const run of runs) await store.removeEntry(run.file.split('/')[1]);

    // A worker writes files, because pages cannot in Safari.
    const save = async (name: string, bytes: Bytes) => {
      workers[0].saved = false;
      workers[0].worker.postMessage({ type: 'save', name, bytes } satisfies BuildMessage);
      await until(() => workers[0].saved === true);
    };
    await save(WORDS_FILE, await sealWords(key, id, mergeWords(workers.map((w) => w.done!.words))));
    const info: LargeStoreInfo = {
      id,
      name: file.name,
      rows,
      bytes: [...segments, ...index].reduce((n, f) => n + f.size, 0),
      createdAt: new Date().toISOString(),
      segments,
      index,
    };
    // Written last: without it the import never happened.
    await save(MANIFEST, await sealBytes(key, new TextEncoder().encode(JSON.stringify(info)), manifestLabel(id)));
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
