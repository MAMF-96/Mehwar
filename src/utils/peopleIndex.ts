/**
 * Lookups over millions of people and links.
 *
 * Each chunk of about a thousand items has small sorted tables of its own. An edit replaces one
 * chunk, so only that chunk is indexed again. The tables hold hashes, not text, so every hit is
 * checked against the real record before it counts.
 */
import { Entity, EntityType, RelationEdge } from '../types/schema';
import { extractEntityFieldEntries } from './autoLinker';
import { Chunks, createChunker, MAX_CHUNK_LENGTH } from './chunks';
import { createPauser } from './slice';
import { normalizeText } from './text';

const HASH_RANGE = 2 ** 40;
const PARTS = 256;

/** 40 bits, so that a hash and a position in a chunk fit exactly into one number. */
export function hashKey(key: string): number {
  let a = 2166136261;
  let b = 5381;
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = Math.imul(b, 33) ^ c;
  }
  a = Math.imul(a ^ (a >>> 15), 0x85ebca6b);
  a ^= a >>> 13;
  return (a >>> 0) * 256 + ((b ^ (b >>> 13)) & 255);
}

type Table = Float64Array;

function lowerBound(table: Table, value: number): number {
  let low = 0;
  let high = table.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (table[mid] < value) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** One table per chunk, built when first needed and dropped together with its chunk. */
function perChunk<T, R>(build: (chunk: readonly T[]) => R) {
  const cache = new WeakMap<readonly T[], R>();
  const of = (chunk: readonly T[]): R => {
    let built = cache.get(chunk);
    if (built === undefined) cache.set(chunk, (built = build(chunk)));
    return built;
  };
  const prepare = async (chunks: Chunks<T>, signal?: AbortSignal) => {
    const pause = createPauser(signal);
    for (const chunk of chunks) {
      if (!cache.has(chunk)) of(chunk);
      await pause();
    }
  };
  return { of, prepare };
}

const tableOf = <T>(keysOf: (item: T) => Iterable<string>) =>
  perChunk<T, Table>((chunk) => {
    const cells: number[] = [];
    chunk.forEach((item, i) => {
      for (const key of keysOf(item)) cells.push(hashKey(key) * MAX_CHUNK_LENGTH + i);
    });
    return Float64Array.from(cells).sort();
  });

function* hits<T>(chunks: Chunks<T>, tables: { of: (chunk: readonly T[]) => Table }, key: string): Generator<T> {
  const first = hashKey(key) * MAX_CHUNK_LENGTH;
  for (const chunk of chunks) {
    const table = tables.of(chunk);
    for (let i = lowerBound(table, first); table[i] < first + MAX_CHUNK_LENGTH; i++) yield chunk[table[i] - first];
  }
}

const ids = tableOf<Entity>((e) => [e.core.id]);
const ends = tableOf<RelationEdge>((r) => new Set([r.sourceId, r.targetId]));
const values = tableOf<Entity>((e) => new Set(extractEntityFieldEntries(e).map((entry) => entry.normalizedValue)));

const FIELD_END = '\n';
const PERSON_END = '\u0001';

/** Every searchable value of a person. */
export function searchableValues(e: Entity): string[] {
  const out = [e.core.name, e.core.nameEn, e.core.roleLabel, e.notes];
  const add = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(add);
    else if (v !== null && v !== undefined && v !== '') out.push(String(v));
  };
  Object.values(e.identifiers).forEach(add);
  Object.values(e.modeFields).forEach(add);
  e.dynamicRecords.forEach((r) => Object.values(r.fields).forEach(add));
  return out.filter((v): v is string => Boolean(v));
}

// As bytes, outside the browser's limited JavaScript heap: this is about as large as the data.
const texts = perChunk<Entity, Uint8Array>((chunk) =>
  new TextEncoder().encode(normalizeText(chunk.map((e) => searchableValues(e).join(FIELD_END)).join(PERSON_END)))
);

const containsAll = (text: string, words: string[]) => words.every((word) => text.includes(word));

export class PeopleIndex {
  constructor(
    readonly entities: readonly Entity[],
    readonly relations: readonly RelationEdge[],
    private people: Chunks<Entity>,
    private links: Chunks<RelationEdge>
  ) {}

