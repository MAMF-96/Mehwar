import { BigSearchQueryMode } from '../types/schema';
import { compactValue, normalizeText } from './text';

export function prepareTerms(query: string, mode: BigSearchQueryMode): string[] {
  const trimmed = query.trim();
  if (mode === 'exact') return [normalizeText(trimmed)].filter(Boolean);
  if (mode === 'compact') return [compactValue(trimmed)].filter(Boolean);
  return trimmed
    .split(/\s+(?:OR|or|أو)\s+|\s+/)
    .map(normalizeText)
    .filter(Boolean);
}

export function matchesTerms(text: string, terms: string[], mode: BigSearchQueryMode): boolean {
  if (terms.length === 0) return false;
  if (mode === 'compact') return compactValue(text).includes(terms[0]);
  const hay = normalizeText(text);
  return mode === 'all' ? terms.every((t) => hay.includes(t)) : terms.some((t) => hay.includes(t));
}

export function findMatchedColumn(
  fields: Record<string, string>,
  terms: string[],
  mode: BigSearchQueryMode
): string {
  // In "all" mode the words may sit in different columns, so any one of them marks the column.
  const perColumn = mode === 'all' ? 'any' : mode;
  const hit = Object.entries(fields).find(([, v]) => matchesTerms(v, terms, perColumn));
  return hit?.[0] ?? Object.keys(fields)[0] ?? 'القيمة';
}
