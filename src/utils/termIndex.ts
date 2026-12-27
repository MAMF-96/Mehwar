/**
 * The index of a large database, as in a search engine: for every word, the rows that hold it.
 *
 * Each segment first writes a sorted run of its cells (hash of a word, row). The runs are then
 * merged into one index, so a lookup reads one or two pages however many rows there are. A word
 * that is common in a segment has only a mark here; its rows stay in the segment.
 */
import { hashKey } from './peopleIndex';
import { openBytes, sealBytes } from './vault';

export type Bytes = Uint8Array<ArrayBuffer>;

/** A cell is one exact number: 32 bits of hash, 21 bits of row. */
export const SLOTS = 2 ** 21;
/** Stands in place of a row: the word is common in this segment. */
export const COMMON = SLOTS - 1;
const HASHES = 2 ** 32;
const PAGE_CELLS = 8192;
/** Files read at the same time */
const READ_TOGETHER = 64;

export const hashOf = (key: string): number => Math.floor(hashKey(key) / 256);
export const label = (file: string, at: number) => `${file}:${at}`;

/** Position of the last item that is not above the value, or `from` - 1. */
export function lastAtMost(sorted: ArrayLike<number>, value: number, from = 0, to = sorted.length): number {
  let low = from;
  let high = to;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (sorted[mid] <= value) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}

/** Rows of rare words differ by about 30 bits, rows of common words by a few. */
const LENGTHS = [1, 3, 4, 7];

/** Sorted whole numbers as their differences: 2 bits for the length, then the bytes. */
export function packSorted(values: ArrayLike<number>): Bytes {
  const head = 4 + Math.ceil(values.length / 4);
  const out = new Uint8Array(head + values.length * 7);
  new DataView(out.buffer).setUint32(0, values.length);
  let at = head;
  let before = 0;
  for (let i = 0; i < values.length; i++) {
    let gap = values[i] - before;
    before = values[i];
    const code = gap < 256 ? 0 : gap < 2 ** 24 ? 1 : gap < 2 ** 32 ? 2 : 3;
    out[4 + (i >> 2)] |= code << ((i & 3) * 2);
    for (let n = LENGTHS[code]; n > 0; n--) {
      out[at++] = gap % 256;
      gap = Math.floor(gap / 256);
    }
  }
  return out.slice(0, at);
}

export function unpackSorted(bytes: Bytes): Float64Array {
  const count = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0);
  const out = new Float64Array(count);
  let at = 4 + Math.ceil(count / 4);
  let value = 0;
  for (let i = 0; i < count; i++) {
    const length = LENGTHS[(bytes[4 + (i >> 2)] >> ((i & 3) * 2)) & 3];
    let unit = 1;
    for (let n = 0; n < length; n++) {
      value += bytes[at++] * unit;
      unit *= 256;
    }
    out[i] = value;
  }
  return out;
}

/** Appends encrypted pieces to one file. The place is part of the encryption. */
export class SealedFile {
  size = 0;
  constructor(
    private key: CryptoKey,
    readonly name: string,
    private write: (bytes: Bytes) => void
  ) {}

  /** Returns where the piece starts. */
  async append(bytes: Bytes): Promise<number> {
    const at = this.size;
    const sealed = await sealBytes(this.key, bytes, label(this.name, at));
    this.write(sealed);
    this.size += sealed.length;
    return at;
  }
}

export async function readSealed(key: CryptoKey, blob: Blob, name: string, from: number, to: number): Promise<Bytes> {
  return openBytes(key, new Uint8Array(await blob.slice(from, to).arrayBuffer()), label(name, from));
}

/** The sorted cells of one segment, needed only until the merge. */
export interface RunInfo {
  file: string;
  /** First cell of each page */
  firsts: number[];
  /** Where each page starts, and one past the last */
  pages: number[];
}

export async function writeRun(cells: Float64Array, to: SealedFile): Promise<RunInfo> {
  const run: RunInfo = { file: to.name, firsts: [], pages: [] };
  for (let i = 0; i < cells.length; i += PAGE_CELLS) {
    run.firsts.push(cells[i]);
    run.pages.push(await to.append(packSorted(cells.subarray(i, i + PAGE_CELLS))));
  }
  run.pages.push(to.size);
  return run;
}

/** Bits of the hash that choose the part: about half a segment of cells for each, to sort in memory. */
export const partBits = (segments: number): number => Math.ceil(Math.log2(Math.max(1, segments))) + 1;

export interface IndexFile {
  file: string;
  /** Parts of the hash range in this file */
  from: number;
  to: number;
  directoryAt: number;
  size: number;
}

/**
 * Merges the parts `from` to `to` of all runs into one file.
 * In a part the top bits of the hash are known, which leaves room for the number of the segment.
 */
