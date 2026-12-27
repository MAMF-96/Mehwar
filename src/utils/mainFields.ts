/**
 * Decides from the data itself which fields are the main ones: those that most people have and that
 * tell people apart. The others are secondary. Nobody has to choose.
 */
import { Entity, WorkspacePreset } from '../types/schema';
import { FieldKind, fieldKind } from './fields';
import { normalizeText } from './text';

/** People who are read, spread over the whole list. Enough to see how full a field is. */
const SAMPLE = 2_000;
const MAX_MAIN = 8;
const MIN_FILLED = 0.3;
/** Below this, as with a gender or a city, too many people share each value. */
const MIN_DISTINCT = 0.2;
const MAX_LENGTH = 60;

/** Imported columns that are shown as an identifier already, or as the name on top */
const SHOWN: ReadonlySet<FieldKind | undefined> = new Set<FieldKind>([
  'name',
  'phone',
  'nationalId',
  'passport',
  'email',
  'address',
  'motherName',
  'birthDate',
  'code',
]);
/** These find one person, so they come first. */
const IDENTIFYING = new Set(['id:phones', 'id:nationalId']);

export interface MainFields {
  preset: WorkspacePreset;
  /** Imported columns, best first */
  columns: string[];
}

export function mainFields(entities: readonly Entity[], preset: WorkspacePreset): MainFields {
  const fields = new Map<string, { filled: number; length: number; values: Set<string> }>();
  const step = Math.max(1, entities.length / SAMPLE);
  let people = 0;
  for (let i = 0; i < entities.length; i += step) {
    const e = entities[Math.floor(i)];
    people++;
    const own = new Map<string, string>();
    const add = (key: string, value: unknown) => {
      const text = normalizeText(Array.isArray(value) ? value.join(' ') : String(value ?? ''));
      if (text && !own.has(key)) own.set(key, text);
    };
    for (const [key, value] of Object.entries(e.identifiers)) add(`id:${key}`, value);
    for (const [key, value] of Object.entries(e.modeFields)) add(`mode:${key}`, value);
    for (const record of e.dynamicRecords) {
      for (const [header, value] of Object.entries(record.fields)) if (!SHOWN.has(fieldKind(header))) add(`col:${header}`, value);
    }
    for (const [key, text] of own) {
      let field = fields.get(key);
      if (!field) fields.set(key, (field = { filled: 0, length: 0, values: new Set() }));
      field.filled++;
      field.length += text.length;
      field.values.add(text);
    }
  }
  const main = [...fields]
    .map(([key, { filled, length, values }]) => {
      const distinct = values.size / filled;
      const fits = filled / people >= MIN_FILLED && distinct >= MIN_DISTINCT && length / filled <= MAX_LENGTH;
      return { key, score: fits ? (filled / people) * distinct + (IDENTIFYING.has(key) ? 1 : 0) : 0 };
    })
    .filter((f) => f.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_MAIN)
    .map((f) => f.key);
  if (main.length === 0) return { preset, columns: [] };
  const named = (prefix: string) => main.filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length));
  return {
    preset: {
      ...preset,
      primaryIdentifiers: named('id:'),
      customFields: preset.customFields.map((f) => ({ ...f, isPrimary: main.includes(`mode:${f.key}`) })),
    },
    columns: named('col:'),
  };
}
