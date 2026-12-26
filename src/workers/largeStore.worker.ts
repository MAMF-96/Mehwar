// Turns the text of a very large file into the encrypted files of a large database.
import { parseDelimitedLine } from '../utils/delimited';
import { createReaderFor, RecordReader } from '../utils/records';
import { rowKeys } from '../utils/largeStore';
import { FieldKind, fieldKind } from '../utils/fields';
import { CELL_END, ROW_END, SegmentInfo, SegmentWriter } from '../utils/segment';

export type BuildMessage =
  | { type: 'start'; key: CryptoKey; folder: string; name: string; ext: string; headers?: string[]; delimiter?: string }
  /** Whole records, one per line or, when lines can be inside a record, divided by ROW_END. Without headers: any text. */
  | { type: 'text'; text: string; divider: string }
  | { type: 'end' }
  /** The last file, after the page has joined what all workers made */
  | { type: 'manifest'; name: string; bytes: Uint8Array<ArrayBuffer> };

export type BuildReply =
  | { type: 'read'; rows: number }
  | { type: 'sealed' }
  | { type: 'done'; segments: SegmentInfo[] }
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
let file: SyncFile | undefined;
let writer: SegmentWriter | undefined;
let reader: RecordReader | undefined;
let buffer: Float64Array | undefined;
const segments: SegmentInfo[] = [];
let read = 0;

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

async function openSegment(): Promise<void> {
  const name = `${job.name}-${segments.length}`;
  const sync = await createFile(name);
  file = sync;
  let at = 0;
  buffer ??= new Float64Array(2 ** 24);
  writer = new SegmentWriter(
    job.key,
    `${job.folder}/${name}`,
    (bytes) => {
      writeAll(sync, bytes, at);
      at += bytes.length;
    },
    buffer
  );
}

async function closeSegment(): Promise<void> {
  if (!writer || !file) return;
  if (writer.rows > 0) segments.push(await writer.finish(headers));
  file.flush();
  file.close();
  writer = file = undefined;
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
    if (!writer?.hasRoom(keys.length)) {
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
  if (msg.type === 'manifest') {
    const manifest = await createFile(msg.name);
    writeAll(manifest, msg.bytes, 0);
    manifest.flush();
    manifest.close();
    ctx.postMessage({ type: 'sealed' });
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
    ctx.postMessage({ type: 'read', rows: read });
    return;
  }
  reader?.end();
  await store();
  await closeSegment();
  ctx.postMessage({ type: 'done', segments });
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
