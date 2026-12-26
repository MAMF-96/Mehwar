/**
 * One file of a large database: encrypted blocks of rows, then a sorted table that finds rows by
 * key. Only the small directory of a file is kept in memory, so the size of the data does not matter.
 */
import { hashKey } from './peopleIndex';
import { openBytes, sealBytes } from './vault';

type Bytes = Uint8Array<ArrayBuffer>;

/** Row number and key hash share one exact number: 32 bits of hash, 21 bits of row. */
const ROWS = 2 ** 21;
export const MAX_SEGMENT_ROWS = ROWS;
/** 128 MB while it is being sorted */
const MAX_CELLS = 2 ** 24;
const PAGE_CELLS = 8192;
/** Small, because each person that is looked up costs one block */
const BLOCK_CHARS = 16 * 1024;
export const CELL_END = '\u001f';
export const ROW_END = '\u001e';

const cellOf = (key: string) => Math.floor(hashKey(key) / 256) * ROWS;

interface Directory {
  /** Where each block of rows starts, and one past the last */
  blocks: number[];
  /** Number of the first row in each block */
  firstRows: number[];
  pages: number[];
  /** First cell of each page of the table */
  firstCells: number[];
}

export interface SegmentInfo {
  file: string;
  rows: number;
  headers: string[];
  directoryAt: number;
  size: number;
}

async function through(bytes: Bytes, stream: CompressionStream | DecompressionStream): Promise<Bytes> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

const label = (file: string, at: number) => `${file}:${at}`;

/** `write` appends. */
export class SegmentWriter {
  rows = 0;
  private cells: Float64Array;
  private cellCount = 0;
  private text: string[] = [];
  private chars = 0;
  private waiting: string[] = [];
  private at = 0;
  private directory: Directory = { blocks: [], firstRows: [0], pages: [], firstCells: [] };

  constructor(
    private key: CryptoKey,
    private file: string,
    private write: (bytes: Bytes) => void,
    /** Reused from one file to the next: 128 MB is slow to get again and again */
    buffer?: Float64Array
  ) {
    this.cells = buffer ?? new Float64Array(MAX_CELLS);
  }

  /** Room for one more row with this many keys? */
  hasRoom(keys: number): boolean {
    return this.rows < MAX_SEGMENT_ROWS && this.cellCount + keys <= this.cells.length;
  }

  add(row: string, keys: readonly string[]): void {
    for (const key of keys) this.cells[this.cellCount++] = cellOf(key) + this.rows;
    this.rows++;
    this.text.push(row);
    this.chars += row.length;
    if (this.chars >= BLOCK_CHARS) this.endBlock();
  }

  private endBlock(): void {
    this.waiting.push(this.text.join(ROW_END));
    this.directory.firstRows.push(this.rows);
    this.text = [];
    this.chars = 0;
  }

  /** The place is part of the encryption, so blocks are packed together but sealed one by one. */
  async flush(): Promise<void> {
    const texts = this.waiting;
    this.waiting = [];
    const encoder = new TextEncoder();
    const packed = await Promise.all(texts.map((t) => through(encoder.encode(t), new CompressionStream('deflate-raw'))));
    for (const bytes of packed) {
      this.directory.blocks.push(this.at);
      await this.append(bytes);
    }
  }

  private async append(bytes: Bytes): Promise<void> {
    const sealed = await sealBytes(this.key, bytes, label(this.file, this.at));
    this.write(sealed);
    this.at += sealed.length;
  }

  async finish(headers: string[]): Promise<SegmentInfo> {
    if (this.text.length > 0) this.endBlock();
    await this.flush();
    this.directory.blocks.push(this.at);
    const table = this.cells.subarray(0, this.cellCount).sort();
    for (let i = 0; i < table.length; i += PAGE_CELLS) {
      const page = table.slice(i, i + PAGE_CELLS);
      this.directory.pages.push(this.at);
      this.directory.firstCells.push(page[0]);
      await this.append(new Uint8Array(page.buffer as ArrayBuffer));
    }
    this.directory.pages.push(this.at);
    const directoryAt = this.at;
    await this.append(await through(new TextEncoder().encode(JSON.stringify(this.directory)), new CompressionStream('deflate-raw')));
    return { file: this.file, rows: this.rows, headers, directoryAt, size: this.at };
  }
}

/** Position of the last item that is not above the value, or -1. */
function lastAtMost(sorted: ArrayLike<number>, value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (sorted[mid] <= value) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}

const BLOCKS_IN_MEMORY = 24;

export class SegmentReader {
  private blocks = new Map<number, Promise<string[]>>();

  private constructor(
    private key: CryptoKey,
    readonly info: SegmentInfo,
    private blob: Blob,
    private directory: Directory
  ) {}

  static async open(key: CryptoKey, info: SegmentInfo, blob: Blob): Promise<SegmentReader> {
    const sealed = new Uint8Array(await blob.slice(info.directoryAt, info.size).arrayBuffer());
    const packed = await openBytes(key, sealed, label(info.file, info.directoryAt));
    const text = new TextDecoder().decode(await through(packed, new DecompressionStream('deflate-raw')));
    return new SegmentReader(key, info, blob, JSON.parse(text) as Directory);
  }

  private async read(from: number, to: number): Promise<Bytes> {
    const sealed = new Uint8Array(await this.blob.slice(from, to).arrayBuffer());
    return openBytes(this.key, sealed, label(this.info.file, from));
  }

  /** Rows that may have the key, at most `max`: compare the row itself. */
  async rowsWith(key: string, max: number): Promise<number[]> {
    const start = cellOf(key);
    const { pages, firstCells } = this.directory;
    const rows: number[] = [];
    // A cell equal to the start can already stand at the end of the page before.
    for (let page = Math.max(0, lastAtMost(firstCells, start - 1)); firstCells[page] < start + ROWS; page++) {
      const cells = new Float64Array((await this.read(pages[page], pages[page + 1])).buffer);
      for (let i = lastAtMost(cells, start - 1) + 1; i < cells.length && cells[i] < start + ROWS; i++) {
        rows.push(cells[i] - start);
        if (rows.length >= max) return rows;
      }
    }
    return rows;
  }

  async row(row: number): Promise<string[] | undefined> {
    const block = lastAtMost(this.directory.firstRows, row);
    let rows = this.blocks.get(block);
    if (rows) this.blocks.delete(block);
    else {
      rows = this.read(this.directory.blocks[block], this.directory.blocks[block + 1])
        .then((packed) => through(packed, new DecompressionStream('deflate-raw')))
        .then((bytes) => new TextDecoder().decode(bytes).split(ROW_END));
    }
    // The newest is last, so the first one is the one to forget.
    this.blocks.set(block, rows);
    if (this.blocks.size > BLOCKS_IN_MEMORY) this.blocks.delete(this.blocks.keys().next().value!);
    return (await rows)[row - this.directory.firstRows[block]]?.split(CELL_END);
  }
}
