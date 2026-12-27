// Turns the text of a very large file into the encrypted files of a large database.
import { parseDelimitedLine } from '../utils/delimited';
import { createReaderFor, RecordReader } from '../utils/records';
import { countWords, rowKeys } from '../utils/largeStore';
import { FieldKind, fieldKind } from '../utils/fields';
import { CELL_END, MAX_CELLS, ROW_END, SegmentInfo, SegmentWriter } from '../utils/segment';
import { Bytes, IndexFile, mergeRuns, RunInfo, SealedFile, writeRun } from '../utils/termIndex';
import { WordCounter } from '../utils/words';

export type BuildMessage =
  | { type: 'start'; key: CryptoKey; folder: string; name: string; ext: string; headers?: string[]; delimiter?: string }
  /** Whole records, one per line or, when lines can be inside a record, divided by ROW_END. Without headers: any text. */
  | { type: 'text'; text: string; divider: string }
  | { type: 'end' }
  /** After all workers are done: a share of the index, from the runs of all of them */
  | { type: 'merge'; runs: RunInfo[]; from: number; to: number }
  | { type: 'save'; name: string; bytes: Bytes };

export type BuildReply =
  /** `bytes`: disk space needed so far, with room for the merge */
  | { type: 'read'; rows: number; bytes: number }
  | { type: 'done'; segments: SegmentInfo[]; runs: RunInfo[]; words: Array<[string, number]> }
  | { type: 'part' }
  | { type: 'merged'; index: IndexFile }
  | { type: 'saved' }
  | { type: 'error'; error: string };

// Only workers have it, so TypeScript's list for pages does not.
interface SyncFile {
  write(bytes: Uint8Array, options: { at: number }): number;
  flush(): void;
  close(): void;
}

const ctx = self as unknown as {
  postMessage: (msg: BuildReply) => void;
  onmessage: ((ev: MessageEvent<BuildMessage>) => void) | null;
};

const DISK_FULL = 'لا توجد مساحة كافية على القرص';
const MARKS = new RegExp(`[${ROW_END}${CELL_END}]`, 'g');

let job: Extract<BuildMessage, { type: 'start' }>;
let headers: string[] = [];
let kinds: Array<FieldKind | undefined> = [];
let positions = new Map<string, number>();
let folder: FileSystemDirectoryHandle;
let writer: SegmentWriter | undefined;
let reader: RecordReader | undefined;
let buffer: Float64Array | undefined;
const segments: SegmentInfo[] = [];
const runs: RunInfo[] = [];
const words = new WordCounter();
let read = 0;
let bytes = 0;

function setHeaders(names: string[]) {
  headers = names;
  kinds = names.map(fieldKind);
  positions = new Map(names.map((h, i) => [h, i]));
}

async function createFile(name: string): Promise<SyncFile> {
  const handle = await folder.getFileHandle(name, { create: true });
  return (handle as unknown as { createSyncAccessHandle(): Promise<SyncFile> }).createSyncAccessHandle();
}

// A full disk writes less than asked, and that must not pass as a good file.
function writeAll(to: SyncFile, bytes: Uint8Array, at: number): void {
  if (to.write(bytes, { at }) !== bytes.length) throw new Error(DISK_FULL);
}

async function openSealed(name: string): Promise<{ sealed: SealedFile; close: () => void }> {
  const sync = await createFile(name);
  const sealed: SealedFile = new SealedFile(job.key, `${job.folder}/${name}`, (b) => writeAll(sync, b, sealed.size));
  const close = () => {
    sync.flush();
    sync.close();
  };
  return { sealed, close };
}

let closeFile = () => {};

async function openSegment(): Promise<void> {
  const { sealed, close } = await openSealed(`${job.name}-${segments.length}`);
  closeFile = close;
  buffer ??= new Float64Array(MAX_CELLS);
  writer = new SegmentWriter(sealed, buffer);
}

async function closeSegment(): Promise<void> {
  if (!writer) return;
  const { info, cells } = await writer.finish(headers);
  closeFile();
  const { sealed, close } = await openSealed(`run-${job.name}-${segments.length}`);
  runs.push(await writeRun(cells, sealed));
  close();
  segments.push(info);
  // The merged index is about as large as the runs, and both exist until it is finished.
  bytes += info.size + 2 * sealed.size;
  writer = undefined;
}

// Rows wait here while a new file is opened, because the readers cannot wait.
let queue: string[][] = [];

async function store(): Promise<void> {
  const rows = queue;
  queue = [];
  for (const cells of rows) {
    if (!cells.some(Boolean)) continue;
    while (cells.length > headers.length) setHeaders([...headers, `عمود_${headers.length + 1}`]);
    const keys = rowKeys(cells, kinds);
    countWords(keys, words);
    if (!writer?.hasRoom(keys.size)) {
      await closeSegment();
      await openSegment();
    }
    writer!.add(cells.join(CELL_END), keys);
    read++;
  }
  await writer?.flush();
}

const clean = (cell: string) => (cell.includes(CELL_END) || cell.includes(ROW_END) ? cell.replace(MARKS, ' ') : cell);

async function handle(msg: BuildMessage): Promise<void> {
  if (msg.type === 'start') {
    job = msg;
    if (msg.headers) setHeaders(msg.headers);
    else {
      reader = createReaderFor(msg.ext, (fields) => {
        const cells: string[] = [];
        for (const [header, value] of Object.entries(fields)) {
          let i = positions.get(header);
          if (i === undefined) {
            i = headers.length;
            setHeaders([...headers, header]);
          }
          cells[i] = clean(value);
        }
        queue.push(Array.from(cells, (c) => c ?? ''));
      });
    }
    const root = await navigator.storage.getDirectory();
    folder = await (await root.getDirectoryHandle('large')).getDirectoryHandle(msg.folder);
    return;
  }
  if (msg.type === 'save') {
    const saved = await createFile(msg.name);
    writeAll(saved, msg.bytes, 0);
    saved.flush();
    saved.close();
    ctx.postMessage({ type: 'saved' });
    return;
  }
  if (msg.type === 'merge') {
    const all = await Promise.all(
      msg.runs.map(async (info) => ({ info, blob: await (await folder.getFileHandle(info.file.split('/')[1])).getFile() }))
    );
    const { sealed, close } = await openSealed(`index-${job.name}`);
    const index = await mergeRuns(job.key, all, msg, sealed, () => ctx.postMessage({ type: 'part' }));
    close();
    ctx.postMessage({ type: 'merged', index });
    return;
  }
  if (msg.type === 'text') {
    if (reader) reader.push(msg.text);
    else {
      for (const record of msg.text.split(msg.divider)) {
        if (record.trim()) queue.push(parseDelimitedLine(record, job.delimiter!));
      }
    }
    await store();
    ctx.postMessage({ type: 'read', rows: read, bytes });
    return;
  }
  reader?.end();
  await store();
  await closeSegment();
  buffer = undefined; // Its 128 MB are needed for the merge.
  ctx.postMessage({ type: 'done', segments, runs, words: words.result() });
}

let last = Promise.resolve();
ctx.onmessage = ({ data }) => {
  last = last
    .then(() => handle(data))
    .catch((err) => {
      const full = err instanceof DOMException && err.name === 'QuotaExceededError';
      ctx.postMessage({ type: 'error', error: full ? DISK_FULL : err instanceof Error ? err.message : String(err) });
    });
};
