/**
 * Works out a family from the names in imported columns.
 *
 * The rule: a person names a father and a mother. If those two are recorded as married to each
 * other, the person is their son or daughter. Names are not unique, so a parent is linked only
 * when exactly one person fits, and never by guessing between two.
 */
import { Entity, RelationEdge } from '../types/schema';
import { FieldKind, fieldKind } from './fields';
import { FAMILY_LINK } from './kinship';
import { hashKey, PeopleIndex } from './peopleIndex';
import { createPauser } from './slice';
import { compactValue, normalizeText, parseEgyptianNationalId } from './text';

type Name = string[];

export interface Relative {
  id: string;
  name: Name;
  /** As written, or longer when the person's own name continues with it */
  father: Name;
  fatherIsWritten: boolean;
  mother: Name;
  partners: Name[];
  /** A row of a marriage register: it names two people and is neither of them */
  marriage?: [Name, Name];
  gender?: 'm' | 'f';
  birthYear?: number;
  nationalId: string;
}

/** Most names that people type have three or four words, and the fourth is often left out. */
const KEY_WORDS = 3;
/** A name that more people have says nothing about who is who, and reading them all takes long. */
export const MAX_NAMESAKES = 200;
/** So many people with the same two parents are namesakes, not one family. */
const MAX_SIBLINGS = 30;
const MIN_PARENT_AGE = 12;

/** "عبد الرحمن" and "عبدالرحمن" are one name. */
export const nameWords = (text: string): Name =>
  normalizeText(text)
    .replace(/(^|\s)عبد\s+(?=ال)/g, '$1عبد')
    .split(/[\s.،,]+/)
    .filter(Boolean);

/** Equal, or one goes on after three equal words. */
export function sameName(a: Name, b: Name): boolean {
  const shared = Math.min(a.length, b.length);
  if (shared === 0 || (shared < KEY_WORDS && a.length !== b.length)) return false;
  for (let i = 0; i < shared; i++) if (a[i] !== b[i]) return false;
  return true;
}

const head = (name: Name) => name.slice(0, KEY_WORDS).join(' ');

/**
 * Three words are shared by thousands of people, so a fourth word gets a key of its own. A name of
 * four words then has to look only at names with the same four, and at names that stop after three.
 */
type NameRole = 'N' | 'F' | 'S';
const keysOf = (role: NameRole, name: Name): string[] => [
  `${role}|${head(name)}`,
  name.length > KEY_WORDS ? `${role}4|${name.slice(0, KEY_WORDS + 1).join(' ')}` : `${role}=|${head(name)}`,
];
const lookup = (role: NameRole, name: Name): string[] =>
  name.length > KEY_WORDS
    ? [`${role}4|${name.slice(0, KEY_WORDS + 1).join(' ')}`, `${role}=|${head(name)}`]
    : [`${role}|${head(name)}`];
export const nameKeys = (name: Name) => lookup('N', name);
const parentsKey = (father: Name, mother: Name) => [`P|${head(father)}|${head(mother)}`];
const coupleKey = (a: Name, b: Name) => [`C|${[head(a), head(b)].sort().join('|')}`];

function readGender(text: string): 'm' | 'f' | undefined {
  const value = normalizeText(text);
  if (/^(ذكر|رجل|male|m)$/.test(value)) return 'm';
  return /^(انثي|امراه|female|f)$/.test(value) ? 'f' : undefined;
}

function readYear(text: string): number | undefined {
  const year = /(?:^|\D)((?:18|19|20)\d\d)(?:\D|$)/.exec(normalizeText(text))?.[1];
  return year ? Number(year) : undefined;
}

const PARTNER_KINDS: ReadonlyArray<FieldKind | undefined> = ['husbandName', 'wifeName', 'spouseName'];

