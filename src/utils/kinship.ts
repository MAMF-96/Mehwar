/** Which relative someone is, worked out from the links between people. */
import { Entity, RelationEdge } from '../types/schema';
import type { PeopleIndex } from './peopleIndex';
import { normalizeText } from './text';

/** Ids of links that the program read from names of parents and partners start like this. */
export const FAMILY_LINK = 'fam-';

export type Kin =
  | 'parents'
  | 'spouses'
  | 'siblings'
  | 'children'
  | 'grandparents'
  | 'uncles'
  | 'cousins'
  | 'nephews'
  | 'grandchildren'
  | 'inlaws';

/**
 * In the order of the buttons. `needs` are the relatives in between: an uncle is only connected
 * to the person through the parents and grandparents, so they are always shown with him.
 */
export const KIN_GROUPS: Array<{ id: Kin; label: string; one: string; needs: Kin[] }> = [
  { id: 'parents', label: 'الوالدان', one: 'والد / والدة', needs: [] },
  { id: 'spouses', label: 'الزوج / الزوجة', one: 'زوج / زوجة', needs: [] },
  { id: 'siblings', label: 'الإخوة والأخوات', one: 'أخ / أخت', needs: ['parents'] },
  { id: 'children', label: 'الأبناء والبنات', one: 'ابن / ابنة', needs: [] },
  { id: 'grandparents', label: 'الأجداد', one: 'جد / جدة', needs: ['parents'] },
  { id: 'uncles', label: 'الأعمام والأخوال', one: 'عم / عمة / خال / خالة', needs: ['parents', 'grandparents'] },
  { id: 'cousins', label: 'أبناء العمومة والخؤولة', one: 'ابن عم / خال', needs: ['parents', 'grandparents', 'uncles'] },
  { id: 'nephews', label: 'أبناء الإخوة والأخوات', one: 'ابن أخ / أخت', needs: ['parents', 'siblings'] },
  { id: 'grandchildren', label: 'الأحفاد', one: 'حفيد / حفيدة', needs: ['children'] },
  { id: 'inlaws', label: 'أزواج الأقارب', one: 'زوج / زوجة قريب', needs: [] },
];

export function toggleKin(shown: readonly Kin[], kin: Kin): Kin[] {
  if (shown.includes(kin)) {
    return shown.filter((k) => k !== kin && !KIN_GROUPS.find((g) => g.id === k)!.needs.includes(kin));
  }
  return [...new Set([...shown, ...KIN_GROUPS.find((g) => g.id === kin)!.needs, kin])];
}

const WORDS: Record<string, Kin> = {
  زوج: 'spouses',
  زوجه: 'spouses',
  والد: 'parents',
  والده: 'parents',
  ابن: 'children',
  ابنه: 'children',
  بنت: 'children',
  شقيق: 'siblings',
  شقيقه: 'siblings',
  اخت: 'siblings',
  حفيد: 'grandchildren',
  حفيده: 'grandchildren',
};
/** Short words that mean something else inside a sentence, so they only count at its start. */
const FIRST_WORDS: Record<string, Kin> = {
  اب: 'parents',
  ام: 'parents',
  اخ: 'siblings',
  عم: 'uncles',
  عمه: 'uncles',
  خال: 'uncles',
  خاله: 'uncles',
  جد: 'grandparents',
  جده: 'grandparents',
};

const labels = new Map<string, Kin | undefined>();

/** What the target of a link is to its source, as its label says: "ابن" makes the target the son. */
export function kinOfLabel(label: string): Kin | undefined {
  if (!labels.has(label)) labels.set(label, readLabel(label));
  return labels.get(label);
}

function readLabel(label: string): Kin | undefined {
  const words = normalizeText(label)
    .split(/[^\p{L}]+/u)
    .filter(Boolean)
    .map((w) => w.replace(/^ال(?=..)/, ''));
  if (words[0] in FIRST_WORDS) return FIRST_WORDS[words[0]];
  const at = words.findIndex((w) => w in WORDS);
  if (at < 0) return undefined;
  const kin = WORDS[words[at]];
  const of = WORDS[words[at + 1]] ?? FIRST_WORDS[words[at + 1]];
  if (kin === 'children') {
    if (of === 'uncles') return 'cousins';
    if (of === 'siblings') return 'nephews';
    if (of === 'children' && !/[/،,]/.test(label)) return 'grandchildren';
  }
  return kin === 'spouses' && of && of !== 'spouses' ? 'inlaws' : kin;
}

