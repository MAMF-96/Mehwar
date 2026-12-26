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

function findMatchedColumn(
  fields: Record<string, string>,
  terms: string[],
  mode: BigSearchQueryMode
): string {
  // In "all" mode the words may sit in different columns, so any one of them marks the column.
  const perColumn = mode === 'all' ? 'any' : mode;
  const hit = Object.entries(fields).find(([, v]) => matchesTerms(v, terms, perColumn));
  return hit?.[0] ?? Object.keys(fields)[0] ?? 'القيمة';
}

/** Column that matches the query, or null when the row does not match. */
export function matchRow(
  fields: Record<string, string>,
  terms: string[],
  mode: BigSearchQueryMode,
  columnFilter: string
): string | null {
  let searched = fields;
  if (columnFilter) {
    searched = Object.fromEntries(
      Object.entries(fields).filter(([col]) => normalizeText(col).includes(columnFilter))
    );
  }
  // " | " keeps two neighbouring numbers from reading as one in compact mode.
  if (!matchesTerms(Object.values(searched).join(' | '), terms, mode)) return null;
  return findMatchedColumn(searched, terms, mode);
}