/** `cells` are the values of a person with the kind of their column. Reads only what the rules need. */
export function readRelative(id: string, ownName: string, cells: Iterable<[FieldKind | undefined, string]>): Relative {
  const first: Partial<Record<FieldKind, string>> = {};
  const partners: Name[] = [];
  for (const [kind, value] of cells) {
    if (!kind || !value) continue;
    first[kind] ??= value;
    if (PARTNER_KINDS.includes(kind)) {
      for (const one of value.split(/[،,;/|]/)) {
        const partner = nameWords(one);
        if (partner.length > 0) partners.push(partner);
      }
    }
  }
  const name = nameWords(ownName || first.name || '');
  const written = nameWords(first.fatherName ?? '');
  // An Arabic full name goes on with the father's name: it completes "محمد" to "محمد علي حسن".
  const rest = name.slice(1);
  const completes = rest.length > Math.max(written.length, 1) && written.every((word, i) => word === rest[i]);
  const nationalId = compactValue(first.nationalId ?? '');
  const fromId = nationalId.length === 14 ? parseEgyptianNationalId(nationalId) : null;
  const relative: Relative = {
    id,
    name,
    father: completes ? rest : written,
    fatherIsWritten: written.length > 0,
    mother: nameWords(first.motherName ?? ''),
    partners: partners.filter((p) => !sameName(p, name)),
    gender:
      readGender(first.gender ?? '') ??
      (fromId ? (fromId.gender === 'ذكر' ? 'm' : 'f') : undefined) ??
      (first.wifeName && !first.husbandName ? 'm' : first.husbandName && !first.wifeName ? 'f' : undefined),
    birthYear: readYear(first.birthDate ?? '') ?? readYear(fromId?.birthDate ?? ''),
    nationalId,
  };
  if (name.length === 0 && first.husbandName && first.wifeName) {
    relative.marriage = [nameWords(first.husbandName), nameWords(first.wifeName)];
    relative.partners = [];
  }
  return relative;
}

function* cellsOf(e: Entity): Generator<[FieldKind | undefined, string]> {
  yield ['nationalId', e.identifiers.nationalId ?? ''];
  yield ['motherName', e.identifiers.motherName ?? ''];
  yield ['birthDate', e.identifiers.birthDate ?? ''];
  for (const record of e.dynamicRecords) {
    for (const [header, value] of Object.entries(record.fields)) yield [fieldKind(header), String(value ?? '')];
  }
}

const relativeOfEntity = (e: Entity): Relative => readRelative(e.core.id, e.core.name, cellsOf(e));

/** Everything that this person can be found by. */
export function familyKeys(p: Relative): string[] {
  if (p.marriage) return [...coupleKey(...p.marriage), ...p.marriage.flatMap((name) => keysOf('S', name))];
  const keys: string[] = [];
  if (p.name.length > 0) keys.push(...keysOf('N', p.name));
  if (p.fatherIsWritten) keys.push(...keysOf('F', p.father));
  if (p.father.length > 0 && p.mother.length > 0) keys.push(...parentsKey(p.father, p.mother));
  for (const partner of p.partners) keys.push(...keysOf('S', partner), ...coupleKey(p.name, partner));
  return keys;
}

export interface FamilySource {
  /**
   * People with any of the keys who pass `keep`, at most `max`. Nobody when more than
   * MAX_NAMESAKES have the key: a part of them must never look like the only one.
   */
  find(keys: string[], keep: (p: Relative) => boolean, max: number): Relative[] | Promise<Relative[]>;
}

/** Two rows about the same person count as one. */
function distinct(people: Relative[]): Relative[] {
  const seen = new Map<string, Relative>();
  for (const p of people) {
    const key = p.nationalId || [p.name, p.father, p.mother].map((n) => n.join(' ')).join('|') + `|${p.birthYear}`;
    if (!seen.has(key)) seen.set(key, p);
  }
  return [...seen.values()];
}

const onlyOne = (people: Relative[]): Relative | undefined => {
  const different = distinct(people);
  return different.length === 1 ? different[0] : undefined;
};