/** Who is the parent in a parent and child link. Null for any other link. */
export function parentAndChild(edge: RelationEdge, source: Entity, target: Entity): { parent: Entity; child: Entity } | null {
  const kin = kinOfLabel(edge.label);
  if (kin !== 'parents' && kin !== 'children') return null;
  // Generations are set by hand. A link that was read from the names of the parents knows better.
  const [a, b] = edge.id.startsWith(FAMILY_LINK) ? [1, 1] : [source.generation ?? 1, target.generation ?? 1];
  // Generations that the user set say it best. Equal ones say nothing, and the label decides.
  const sourceIsParent = a === b ? kin === 'children' : a < b;
  return sourceIsParent ? { parent: source, child: target } : { parent: target, child: source };
}

/** The person's relatives of the chosen kinds, nearest kinds first. */
export function relativesOf(index: PeopleIndex, personId: string, shown: readonly Kin[]): Map<string, Kin> {
  /** The other people of this person's links, with what they are to the person. */
  const known = new Map<string, Array<[string, Kin]>>();
  const linksOf = (id: string) => {
    let links = known.get(id);
    if (links) return links;
    known.set(id, (links = []));
    for (const edge of index.relationsOf(id)) {
      const kin = kinOfLabel(edge.label);
      const source = kin && index.get(edge.sourceId);
      const target = kin && index.get(edge.targetId);
      if (!source || !target || source === target) continue;
      const other = edge.sourceId === id ? edge.targetId : edge.sourceId;
      const family = parentAndChild(edge, source, target);
      if (family) links.push([other, family.parent.core.id === other ? 'parents' : 'children']);
      else if (kin === 'spouses' || kin === 'siblings' || kin === 'cousins') links.push([other, kin]);
      else if (other === edge.targetId) links.push([other, kin]);
      // Read from the other end: whoever has an uncle is that uncle's nephew.
      else if (kin === 'uncles') links.push([other, 'nephews']);
      else if (kin === 'nephews') links.push([other, 'uncles']);
      else if (kin === 'grandparents') links.push([other, 'grandchildren']);
      else if (kin === 'grandchildren') links.push([other, 'grandparents']);
    }
    return links;
  };
  const direct = (of: Iterable<string>, kin: Kin) =>
    new Set([...of].flatMap((id) => linksOf(id).filter(([, k]) => k === kin).map(([other]) => other)));
  const withSpouses = (of: Set<string>) => new Set([...of, ...direct(of, 'spouses')]);

  // As in the tree, the children of one partner count as the children of both.
  const parents = (of: Iterable<string>) => withSpouses(direct(of, 'parents'));
  const children = (of: Iterable<string>) => direct(withSpouses(new Set(of)), 'children');
  const siblings = (of: Iterable<string>) => {
    const linked = direct(of, 'siblings');
    // The brother of a brother: when parents are unknown, brothers may all be linked to one of them only.
    return new Set([...linked, ...direct(linked, 'siblings'), ...children(parents(of))]);
  };

  const me = [personId];
  const wants = (kin: Kin) => shown.includes(kin);
  const found = new Map<string, Kin>();
  const add = (kin: Kin, ids: () => Iterable<string>) => {
    if (!wants(kin)) return;
    for (const id of ids()) if (id !== personId && !found.has(id)) found.set(id, kin);
  };
  const both = (kin: Kin, ids: Iterable<string>) => [...direct(me, kin), ...ids];
  const uncles = () => {
    const own = parents(me);
    return both('uncles', siblings(own)).filter((id) => !own.has(id));
  };
  add('parents', () => parents(me));
  add('spouses', () => direct(me, 'spouses'));
  add('siblings', () => siblings(me));
  add('children', () => children(me));
  add('grandparents', () => both('grandparents', parents(parents(me))));
  add('uncles', uncles);
  add('nephews', () => both('nephews', children(siblings(me))));
  add('grandchildren', () => both('grandchildren', children(children(me))));
  add('cousins', () => both('cousins', children(uncles())));
  add('inlaws', () => direct([...found.keys()], 'spouses'));
  return found;
}