export async function mergeRuns(
  key: CryptoKey,
  runs: Array<{ info: RunInfo; blob: Blob }>,
  { from, to }: { from: number; to: number },
  out: SealedFile,
  onPart: () => void
): Promise<IndexFile> {
  const bits = partBits(runs.length);
  const hashes = HASHES / 2 ** bits;
  const rows = SLOTS * 2 ** bits;
  const starts: number[] = [];
  const firsts: number[] = [];
  const pages: number[] = [];
  const cursors = runs.map(({ info }) => ({
    page: Math.max(0, lastAtMost(info.firsts, from * hashes * SLOTS)),
    rest: new Float64Array(0) as Float64Array,
  }));

  for (let part = from; part < to; part++) {
    const start = part * hashes;
    const end = (start + hashes) * SLOTS;
    const pieces: Float64Array[] = [];
    const take = async (s: number) => {
      const { info, blob } = runs[s];
      const cursor = cursors[s];
      for (;;) {
        const cut = lastAtMost(cursor.rest, end - 1) + 1;
        const skip = lastAtMost(cursor.rest, start * SLOTS - 1) + 1;
        const piece = cursor.rest.slice(skip, cut);
        for (let i = 0; i < piece.length; i++) {
          const hash = Math.floor(piece[i] / SLOTS);
          piece[i] = (hash - start) * rows + s * SLOTS + (piece[i] - hash * SLOTS);
        }
        if (piece.length > 0) pieces.push(piece);
        cursor.rest = cursor.rest.slice(cut);
        if (cursor.rest.length > 0 || !(info.firsts[cursor.page] < end)) return;
        const { page } = cursor;
        cursor.rest = unpackSorted(await readSealed(key, blob, info.file, info.pages[page], info.pages[page + 1]));
        cursor.page++;
      }
    };
    for (let s = 0; s < runs.length; s += READ_TOGETHER) {
      await Promise.all(runs.slice(s, s + READ_TOGETHER).map((_, i) => take(s + i)));
    }
    const cells = new Float64Array(pieces.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const piece of pieces) {
      cells.set(piece, at);
      at += piece.length;
    }
    cells.sort();
    starts.push(firsts.length);
    for (let i = 0; i < cells.length; i += PAGE_CELLS) {
      firsts.push(cells[i]);
      pages.push(await out.append(packSorted(cells.subarray(i, i + PAGE_CELLS))));
    }
    onPart();
  }
  starts.push(firsts.length);
  pages.push(out.size);
  const directory = new Float64Array(starts.length + firsts.length + pages.length);
  directory.set(starts);
  directory.set(firsts, starts.length);
  directory.set(pages, starts.length + firsts.length);
  const directoryAt = await out.append(new Uint8Array(directory.buffer));
  return { file: out.name, from, to, directoryAt, size: out.size };
}

/** Rows of a word in each segment that holds it. COMMON as the only row: ask the segment. */
export type Places = Map<number, number[]>;

export class IndexReader {
  private constructor(
    private key: CryptoKey,
    private bits: number,
    private files: Array<{ info: IndexFile; blob: Blob; starts: Float64Array; firsts: Float64Array; pages: Float64Array }>
  ) {}

  static async open(key: CryptoKey, segments: number, files: Array<{ info: IndexFile; blob: Blob }>): Promise<IndexReader> {
    return new IndexReader(
      key,
      partBits(segments),
      await Promise.all(
        files.map(async ({ info, blob }) => {
          const all = new Float64Array((await readSealed(key, blob, info.file, info.directoryAt, info.size)).buffer);
          const parts = info.to - info.from + 1;
          const pages = (all.length - parts - 1) / 2;
          return {
            info,
            blob,
            starts: all.subarray(0, parts),
            firsts: all.subarray(parts, parts + pages),
            pages: all.subarray(parts + pages),
          };
        })
      )
    );
  }

  /** Two words can share a hash, so compare the row itself. */
  async places(key: string): Promise<Places> {
    const hash = hashOf(key);
    const hashes = HASHES / 2 ** this.bits;
    const rows = SLOTS * 2 ** this.bits;
    const part = Math.floor(hash / hashes);
    const found: Places = new Map();
    const file = this.files.find(({ info }) => info.from <= part && part < info.to);
    if (!file) return found;
    const { info, blob, starts, firsts, pages } = file;
    const first = starts[part - info.from];
    const last = starts[part - info.from + 1];
    const start = (hash - part * hashes) * rows;
    for (let p = Math.max(first, lastAtMost(firsts, start, first, last)); p < last && firsts[p] < start + rows; p++) {
      const cells = unpackSorted(await readSealed(this.key, blob, info.file, pages[p], pages[p + 1]));
      for (let i = lastAtMost(cells, start - 1) + 1; i < cells.length && cells[i] < start + rows; i++) {
        const segment = Math.floor((cells[i] - start) / SLOTS);
        const row = cells[i] - start - segment * SLOTS;
        const inSegment = found.get(segment);
        if (inSegment) inSegment.push(row);
        else found.set(segment, [row]);
      }
    }
    return found;
  }
}
