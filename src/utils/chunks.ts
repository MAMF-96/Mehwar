const AVERAGE_LENGTH = 1024;
export const MAX_CHUNK_LENGTH = 8192;

function endsChunk(id: string): boolean {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h ^ (h >>> 15)) >>> 0) % AVERAGE_LENGTH === 0;
}

export type Chunks<T> = ReadonlyArray<readonly T[]>;

/**
 * Cuts a list into chunks. The id of an item decides whether a chunk ends there, not its
 * position, so adding or deleting one item changes one chunk and leaves the others alone.
 * An unchanged chunk is returned as the very same array as last time: compare with ===.
 */
export function createChunker<T>(idOf: (item: T) => string): (items: readonly T[]) => Chunks<T> {
  let lastItems: readonly T[] | undefined;
  let chunks: Chunks<T> = [];
  return (items) => {
    if (items === lastItems) return chunks;
    const previous = new Map(chunks.map((c) => [c[0], c]));
    const lastChunk = chunks.at(-1);
    const next: Array<readonly T[]> = [];
    for (let start = 0; start < items.length; ) {
      const known = previous.get(items[start]);
      let end = start + (known?.length ?? 0);
      // The last chunk ended with the list, not at its own boundary.
      let same = known !== undefined && (known !== lastChunk || end === items.length);
      for (let i = start; same && i < end; i++) same = known![i - start] === items[i];
      if (!same) {
        end = start + 1;
        while (end < items.length && end - start < MAX_CHUNK_LENGTH && !endsChunk(idOf(items[end - 1]))) end++;
      }
      next.push(same ? known! : items.slice(start, end));
      start = end;
    }
    lastItems = items;
    chunks = next;
    return chunks;
  };
}
