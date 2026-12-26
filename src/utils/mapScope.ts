import { Entity, RelationEdge } from '../types/schema';
import { Kin, relativesOf } from './kinship';
import type { PeopleIndex } from './peopleIndex';

/** Measured: with 300 cards each zoom step already took half a second, and nobody can read more. */
export const MAX_MAP_PEOPLE = 150;
const MAX_MAP_LINKS = 600;

export interface MapScope {
  entities: Entity[];
  relations: RelationEdge[];
  /** Links of a drawn person that lead to people who are not drawn */
  hidden: Map<string, number>;
  /** What each person is to the one in the centre. Empty unless relatives were chosen. */
  kin: Map<string, Kin>;
  /** People that belong here but did not fit */
  leftOut: boolean;
}

/** What the map draws: relatives of one person, or everyone, or, when that is too many, the people around one person. */
export function mapScope(index: PeopleIndex, centerId: string | undefined, shownKin: readonly Kin[] | null): MapScope {
  const center = centerId === undefined ? undefined : index.get(centerId);
  const drawn = new Map<string, Entity>();
  let kin = new Map<string, Kin>();
  let leftOut = false;

  if (shownKin && center) {
    kin = relativesOf(index, center.core.id, shownKin);
    drawn.set(center.core.id, center);
    for (const id of kin.keys()) {
      if (drawn.size >= MAX_MAP_PEOPLE) {
        leftOut = true;
        break;
      }
      drawn.set(id, index.get(id)!);
    }
  } else if (index.entities.length <= MAX_MAP_PEOPLE) {
    return { entities: [...index.entities], relations: [...index.relations], hidden: new Map(), kin, leftOut };
  } else if (center) {
    // Nearest people first, in every direction.
    drawn.set(center.core.id, center);
    let links = 0;
    // A Map also visits what is added to it during the loop.
    for (const id of drawn.keys()) {
      for (const r of index.relationsOf(id)) {
        const otherId = r.sourceId === id ? r.targetId : r.sourceId;
        if (!drawn.has(otherId)) {
          if (drawn.size >= MAX_MAP_PEOPLE || links >= MAX_MAP_LINKS) {
            leftOut = true;
            break;
          }
          const other = index.get(otherId);
          if (other) drawn.set(otherId, other);
        }
        links++;
      }
      if (leftOut) break;
    }
  }

  const relations = new Map<string, RelationEdge>();
  const hidden = new Map<string, number>();
  for (const id of drawn.keys()) {
    let count = 0;
    for (const r of index.relationsOf(id)) {
      if (drawn.has(r.sourceId) && drawn.has(r.targetId)) relations.set(r.id, r);
      else count++;
    }
    if (count > 0) hidden.set(id, count);
  }
  return { entities: [...drawn.values()], relations: [...relations.values()], hidden, kin, leftOut };
}
