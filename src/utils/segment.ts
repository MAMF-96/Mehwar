/**
 * One file of a large database: encrypted blocks of rows, then the rows of its common words.
 * Only the small directory of a file is kept in memory, so the size of the data does not matter.
 */
import { Bytes, COMMON, hashOf, lastAtMost, packSorted, readSealed, SealedFile, SLOTS, unpackSorted } from './termIndex';

/** The last slot is the mark of a common word. */
export const MAX_SEGMENT_ROWS = SLOTS - 1;
/** 128 MB while it is being sorted */
export const MAX_CELLS = 2 ** 24;
/** A word in more rows of one segment than this keeps its rows in the segment. */
const MAX_RARE = 256;
/** Small, because each person that is looked up costs one block */
const BLOCK_CHARS = 16 * 1024;
export const CELL_END = '\u001f';
export const ROW_END = '\u001e';

interface Directory {
  /** Where each block of rows starts, and one past the last */
  blocks: number[];
  /** Number of the first row in each block */
  firstRows: number[];
  /** Hashes of the common words, sorted */
  common: number[];
  /** Where the rows of each common word start, and one past the last */
  commonAt: number[];
}

export interface SegmentInfo {
  file: string;
  rows: number;
  headers: string[];
  directoryAt: number;
  size: number;
}

export async function through(bytes: Bytes, stream: CompressionStream | DecompressionStream): Promise<Bytes> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

export class SegmentWriter {
  rows = 0;
  private cells: Float64Array;
  private cellCount = 0;
  private text: string[] = [];
  private chars = 0;
  private waiting: string[] = [];
  private directory: Directory = { blocks: [], firstRows: [0], common: [], commonAt: [] };

  constructor(
    private file: SealedFile,
    /** Reused from one file to the next: 128 MB is slow to get again and again */
    buffer?: Float64Array
  ) {
    this.cells = buffer ?? new Float64Array(MAX_CELLS);
  }

  /** Room for one more row with this many keys? */
  hasRoom(keys: number): boolean {
    return this.rows < MAX_SEGMENT_ROWS && this.cellCount + keys <= this.cells.length;
  }

  add(row: string, keys: Iterable<string>): void {
    for (const key of keys) this.cells[this.cellCount++] = hashOf(key) * SLOTS + this.rows;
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

  /** Blocks are packed together but sealed one by one, because their place is part of the encryption. */
  async flush(): Promise<void> {
    const texts = this.waiting;
    this.waiting = [];
    const encoder = new TextEncoder();
    const packed = await Promise.all(texts.map((t) => through(encoder.encode(t), new CompressionStream('deflate-raw'))));
    for (const bytes of packed) this.directory.blocks.push(await this.file.append(bytes));
  }

  /** `cells` are for the run of this segment. They live in the buffer, so write them before the next segment. */
  async finish(headers: string[]): Promise<{ info: SegmentInfo; cells: Float64Array }> {
    if (this.text.length > 0) this.endBlock();
    await this.flush();
    this.directory.blocks.push(this.file.size);
    const table = this.cells.subarray(0, this.cellCount).sort();
    let kept = 0;
    for (let start = 0; start < table.length; ) {
      const hash = Math.floor(table[start] / SLOTS);
      let end = start + 1;
      while (end < table.length && table[end] < (hash + 1) * SLOTS) end++;
      if (end - start > MAX_RARE) {
        this.directory.common.push(hash);
        this.directory.commonAt.push(await this.file.append(packSorted(table.subarray(start, end).map((c) => c - hash * SLOTS))));
        table[kept++] = hash * SLOTS + COMMON;
      } else {
        table.copyWithin(kept, start, end);
        kept += end - start;
      }
      start = end;
    }
    this.directory.commonAt.push(this.file.size);
    const directoryAt = await this.file.append(
      await through(new TextEncoder().encode(JSON.stringify(this.directory)), new CompressionStream('deflate-raw'))
    );
    return {
      info: { file: this.file.name, rows: this.rows, headers, directoryAt, size: this.file.size },
      cells: table.subarray(0, kept),
    };
  }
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
    const packed = await readSealed(key, blob, info.file, info.directoryAt, info.size);
    const text = new TextDecoder().decode(await through(packed, new DecompressionStream('deflate-raw')));
    return new SegmentReader(key, info, blob, JSON.parse(text) as Directory);
  }

  private read(from: number, to: number): Promise<Bytes> {
    return readSealed(this.key, this.blob, this.info.file, from, to);
  }

  /** All rows of a word that the index marks as common here. */
  async commonRows(key: string): Promise<ArrayLike<number>> {
    const { common, commonAt } = this.directory;
    const hash = hashOf(key);
    const at = lastAtMost(common, hash);
    return common[at] === hash ? unpackSorted(await this.read(commonAt[at], commonAt[at + 1])) : [];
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