  get(id: string): Entity | undefined {
    for (const e of hits(this.people, ids, id)) if (e.core.id === id) return e;
    return undefined;
  }

  relationsOf(id: string): RelationEdge[] {
    return [...hits(this.links, ends, id)].filter((r) => r.sourceId === id || r.targetId === id);
  }

  /** May include a person who does not hold the value: check the record. */
  maybeHolding(normalizedValue: string): Entity[] {
    return [...hits(this.people, values, normalizedValue)];
  }

  /** What get and relationsOf need. Without it, the first call builds everything at once. */
  async prepare(signal?: AbortSignal): Promise<void> {
    await ids.prepare(this.people, signal);
    await ends.prepare(this.links, signal);
  }

  prepareValues(signal?: AbortSignal): Promise<void> {
    return values.prepare(this.people, signal);
  }

  prepareSearch(signal?: AbortSignal): Promise<void> {
    return texts.prepare(this.people, signal);
  }

  /** People who may share a value: groups of equal hashes with at most `max` people. */
  async *sharedValues(max: number, signal?: AbortSignal): AsyncGenerator<{ hash: number; people: Entity[] }> {
    await this.prepareValues(signal);
    const pause = createPauser(signal);
    const partSize = HASH_RANGE / PARTS;
    // One part of the hash range at a time: sorting everything at once would freeze the page.
    for (let part = 0; part < PARTS; part++) {
      const found: Array<{ hash: number; entity: Entity }> = [];
      for (const chunk of this.people) {
        const table = values.of(chunk);
        const stop = (part + 1) * partSize * MAX_CHUNK_LENGTH;
        for (let i = lowerBound(table, part * partSize * MAX_CHUNK_LENGTH); table[i] < stop; i++) {
          const position = table[i] % MAX_CHUNK_LENGTH;
          found.push({ hash: (table[i] - position) / MAX_CHUNK_LENGTH, entity: chunk[position] });
        }
      }
      found.sort((a, b) => a.hash - b.hash);
      for (let start = 0; start < found.length; ) {
        let end = start + 1;
        while (end < found.length && found[end].hash === found[start].hash) end++;
        if (end - start > 1 && end - start <= max) {
          yield { hash: found[start].hash, people: found.slice(start, end).map((f) => f.entity) };
          await pause();
        }
        start = end;
      }
      await pause();
    }
  }

  /** Everyone whose fields contain all the words, anywhere and in any order. In the order of the list. */
  async search(
    query: string,
    { type, max = Infinity, signal }: { type?: EntityType; max?: number; signal?: AbortSignal } = {}
  ): Promise<Entity[]> {
    // The longest word is the rarest, as a rule: the others are looked for only near it.
    const [needle = '', ...others] = normalizeText(query)
      .split(/\s+/)
      .sort((a, b) => b.length - a.length);
    const found: Entity[] = [];
    const pause = createPauser(signal);
    const decoder = new TextDecoder();
    for (const chunk of this.people) {
      const text = decoder.decode(texts.of(chunk));
      let at = text.indexOf(needle);
      let person = 0;
      let personEnd = text.indexOf(PERSON_END);
      while (at !== -1) {
        while (personEnd !== -1 && personEnd < at) {
          person++;
          personEnd = text.indexOf(PERSON_END, personEnd + 1);
        }
        const all = others.length === 0 || containsAll(text.slice(text.lastIndexOf(PERSON_END, at) + 1, personEnd < 0 ? undefined : personEnd), others);
        if (all && (!type || chunk[person].core.type === type)) {
          found.push(chunk[person]);
          if (found.length >= max) return found;
        }
        if (personEnd === -1) break;
        at = text.indexOf(needle, personEnd);
      }
      await pause();
    }
    return found;
  }
}

export type Indexer = (entities: readonly Entity[], relations: readonly RelationEdge[]) => PeopleIndex;

/** Keeps the tables of unchanged chunks from one version of the lists to the next. */
export function createIndexer(): Indexer {
  const people = createChunker<Entity>((e) => e.core.id);
  const links = createChunker<RelationEdge>((r) => r.id);
  return (entities, relations) => new PeopleIndex(entities, relations, people(entities), links(relations));
}