/** Enough to see that a name is not unique, with room for repeated rows of one person. */
const SAMPLE = 12;

interface Couple {
  married: boolean;
  /** Rows that say themselves that they are married to the other name */
  fathers: Relative[];
  mothers: Relative[];
}

async function readCouple(source: FamilySource, father: Name, mother: Name): Promise<Couple> {
  const isFather = (p: Relative) => sameName(p.name, father) && p.partners.some((n) => sameName(n, mother));
  const isMother = (p: Relative) => sameName(p.name, mother) && p.partners.some((n) => sameName(n, father));
  const isRegister = (p: Relative) =>
    p.marriage !== undefined && sameName(p.marriage[0], father) && sameName(p.marriage[1], mother);
  const rows = await source.find(coupleKey(father, mother), (p) => isFather(p) || isMother(p) || isRegister(p), 60);
  return { married: rows.length > 0, fathers: rows.filter(isFather), mothers: rows.filter(isMother) };
}

export interface Parents {
  father?: Relative;
  mother?: Relative;
  married: boolean;
}

/** The couple is looked up once for all its children. */
export function createFamilyReader(source: FamilySource) {
  const couples = new Map<string, Couple | Promise<Couple>>();
  const coupleOf = (father: Name, mother: Name) => {
    const key = `${father.join(' ')}|${mother.join(' ')}`;
    let couple = couples.get(key);
    if (!couple) {
      if (couples.size >= 5_000) couples.clear();
      couples.set(key, (couple = readCouple(source, father, mother)));
    }
    return couple;
  };

  const parentsOf = async (child: Relative): Promise<Parents> => {
    if (child.father.length === 0 || child.mother.length === 0) return { married: false };
    const couple = await coupleOf(child.father, child.mother);
    // Without a recorded marriage the names must at least be written, not taken from the full name.
    if (!couple.married && !child.fatherIsWritten) return { married: false };

    const possible = (p: Relative) =>
      p.id !== child.id && !(p.birthYear && child.birthYear && child.birthYear - p.birthYear < MIN_PARENT_AGE);
    const pick = async (recorded: Relative[], name: Name, gender: 'm' | 'f') => {
      const own = recorded.filter(possible);
      if (own.length > 0) return onlyOne(own);
      const partner = gender === 'm' ? child.mother : child.father;
      const fits = (p: Relative) =>
        sameName(p.name, name) &&
        possible(p) &&
        p.gender !== (gender === 'm' ? 'f' : 'm') &&
        // Someone who names other partners only is a namesake.
        (p.partners.length === 0 || p.partners.some((n) => sameName(n, partner)));
      return onlyOne(await source.find(nameKeys(name), fits, SAMPLE));
    };
    const father = await pick(couple.fathers, child.father, 'm');
    const mother = await pick(couple.mothers, child.mother, 'f');
    // Nothing says that these two are a couple: one name alone would be a guess.
    if (!couple.married && !(father && mother)) return { married: false };
    return { father, mother, married: couple.married };
  };

  /** The people that this person names as partners. */
  const namedPartners = async (p: Relative): Promise<Relative[]> => {
    const found: Relative[] = [];
    for (const name of p.partners) {
      const fits = (o: Relative) =>
        o.id !== p.id && sameName(o.name, name) && (!p.gender || !o.gender || p.gender !== o.gender);
      // Someone who names this person back is surer than a namesake who names nobody.
      const mutual = await source.find(
        coupleKey(p.name, name),
        (o) => fits(o) && o.partners.some((n) => sameName(n, p.name)),
        SAMPLE
      );
      const partner = onlyOne(
        mutual.length > 0
          ? mutual
          : await source.find(nameKeys(name), (o) => fits(o) && o.partners.length === 0, SAMPLE)
      );
      if (partner) found.push(partner);
    }
    return found;
  };

  /** People with the same father and mother. Empty when there are too many to be one family. */
  const sameParents = async (p: Relative): Promise<Relative[]> => {
    if (!p.fatherIsWritten || p.mother.length === 0) return [];
    const people = await source.find(
      parentsKey(p.father, p.mother),
      (o) => o.fatherIsWritten && sameName(o.father, p.father) && sameName(o.mother, p.mother),
      MAX_SIBLINGS + 1
    );
    return people.length > MAX_SIBLINGS ? [] : people;
  };

  return { parentsOf, namedPartners, sameParents: sameParents };
}

