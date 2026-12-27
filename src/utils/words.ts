/** The words of a large database: how rows and questions are cut into words, and which words are close. */
import { compactValue, normalizeText } from './text';

const DATE = /^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}/;
/** Nearly every word: only letters */
const PLAIN = /^[\u0621-\u064Aa-z]+$/;
const NUMBER = /^[a-z]{0,4}\d{2,}$/;

/** Card, phone and account numbers count as one word, however they are written. */
export const wholeNumber = (text: string): string | null => {
  if (text.length > 40 || !/[\d٠-٩۰-۹]/.test(text)) return null;
  const value = compactValue(text);
  return NUMBER.test(value) && value.length >= 5 ? value : null;
};

/** `short` keeps single letters: the last word of a question may have just begun. */
export function wordsOf(text: string, short = false): string[] {
  const words: string[] = [];
  // "عبد الرحمن" and "عبدالرحمن" are one name.
  for (const piece of normalizeText(text).replace(/(^|\s)عبد\s+(?=ال)/g, '$1عبد').split(/\s+/)) {
    if (PLAIN.test(piece)) {
      if (piece.length > (short ? 0 : 1)) words.push(piece);
      continue;
    }
    const date = DATE.test(piece);
    const value = /\d/.test(piece) ? compactValue(piece) : '';
    if (date || NUMBER.test(value)) {
      words.push(value);
      if (date) words.push(...piece.split(/[-/.]/).filter((p) => p.length === 4));
    } else words.push(...piece.split(/[^\p{L}\p{N}\p{M}]+/u).filter((w) => w.length > (short ? 0 : 1)));
  }
  return words;
}

/** Insertions, deletions, changes and swaps of neighbours; more than `max` counts as max + 1. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let older: number[] = [];
  let before = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      let cost = Math.min(before[j] + 1, row[j - 1] + 1, before[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cost = Math.min(cost, older[j - 2] + 1);
      row.push(cost);
      if (cost < best) best = cost;
    }
    if (best > max) return max + 1;
    older = before;
    before = row;
  }
  return Math.min(before[b.length], max + 1);
}

/** Words that take no memory worth naming, but complete and correct nearly every question. */
const MAX_WORDS = 300_000;

/** Counts words while a database is made. Numbers are left out: they are too many, and never misspelt words. */
export class WordCounter {
  private counts = new Map<string, number>();

  add(word: string): void {
    this.counts.set(word, (this.counts.get(word) ?? 0) + 1);
    // The rarest go first. They are still found when written in full.
    for (let least = 2; this.counts.size > MAX_WORDS * 2; least *= 2) this.forgetBelow(least);
  }

  private forgetBelow(least: number): void {
    for (const [word, count] of this.counts) if (count < least) this.counts.delete(word);
  }

  result(): Array<[string, number]> {
    return [...this.counts];
  }
}

export function mergeWords(lists: Array<Array<[string, number]>>): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const [word, count] of lists.flat()) counts.set(word, (counts.get(word) ?? 0) + count);
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_WORDS)
    .sort(([a], [b]) => (a < b ? -1 : 1));
}

export class Vocabulary {
  /** Sorted by word */
  constructor(private words: Array<[string, number]>) {}

  /** The most frequent longer words that begin so. */
  completions(start: string, max: number): string[] {
    let low = 0;
    let high = this.words.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (this.words[mid][0] <= start) low = mid + 1;
      else high = mid;
    }
    const found: Array<[string, number]> = [];
    for (let i = low; i < this.words.length && this.words[i][0].startsWith(start); i++) found.push(this.words[i]);
    return found
      .sort((a, b) => b[1] - a[1])
      .slice(0, max)
      .map(([word]) => word);
  }

  /** What was probably meant by a word that nobody has. */
  corrections(word: string, max: number): string[] {
    if (word.length < 3 || /\d/.test(word)) return [];
    const allowed = word.length < 7 ? 1 : 2;
    return this.words
      .map(([w, count]) => ({ w, count, distance: editDistance(word, w, allowed) }))
      .filter((c) => c.distance <= allowed)
      .sort((a, b) => a.distance - b.distance || b.count - a.count)
      .slice(0, max)
      .map((c) => c.w);
  }
}