export type FamilyReader = ReturnType<typeof createFamilyReader>;

const familyEdge = (
  type: string,
  sourceId: string,
  targetId: string,
  label: string,
  strength: RelationEdge['strength'],
  notes: string
): RelationEdge => ({
  domain: 'default',
  id: `${FAMILY_LINK}${type}-${sourceId}-${targetId}`,
  sourceId,
  targetId,
  label,
  strength,
  notes,
});

export function marriageEdge(a: Relative, b: Relative): RelationEdge {
  const [first, second] = a.id < b.id ? [a, b] : [b, a];
  return familyEdge('m', first.id, second.id, 'زوج / زوجة', 'confirmed', 'من عمود الزوج أو الزوجة في البيانات المستوردة.');
}

export function parentEdges(child: Relative, { father, mother, married }: Parents): RelationEdge[] {
  const label = child.gender === 'm' ? 'ابن' : child.gender === 'f' ? 'ابنة' : 'ابن / ابنة';
  const why = married
    ? 'اسم الأب واسم الأم في السجل مسجلان زوجين.'
    : 'اسم الأب واسم الأم مطابقان لشخصين، ولا يوجد زواج مسجل بينهما.';
  return [father, mother]
    .filter((p) => p !== undefined)
    .map((p) => familyEdge('c', p.id, child.id, label, married ? 'confirmed' : 'suspected', why));
}

export const siblingEdge = (first: Relative, other: Relative): RelationEdge =>
  familyEdge('s', first.id, other.id, 'أخ / أخت', 'suspected', 'لهما اسم الأب واسم الأم نفساهما، والوالدان غير موجودين في البيانات.');

/** Hash and position share one number, so 1 million people need 40 MB instead of a map of strings. */
const POSITIONS = 2 ** 23;
const HASHES = 2 ** 30;

/** Finds relatives among people in memory. */
async function sourceOf(entities: readonly Entity[], signal?: AbortSignal): Promise<FamilySource> {
  if (entities.length > POSITIONS) throw new Error('عدد الأشخاص أكبر من حد بناء شجرة العائلة');
  const pause = createPauser(signal);
  let cells = new Float64Array(1024);
  let length = 0;
  const cellOf = (key: string) => (hashKey(key) % HASHES) * POSITIONS;
  for (const [i, e] of entities.entries()) {
    if (e.core.type === 'person') {
      for (const key of familyKeys(relativeOfEntity(e))) {
        if (length === cells.length) {
          const larger = new Float64Array(length * 2);
          larger.set(cells);
          cells = larger;
        }
        cells[length++] = cellOf(key) + i;
      }
    }
    await pause();
  }
  const table = cells.subarray(0, length).sort();
  return {
    find(keys, keep, max) {
      const positions = new Set<number>();
      for (const key of keys) {
        const start = cellOf(key);
        let low = 0;
        let high = table.length;
        while (low < high) {
          const mid = (low + high) >>> 1;
          if (table[mid] < start) low = mid + 1;
          else high = mid;
        }
        for (let i = low; table[i] < start + POSITIONS; i++) {
          positions.add(table[i] - start);
          if (positions.size > MAX_NAMESAKES) return [];
        }
      }
      const found: Relative[] = [];
      for (const position of positions) {
        const person = relativeOfEntity(entities[position]);
        if (keep(person) && found.push(person) >= max) break;
      }
      return found;
    },
  };
}

export interface FamilyLinks {
  edges: RelationEdge[];
  children: number;
  marriages: number;
  /** People who name both parents and still have no link: unknown names, or several people with the same name */
  unresolved: number;
}

/** New family links between everyone in the list. */
export async function buildFamilyLinks(index: PeopleIndex, signal?: AbortSignal): Promise<FamilyLinks> {
  const pause = createPauser(signal);
  const reader = createFamilyReader(await sourceOf(index.entities, signal));
  const result: FamilyLinks = { edges: [], children: 0, marriages: 0, unresolved: 0 };
  const added = new Set<string>();
  const add = (edge: RelationEdge): boolean => {
    const { sourceId, targetId } = edge;
    if (added.has(edge.id)) return false;
    const linked = index
      .relationsOf(sourceId)
      .some((r) => r.sourceId === targetId || r.targetId === targetId);
    if (linked) return false;
    added.add(edge.id);
    result.edges.push(edge);
    return true;
  };

  for (const e of index.entities) {
    if (e.core.type !== 'person') continue;
    await pause();
    const person = relativeOfEntity(e);
    for (const partner of person.partners.length > 0 ? await reader.namedPartners(person) : []) {
      if (add(marriageEdge(person, partner))) result.marriages++;
    }
    if (person.mother.length === 0 || person.father.length === 0) continue;
    const parents = await reader.parentsOf(person);
    const edges = parentEdges(person, parents);
    if (edges.length > 0) {
      if (edges.filter(add).length > 0) result.children++;
      continue;
    }
    if (person.fatherIsWritten) result.unresolved++;
    const [first] = await reader.sameParents(person);
    if (first && first.id !== person.id) add(siblingEdge(first, person));
  }
  return result;
}

export interface Family {
  people: Relative[];
  edges: RelationEdge[];
}

/** The relatives of one person up to grandparents, cousins and grandchildren, read step by step. */
export async function familyAround(source: FamilySource, person: Relative, max: number): Promise<Family> {
  const reader = createFamilyReader(source);
  const people = new Map([[person.id, person]]);
  const edges = new Map<string, RelationEdge>();
  // Another row about someone who is already here must not become a second card.
  const add = (p: Relative): Relative | null => {
    const known = people.get(p.id) ?? [...people.values()].find((o) => distinct([o, p]).length === 1);
    if (known) return known;
    if (people.size >= max) return null;
    people.set(p.id, p);
    return p;
  };
  const link = (edge: RelationEdge) => void (edge.sourceId !== edge.targetId && edges.set(edge.id, edge));

  const marry = (a: Relative, b: Relative) => {
    const [first, second] = [add(a), add(b)];
    if (first && second) link(marriageEdge(first, second));
  };
  const childWith = (child: Relative, parents: Parents): Relative | null => {
    const own = add(child);
    if (!own) return null;
    const father = parents.father && add(parents.father);
    const mother = parents.mother && add(parents.mother);
    for (const edge of parentEdges(own, { married: parents.married, father: father ?? undefined, mother: mother ?? undefined })) link(edge);
    if (father && mother && parents.married) link(marriageEdge(father, mother));
    return own;
  };
  const up = async (p: Relative): Promise<Relative[]> => {
    const parents = await reader.parentsOf(p);
    childWith(p, parents);
    return [parents.father, parents.mother].flatMap((x) => (x ? add(x) ?? [] : []));
  };
  const once = new Map<string, Promise<Relative[]>>();
  const down = (p: Relative): Promise<Relative[]> => {
    let children = once.get(p.id);
    if (!children) once.set(p.id, (children = readDown(p)));
    return children;
  };
  const readDown = async (p: Relative): Promise<Relative[]> => {
    for (const partner of await reader.namedPartners(p)) marry(p, partner);
    // Partners who name this person, and marriage registers.
    const names = [...p.partners];
    const rows = await source.find(
      lookup('S', p.name),
      (o) => (o.marriage ? o.marriage.some((n) => sameName(n, p.name)) : o.partners.some((n) => sameName(n, p.name))),
      SAMPLE
    );
    for (const row of rows) names.push(...(row.marriage ? row.marriage.filter((n) => !sameName(n, p.name)) : [row.name]));
    for (const row of distinct(rows.filter((r) => !r.marriage))) {
      if ((await reader.namedPartners(row)).some((x) => x.id === p.id)) marry(p, row);
    }
    const candidates = new Map<string, Relative>();
    const collect = async (keys: string[], keep: (o: Relative) => boolean) => {
      for (const o of await source.find(keys, keep, 100)) candidates.set(o.id, o);
    };
    for (const name of names) {
      if (p.gender !== 'f') {
        await collect(parentsKey(p.name, name), (o) => sameName(o.father, p.name) && sameName(o.mother, name));
      }
      if (p.gender !== 'm') {
        await collect(parentsKey(name, p.name), (o) => sameName(o.father, name) && sameName(o.mother, p.name));
      }
    }
    if (p.gender !== 'f' && candidates.size === 0) {
      await collect(lookup('F', p.name), (o) => o.fatherIsWritten && sameName(o.father, p.name));
    }
    const children: Relative[] = [];
    await Promise.all(
      [...candidates.values()].map(async (o) => {
        const parents = await reader.parentsOf(o);
        const isMine = [parents.father, parents.mother].some((x) => x && distinct([x, p]).length === 1);
        const child = isMine ? childWith(o, parents) : null;
        if (child) children.push(child);
      })
    );
    return children;
  };
  const each = async (of: Relative[], step: (p: Relative) => Promise<Relative[]>) =>
    (await Promise.all(of.map(step))).flat();

  const parents = await up(person);
  if (parents.length === 0) {
    const [first, ...others] = await reader.sameParents(person);
    for (const other of others) {
      const [a, b] = [add(first), add(other)];
      if (a && b) link(siblingEdge(a, b));
    }
  }
  const children = await down(person);
  const siblings = await each(parents, down);
  const grandparents = await each(parents, up);
  await each(children, down);
  await each(siblings.filter((s) => s.id !== person.id), down);
  const uncles = await each(grandparents, down);
  await each(uncles.filter((u) => !parents.includes(u)), down);
  return { people: [...people.values()], edges: [...edges.values()] };
}

const HUSBAND_ROW = { own: 'husbandName', partner: 'اسم الزوجة', gender: 'ذكر' } as const;
const WIFE_ROW = { own: 'wifeName', partner: 'اسم الزوج', gender: 'أنثى' } as const;

/** A marriage register has no person column, only a husband and a wife: each row becomes both people. */
export function splitMarriages<T extends { headers: string[]; rows: Array<Record<string, string>> }>(table: T): T | null {
  const column = (kind: FieldKind) => table.headers.find((h) => fieldKind(h) === kind);
  const husband = column('husbandName');
  const wife = column('wifeName');
  if (!husband || !wife || column('name')) return null;
  const others = table.headers.filter((h) => h !== husband && h !== wife);
  const rows = table.rows.flatMap((row) => {
    const names = { husbandName: row[husband], wifeName: row[wife] };
    return [HUSBAND_ROW, WIFE_ROW].flatMap(({ own, partner, gender }) =>
      names[own]
        ? [
            {
              الاسم: names[own],
              [partner]: names[own === 'husbandName' ? 'wifeName' : 'husbandName'] ?? '',
              النوع: gender,
              ...Object.fromEntries(others.map((h) => [h, row[h] ?? ''])),
            },
          ]
        : []
    );
  });
  return { ...table, headers: ['الاسم', HUSBAND_ROW.partner, WIFE_ROW.partner, 'النوع', ...others], rows };
}
