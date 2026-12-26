import { useState, useRef, useMemo, useEffect, useCallback } from 'react';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  Presentation,
  ChevronRight,
  ChevronLeft,
  Link2,
  Route,
  Plus,
  X,
  LayoutTemplate,
  GitBranch,
  Share2,
  Sparkles,
  Crosshair,
  Undo2,
  Users,
} from 'lucide-react';
import { Entity, RelationEdge, WorkspacePreset } from '../types/schema';
import { STATUS_META } from '../data/presets';
import { normalizeText } from '../utils/text';
import { discoverNewLinks } from '../utils/autoLinker';
import { Kin, KIN_GROUPS, kinOfLabel, parentAndChild, toggleKin } from '../utils/kinship';
import { mapScope, MAX_MAP_PEOPLE } from '../utils/mapScope';
import { PeopleIndex } from '../utils/peopleIndex';
import { useAsync } from '../utils/useAsync';
import { Avatar } from './Avatar';
import { EntityPicker } from './EntityPicker';

/** Which part of the network is on the map. Kept by the workspace while other pages are open. */
export interface MapView {
  /** The centres chosen so far. The last one is shown. */
  trail: string[];
  /** Relatives to show, or null for every kind of link */
  kin: Kin[] | null;
}

interface RelationshipMapProps {
  index: PeopleIndex;
  preset: WorkspacePreset;
  view: MapView;
  onChangeView: (view: MapView) => void;
  onSelectEntity: (entityId: string) => void;
  onUpdateNodePos: (entityId: string, layout: 'tree' | 'graph', pos: { x: number; y: number }) => void;
  onResetNodePos: (layout: 'tree' | 'graph') => void;
  onOpenAddEntity: () => void;
  onOpenAddRelation: (sourceId?: string) => void;
  onOpenPath: () => void;
  /** Reads the names of parents and partners of everyone again */
  onBuildFamily: () => Promise<void>;
  onAutoLinkAll: (newEdges: RelationEdge[], more: boolean) => void;
}

/** With more people than this, new links are searched for on request, not after every change. */
export const AUTO_DISCOVER_MAX = 20_000;

const NODE_WIDTH = 174;
const AVATAR_CENTER_Y = 48;
const CARD_BOTTOM_Y = 148;
const LEVEL_HEIGHT = 270;
const COUPLE_GAP = 68;
const SIBLING_GAP = 94;

type EdgeKind = 'spouse' | 'parent_child' | 'company' | 'dispute' | 'evidence' | 'network';
type LayerFilter = 'all' | 'family' | 'network';

function classifyEdge(edge: RelationEdge, entityMap: Map<string, Entity>): EdgeKind {
  const lbl = normalizeText(edge.label);
  const src = entityMap.get(edge.sourceId);
  const tgt = entityMap.get(edge.targetId);

  if (
    src?.core.type !== 'person' ||
    tgt?.core.type !== 'person'
  ) {
    return 'company';
  }
  const kin = kinOfLabel(edge.label);
  if (kin === 'spouses') return 'spouse';
  if (
    kin === 'parents' ||
    kin === 'children' ||
    kin === 'grandchildren' ||
    lbl.includes('مدير مباشر') ||
    lbl.includes('يراس') ||
    lbl.includes('رئيس') ||
    lbl.includes('مشرف') ||
    lbl.includes('تابع ل')
  ) {
    return 'parent_child';
  }
  if (lbl.includes('خصم') || lbl.includes('نزاع') || lbl.includes('عداء') || lbl.includes('خلاف')) {
    return 'dispute';
  }
  if (lbl.includes('طبي') || lbl.includes('مرافقه') || lbl.includes('شهاد') || lbl.includes('دليل') || lbl.includes('اثبات')) {
    return 'evidence';
  }
  return 'network';
}

function getEdgeStyle(edge: RelationEdge, kind: EdgeKind, active: boolean) {
  if (active) {
    return {
      stroke: '#b48a3e',
      dash: edge.strength === 'suspected' ? '7 5' : undefined,
      bg: '#fffbeb',
      text: '#7c5819',
      width: 2.8,
      markerEnd: 'url(#arrow-gold)',
      markerStart: kind === 'dispute' ? 'url(#arrow-gold)' : undefined,
    };
  }
  if (kind === 'dispute') {
    return {
      stroke: '#be123c',
      dash: '6 4',
      bg: '#fff1f2',
      text: '#9f1239',
      width: 2.1,
      markerEnd: 'url(#arrow-rose)',
      markerStart: 'url(#arrow-rose)',
    };
  }
  if (kind === 'evidence') {
    return {
      stroke: '#0f766e',
      dash: undefined,
      bg: '#f0fdfa',
      text: '#115e59',
      width: 2.0,
      markerEnd: 'url(#arrow-teal)',
      markerStart: undefined,
    };
  }
  if (edge.strength === 'suspected') {
    return {
      stroke: '#b45309',
      dash: '7 5',
      bg: '#fffbeb',
      text: '#92400e',
      width: 2.1,
      markerEnd: 'url(#arrow-amber)',
      markerStart: undefined,
    };
  }
  if (kind === 'company') {
    return {
      stroke: '#1e40af',
      dash: undefined,
      bg: '#eff6ff',
      text: '#1e3a8a',
      width: 2.0,
      markerEnd: 'url(#arrow-blue)',
      markerStart: undefined,
    };
  }
  return {
    stroke: '#334155',
    dash: '5 4',
    bg: '#f8fafc',
    text: '#1e293b',
    width: 1.9,
    markerEnd: 'url(#arrow-slate)',
    markerStart: undefined,
  };
}

/** Build an SVG orthogonal polyline with smooth rounded elbow corners. */
function roundedOrthogonalPath(pts: Array<{ x: number; y: number }>, radius = 12): string {
  if (pts.length < 2) return '';
  if (pts.length === 2) return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;

  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];
    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const len1 = Math.hypot(v1x, v1y);
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len2 = Math.hypot(v2x, v2y);

    if (len1 === 0 || len2 === 0) continue;
    const r = Math.min(radius, len1 / 2, len2 / 2);
    const p1x = curr.x - (v1x / len1) * r;
    const p1y = curr.y - (v1y / len1) * r;
    const p2x = curr.x + (v2x / len2) * r;
    const p2y = curr.y + (v2y / len2) * r;

    d += ` L ${p1x} ${p1y} Q ${curr.x} ${curr.y}, ${p2x} ${p2y}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

interface TreeUnit {
  bloodId: string;
  spouseId?: string;
  depth: number;
  children: TreeUnit[];
  /** Children who already stand next to their partner in another branch: only a line leads to them */
  marriedChildren: string[];
  subtreeWidth: number;
  bloodX: number;
  spouseX?: number;
  y: number;
}

interface UnifiedTreeResult {
  positions: Map<string, { x: number; y: number }>;
  spouseEdges: Array<{ id: string; aId: string; bId: string; label: string }>;
  familyStems: Array<{
    parentIds: string[];
    stemX: number;
    stemStartY: number;
    childNodes: Array<{ id: string; x: number; topY: number; relationLabel: string }>;
    marriedChildren: Array<{ id: string; x: number; topY: number; relationLabel: string }>;
  }>;
  networkEdges: RelationEdge[];
  familyIds: Set<string>;
  generationLevels: Array<{ depth: number; y: number; label: string }>;
  famBounds: { minX: number; maxX: number };
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
}

const GEN_NAMES = [
  'الجيل الأول · الأب والأم / الأجداد',
  'الجيل الثاني · الأبناء والبنات',
  'الجيل الثالث · الأحفاد والأطراف المرتبطة',
  'الجيل الرابع · أبناء الأحفاد',
  'الجيل الخامس',
];

function buildUnifiedFamilyMap(
  entities: Entity[],
  relations: RelationEdge[]
): UnifiedTreeResult {
  const entityMap = new Map(entities.map((e) => [e.core.id, e]));
  const spouseOf = new Map<string, { id: string; edgeId: string; label: string }>();
  const parentOf = new Map<string, string[]>();
  const childrenOf = new Map<string, Array<{ id: string; label: string }>>();
  const networkEdges: RelationEdge[] = [];

  relations.forEach((r) => {
    const kind = classifyEdge(r, entityMap);
    const s = entityMap.get(r.sourceId);
    const t = entityMap.get(r.targetId);
    if (!s || !t) return;

    if (kind === 'spouse') {
      if (!spouseOf.has(r.sourceId) && !spouseOf.has(r.targetId)) {
        spouseOf.set(r.sourceId, { id: r.targetId, edgeId: r.id, label: r.label });
        spouseOf.set(r.targetId, { id: r.sourceId, edgeId: r.id, label: r.label });
      }
    } else if (kind === 'parent_child') {
      const sourceIsFirst = (s.generation ?? 1) <= (t.generation ?? 1);
      const { parent, child } = parentAndChild(r, s, t) ?? {
        parent: sourceIsFirst ? s : t,
        child: sourceIsFirst ? t : s,
      };
      const pId = parent.core.id;
      const cId = child.core.id;
      if (pId === cId) return;

      if (!parentOf.has(cId)) parentOf.set(cId, []);
      if (!parentOf.get(cId)!.includes(pId)) parentOf.get(cId)!.push(pId);

      if (!childrenOf.has(pId)) childrenOf.set(pId, []);
      if (!childrenOf.get(pId)!.some((c) => c.id === cId)) {
        childrenOf.get(pId)!.push({ id: cId, label: r.label });
      }
    } else {
      networkEdges.push(r);
    }
  });

  const familyIds = new Set<string>();
  spouseOf.forEach((v, k) => {
    familyIds.add(k);
    familyIds.add(v.id);
  });
  parentOf.forEach((ps, c) => {
    familyIds.add(c);
    ps.forEach((p) => familyIds.add(p));
  });

  const externalEntities = entities.filter(
    (e) => e.core.type !== 'person' || !familyIds.has(e.core.id)
  );

  const visited = new Set<string>();
  const rootIds: string[] = [];

  const candidates = entities
    .filter((e) => familyIds.has(e.core.id) && !parentOf.has(e.core.id))
    .sort((a, b) => {
      const genDiff = (a.generation ?? 0) - (b.generation ?? 0);
      if (genDiff !== 0) return genDiff;
      return (childrenOf.get(b.core.id)?.length || 0) - (childrenOf.get(a.core.id)?.length || 0);
    });

  candidates.forEach((c) => {
    if (visited.has(c.core.id)) return;
    const sp = spouseOf.get(c.core.id);
    if (sp && parentOf.has(sp.id)) return;
    visited.add(c.core.id);
    if (sp) visited.add(sp.id);
    rootIds.push(c.core.id);
  });

  const usedInTree = new Set<string>();
  const depthOf = new Map<string, number>();

  const buildUnit = (bloodId: string, depth: number): TreeUnit => {
    usedInTree.add(bloodId);
    depthOf.set(bloodId, depth);
    const spInfo = spouseOf.get(bloodId);
    const spouseId = spInfo && !usedInTree.has(spInfo.id) ? spInfo.id : undefined;
    if (spouseId) {
      usedInTree.add(spouseId);
      depthOf.set(spouseId, depth);
    }

    const childMap = new Map<string, string>();
    (childrenOf.get(bloodId) || []).forEach((c) => childMap.set(c.id, c.label));
    if (spouseId) {
      (childrenOf.get(spouseId) || []).forEach((c) => {
        if (!childMap.has(c.id)) childMap.set(c.id, c.label);
      });
    }

    const childUnits: TreeUnit[] = [];
    const marriedChildren: string[] = [];
    childMap.forEach((_lbl, cid) => {
      if (!usedInTree.has(cid)) childUnits.push(buildUnit(cid, depth + 1));
      else marriedChildren.push(cid);
    });

    const pairW = spouseId ? NODE_WIDTH * 2 + COUPLE_GAP : NODE_WIDTH;
    const childrenW =
      childUnits.length > 0
        ? childUnits.reduce((sum, ch) => sum + ch.subtreeWidth, 0) +
          (childUnits.length - 1) * SIBLING_GAP
        : 0;

    return {
      bloodId,
      spouseId,
      depth,
      children: childUnits,
      marriedChildren,
      subtreeWidth: Math.max(pairW, childrenW),
      bloodX: 0,
      y: 100 + depth * LEVEL_HEIGHT,
    };
  };

  const roots = rootIds.map((rid) => {
    // Parents of someone who already stands next to a partner go one level above that person.
    const partnerId = spouseOf.get(rid)?.id;
    const depths = [rid, ...(partnerId ? [partnerId] : [])]
      .flatMap((id) => childrenOf.get(id) ?? [])
      .flatMap((c) => depthOf.get(c.id) ?? []);
    return buildUnit(rid, depths.length > 0 ? Math.max(0, Math.min(...depths) - 1) : 0);
  });

  const positions = new Map<string, { x: number; y: number }>();
  const spouseEdges: UnifiedTreeResult['spouseEdges'] = [];
  const familyStems: UnifiedTreeResult['familyStems'] = [];
  const depthSet = new Set<number>();
  const hasTreeChildren = new Set<string>();

  const placeUnit = (unit: TreeUnit, leftX: number) => {
    depthSet.add(unit.depth);
    const centerX = leftX + unit.subtreeWidth / 2;

    if (unit.spouseId) {
      const pairHalf = (NODE_WIDTH + COUPLE_GAP) / 2;
      unit.bloodX = centerX - pairHalf;
      unit.spouseX = centerX + pairHalf;
      positions.set(unit.bloodId, { x: unit.bloodX, y: unit.y });
      positions.set(unit.spouseId, { x: unit.spouseX, y: unit.y });
      const spInfo = spouseOf.get(unit.bloodId);
      spouseEdges.push({
        id: spInfo?.edgeId || `sp-${unit.bloodId}`,
        aId: unit.bloodId,
        bId: unit.spouseId,
        label: spInfo?.label || 'زوجان',
      });
    } else {
      unit.bloodX = centerX;
      positions.set(unit.bloodId, { x: unit.bloodX, y: unit.y });
    }

    if (unit.children.length > 0 || unit.marriedChildren.length > 0) {
      hasTreeChildren.add(unit.bloodId);
      if (unit.spouseId) hasTreeChildren.add(unit.spouseId);

      const childrenTotalW =
        unit.children.reduce((s, ch) => s + ch.subtreeWidth, 0) +
        (unit.children.length - 1) * SIBLING_GAP;
      let cursorX = centerX - childrenTotalW / 2;

      unit.children.forEach((child) => {
        placeUnit(child, cursorX);
        cursorX += child.subtreeWidth + SIBLING_GAP;
      });

      const stemX = unit.spouseId ? (unit.bloodX + (unit.spouseX ?? unit.bloodX)) / 2 : unit.bloodX;
      const stemStartY = unit.spouseId ? unit.y + AVATAR_CENTER_Y + 6 : unit.y + CARD_BOTTOM_Y;

      const labelOf = (childId: string) =>
        [unit.bloodId, unit.spouseId ?? ''].flatMap((id) => childrenOf.get(id) ?? []).find((c) => c.id === childId)
          ?.label ?? 'ابن / ابنة';
      familyStems.push({
        parentIds: unit.spouseId ? [unit.bloodId, unit.spouseId] : [unit.bloodId],
        stemX,
        stemStartY,
        childNodes: unit.children.map((ch) => ({ id: ch.bloodId, x: ch.bloodX, topY: ch.y, relationLabel: labelOf(ch.bloodId) })),
        marriedChildren: unit.marriedChildren.map((id) => ({ id, x: 0, topY: 0, relationLabel: labelOf(id) })),
      });
    }
  };

  let forestCursor = 240;
  roots.forEach((root) => {
    placeUnit(root, forestCursor);
    forestCursor += root.subtreeWidth + 140;
  });

  let famMinX = Infinity;
  let famMaxX = -Infinity;
  positions.forEach((p) => {
    famMinX = Math.min(famMinX, p.x - NODE_WIDTH / 2);
    famMaxX = Math.max(famMaxX, p.x + NODE_WIDTH / 2);
  });
  if (!Number.isFinite(famMinX)) {
    famMinX = 180;
    famMaxX = 940;
  }

  // Dock non-family entities cleanly around their connected family anchors
  const belowSlotCount = new Map<string, number>();
  let rightCompanyCount = 0;
  let leftFallbackCount = 0;

  externalEntities.forEach((ext) => {
    const connectedFamilyIds = networkEdges
      .filter((r) => r.sourceId === ext.core.id || r.targetId === ext.core.id)
      .map((r) => (r.sourceId === ext.core.id ? r.targetId : r.sourceId))
      .filter((id) => familyIds.has(id) && positions.has(id));

    if (ext.core.type !== 'person') {
      const avgY =
        connectedFamilyIds.length > 0
          ? connectedFamilyIds.reduce((sum, id) => sum + positions.get(id)!.y, 0) /
            connectedFamilyIds.length
          : 100 + LEVEL_HEIGHT;
      positions.set(ext.core.id, {
        x: famMaxX + 235,
        y: avgY + rightCompanyCount * 225,
      });
      rightCompanyCount++;
      return;
    }

    const leafAnchor = connectedFamilyIds.find((id) => !hasTreeChildren.has(id));
    if (leafAnchor) {
      const anchorPos = positions.get(leafAnchor)!;
      const offsetIdx = belowSlotCount.get(leafAnchor) || 0;
      belowSlotCount.set(leafAnchor, offsetIdx + 1);
      const targetY = anchorPos.y + LEVEL_HEIGHT + offsetIdx * 215;
      positions.set(ext.core.id, { x: anchorPos.x, y: targetY });
      depthSet.add(Math.max(0, Math.round((targetY - 100) / LEVEL_HEIGHT)));
      return;
    }

    const anchorPos =
      connectedFamilyIds.length > 0
        ? positions.get(connectedFamilyIds[0])!
        : { x: famMinX, y: 100 + LEVEL_HEIGHT };
    positions.set(ext.core.id, {
      x: famMinX - 210,
      y: anchorPos.y + leftFallbackCount * 215,
    });
    leftFallbackCount++;
  });

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  positions.forEach((p) => {
    minX = Math.min(minX, p.x - NODE_WIDTH / 2 - 64);
    maxX = Math.max(maxX, p.x + NODE_WIDTH / 2 + 64);
    minY = Math.min(minY, p.y - 84);
    maxY = Math.max(maxY, p.y + CARD_BOTTOM_Y + 46);
  });

  const sortedDepths = Array.from(depthSet).sort((a, b) => a - b);
  const generationLevels = sortedDepths.map((depth) => ({
    depth,
    y: 62 + depth * LEVEL_HEIGHT,
    label: GEN_NAMES[depth] || `الجيل ${depth + 1}`,
  }));

  if (!Number.isFinite(minX)) {
    return {
      positions,
      spouseEdges,
      familyStems,
      networkEdges,
      familyIds,
      generationLevels,
      famBounds: { minX: famMinX, maxX: famMaxX },
      bounds: { minX: 0, maxX: 980, minY: 0, maxY: 640 },
    };
  }

  return {
    positions,
    spouseEdges,
    familyStems,
    networkEdges,
    familyIds,
    generationLevels,
    famBounds: { minX: famMinX, maxX: famMaxX },
    bounds: { minX, maxX, minY, maxY },
  };
}

function buildFreeNetworkPositions(
  entities: Entity[],
  relations: RelationEdge[],
  centerId: string | undefined
): Map<string, { x: number; y: number }> {
  const map = new Map<string, { x: number; y: number }>();
  if (entities.length === 0) return map;

  // Degree count to place highest-connectivity target/hub at center
  const degree = new Map<string, number>();
  entities.forEach((e) => degree.set(e.core.id, 0));
  relations.forEach((r) => {
    degree.set(r.sourceId, (degree.get(r.sourceId) || 0) + 1);
    degree.set(r.targetId, (degree.get(r.targetId) || 0) + 1);
  });

  // With a centre, people already come in order of distance from it.
  const sorted = centerId
    ? entities
    : [...entities].sort((a, b) => (degree.get(b.core.id) || 0) - (degree.get(a.core.id) || 0));
  const cx = 620;
  const cy = 400;

  // Center node
  const hub = sorted[0];
  map.set(hub.core.id, { x: cx, y: cy });

  const rest = sorted.slice(1);
  if (rest.length <= 7) {
    const r = Math.max(255, rest.length * 44);
    rest.forEach((ent, idx) => {
      const angle = (idx / rest.length) * Math.PI * 2 - Math.PI / 2;
      map.set(ent.core.id, {
        x: Math.round(cx + Math.cos(angle) * r * 1.18),
        y: Math.round(cy + Math.sin(angle) * r * 0.92),
      });
    });
  } else {
    // Rings, each with as many cards as fit side by side.
    for (let ring = 0, start = 0; start < rest.length; ring++) {
      const rx = 310 + ring * 250;
      const ry = 260 + ring * 230;
      const placed = rest.slice(start, start + Math.floor((Math.PI * (rx + ry)) / 290));
      placed.forEach((ent, idx) => {
        const angle = (idx / placed.length) * Math.PI * 2 - Math.PI / 2;
        map.set(ent.core.id, { x: Math.round(cx + Math.cos(angle) * rx), y: Math.round(cy + Math.sin(angle) * ry) });
      });
      start += placed.length;
    }
  }
  return map;
}

export function RelationshipMap({
  index,
  preset,
  view,
  onChangeView,
  onSelectEntity,
  onUpdateNodePos,
  onResetNodePos,
  onOpenAddEntity,
  onOpenAddRelation,
  onOpenPath,
  onAutoLinkAll,
  onBuildFamily,
}: RelationshipMapProps) {
  const [layoutMode, setLayoutMode] = useState<'tree' | 'graph'>('tree');
  const [layer, setLayer] = useState<LayerFilter>('all');
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(0.8);
  const [pan, setPan] = useState({ x: 80, y: 20 });
  const [isPanning, setIsPanning] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const [slideIndex, setSlideIndex] = useState(0);
  const [dragState, setDragState] = useState<{
    id: string;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    pos: { x: number; y: number };
  } | null>(null);
  /** Read by the click that follows a drag, after dragState is already cleared */
  const movedRef = useRef(false);
  const [panStart, setPanStart] = useState<{ x: number; y: number; originX: number; originY: number } | null>(null);

  const viewportRef = useRef<HTMLDivElement>(null);

  // The last chosen centre that still exists, or else someone from the newest link.
  const chosenCenter = view.trail.findLast((id) => index.get(id));
  const centerId = chosenCenter ?? index.relations.at(-1)?.sourceId ?? index.entities.at(-1)?.core.id;
  const scope = useMemo(() => mapScope(index, centerId, view.kin), [index, centerId, view.kin]);
  const { entities, relations } = scope;
  /** True when the map shows the surroundings of one person, not everyone */
  const centered = view.kin !== null || index.entities.length > MAX_MAP_PEOPLE;
  const setCenter = (id: string) => onChangeView({ ...view, trail: [...view.trail.filter((x) => x !== id), id] });

  // Around a centre the same person stands elsewhere each time, so a moved card stays only until the view changes.
  const [moved, setMoved] = useState<{ scope: string; pos: Map<string, { x: number; y: number }> }>();
  const scopeKey = `${centerId}|${view.kin}|${layoutMode}`;
  const movedPos = moved?.scope === scopeKey ? moved.pos : undefined;

  const entityMap = useMemo(() => new Map(entities.map((e) => [e.core.id, e])), [entities]);

  const unified = useMemo(() => buildUnifiedFamilyMap(entities, relations), [entities, relations]);
  const graphPositions = useMemo(() => buildFreeNetworkPositions(entities, relations, centered ? centerId : undefined), [entities, relations, centered, centerId]);
  const discoverAlways = index.entities.length <= AUTO_DISCOVER_MAX;
  const [buildingFamily, setBuildingFamily] = useState(false);
  // Holds the data it was asked for: a change in the meantime cancels the request.
  const [requested, setRequested] = useState<PeopleIndex>();
  const searching = requested === index;
  const { value: newLinks, done: linksReady } = useAsync(
    useCallback(
      async (signal: AbortSignal) => (discoverAlways || searching ? discoverNewLinks(index, preset, signal) : null),
      [discoverAlways, searching, index, preset]
    )
  );
  useEffect(() => {
    if (!searching || !linksReady || !newLinks) return;
    setRequested(undefined);
    onAutoLinkAll(newLinks.edges, newLinks.more);
  }, [searching, linksReady, newLinks, onAutoLinkAll]);
  const newLinkCount = discoverAlways && linksReady ? newLinks?.edges.length : undefined;

  const showFamily = layer === 'all' || layer === 'family';
  const showNetwork = layer === 'all' || layer === 'network';

  const visibleEntities = useMemo(() => {
    if (layoutMode === 'tree' && layer === 'family') {
      return entities.filter((e) => unified.familyIds.has(e.core.id));
    }
    return entities;
  }, [entities, layer, layoutMode, unified.familyIds]);

  const nodePositions = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>();
    const base = layoutMode === 'graph' ? graphPositions : unified.positions;
    visibleEntities.forEach((e, idx) => {
      const dragged = dragState?.id === e.core.id ? dragState.pos : undefined;
      map.set(e.core.id, dragged || (centered ? movedPos?.get(e.core.id) : e.pinnedPos?.[layoutMode]) || base.get(e.core.id) || { x: 200 + idx * 200, y: 120 });
    });
    return map;
  }, [visibleEntities, dragState, layoutMode, graphPositions, unified.positions, centered, movedPos]);

  const slides = useMemo(() => {
    const key = index.entities.filter((e) => e.isKeySlide);
    return key.length > 0 ? key : index.entities.slice(0, 6);
  }, [index]);

  const fitToScreen = useCallback(() => {
    const el = viewportRef.current;
    if (!el || visibleEntities.length === 0) return;
    const rect = el.getBoundingClientRect();
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    nodePositions.forEach((p) => {
      minX = Math.min(minX, p.x - NODE_WIDTH / 2 - 86);
      minY = Math.min(minY, p.y - 96);
      maxX = Math.max(maxX, p.x + NODE_WIDTH / 2 + 72);
      maxY = Math.max(maxY, p.y + CARD_BOTTOM_Y + 60);
    });
    const contentW = Math.max(maxX - minX, 400);
    const contentH = Math.max(maxY - minY, 340);
    const scaleX = (rect.width - 52) / contentW;
    const scaleY = (rect.height - 72) / contentH;
    const wanted = Math.min(scaleX, scaleY);
    const nextZoom = Math.min(1.02, Math.max(0.36, wanted));
    // Too large to fit: show the person in the centre, not the empty middle.
    const center = wanted < 0.36 && centered && centerId ? nodePositions.get(centerId) : undefined;
    const centerX = center?.x ?? (minX + maxX) / 2;
    const centerY = center?.y ?? (minY + maxY) / 2;
    setZoom(nextZoom);
    setPan({
      x: rect.width / 2 - centerX * nextZoom,
      y: rect.height / 2 - centerY * nextZoom,
    });
  }, [visibleEntities.length, nodePositions, centered, centerId]);

  const fitRef = useRef(fitToScreen);
  useEffect(() => {
    fitRef.current = fitToScreen;
  });
  // Not on every position change: the view must hold still while a card is dragged.
  useEffect(() => {
    const t = setTimeout(() => fitRef.current(), 50);
    return () => clearTimeout(t);
  }, [layer, layoutMode, visibleEntities.length, centerId, view.kin]);

  const hasPinned = centered ? movedPos !== undefined : visibleEntities.some((e) => e.pinnedPos?.[layoutMode]);
  const resetLayout = () => {
    if (centered) setMoved(undefined);
    else onResetNodePos(layoutMode);
    setTimeout(() => fitRef.current(), 60);
  };

  const flyToEntity = useCallback(
    (entity: Entity) => {
      const el = viewportRef.current;
      const pos = nodePositions.get(entity.core.id);
      if (!el || !pos) return;
      const rect = el.getBoundingClientRect();
      const targetZoom = 1.18;
      setZoom(targetZoom);
      setPan({
        x: rect.width / 2 - pos.x * targetZoom,
        y: rect.height / 2 - (pos.y + 72) * targetZoom,
      });
    },
    [nodePositions]
  );

  useEffect(() => {
    const slide = presenting ? slides[slideIndex] : undefined;
    if (!slide) return;
    if (nodePositions.has(slide.core.id)) flyToEntity(slide);
    // Not among the people on the map now: bring that person's surroundings.
    else onChangeView({ trail: [...view.trail, slide.core.id], kin: null });
  }, [presenting, slideIndex, slides, flyToEntity, nodePositions, onChangeView, view.trail]);

  useEffect(() => {
    if (!presenting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPresenting(false);
        fitToScreen();
      } else if (e.key === 'ArrowLeft') {
        setSlideIndex((i) => (i + 1) % slides.length);
      } else if (e.key === 'ArrowRight') {
        setSlideIndex((i) => (i - 1 + slides.length) % slides.length);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [presenting, slides.length, fitToScreen]);

  const handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    const el = viewportRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cursorX = e.clientX - rect.left;
    const cursorY = e.clientY - rect.top;
    const delta = e.deltaY < 0 ? 1.12 : 0.89;
    const nextZoom = Math.min(2.1, Math.max(0.34, zoom * delta));
    const worldX = (cursorX - pan.x) / zoom;
    const worldY = (cursorY - pan.y) / zoom;
    setZoom(nextZoom);
    setPan({
      x: cursorX - worldX * nextZoom,
      y: cursorY - worldY * nextZoom,
    });
  };

  const wheelRef = useRef(handleWheel);
  useEffect(() => {
    wheelRef.current = handleWheel;
  });
  // React registers wheel listeners as passive, where preventDefault() does nothing.
  useEffect(() => {
    const el = viewportRef.current;
    const onWheel = (e: WheelEvent) => wheelRef.current(e);
    el?.addEventListener('wheel', onWheel, { passive: false });
    return () => el?.removeEventListener('wheel', onWheel);
  }, []);

  // Two fingers zoom. Everything is measured from where they started, so no move is counted twice.
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinchStart = useRef<{ distance: number; zoom: number; worldX: number; worldY: number } | null>(null);
  const readPinch = () => {
    const [a, b] = [...fingers.current.values()];
    const rect = viewportRef.current!.getBoundingClientRect();
    return {
      distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      x: (a.x + b.x) / 2 - rect.left,
      y: (a.y + b.y) / 2 - rect.top,
    };
  };

  const handleFingerDown = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    if (e.isPrimary) fingers.current.clear(); // A finger that was lifted outside the page
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.current.size !== 2) return;
    const { distance, x, y } = readPinch();
    pinchStart.current = { distance, zoom, worldX: (x - pan.x) / zoom, worldY: (y - pan.y) / zoom };
    e.stopPropagation();
    movedRef.current = true; // Lifting the fingers over a card must not open it.
    setIsPanning(true);
    setPanStart(null);
    setDragState(null);
  };

  const handlePointerDownCanvas = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-node-card]')) return;
    setIsPanning(true);
    setPanStart({ x: e.clientX, y: e.clientY, originX: pan.x, originY: pan.y });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const start = pinchStart.current;
    if (start) {
      if (fingers.current.size !== 2) return;
      const { distance, x, y } = readPinch();
      const nextZoom = Math.min(2.1, Math.max(0.34, (start.zoom * distance) / start.distance));
      setZoom(nextZoom);
      setPan({ x: x - start.worldX * nextZoom, y: y - start.worldY * nextZoom });
      return;
    }
    if (dragState) {
      const dx = (e.clientX - dragState.startX) / zoom;
      const dy = (e.clientY - dragState.startY) / zoom;
      if (Math.abs(e.clientX - dragState.startX) > 4 || Math.abs(e.clientY - dragState.startY) > 4) {
        movedRef.current = true;
      }
      if (movedRef.current) {
        const pos = {
          x: Math.round(dragState.originX + dx),
          y: Math.round(dragState.originY + dy),
        };
        setDragState((prev) => (prev ? { ...prev, pos } : null));
      }
      return;
    }
    if (isPanning && panStart) {
      setPan({
        x: panStart.originX + (e.clientX - panStart.x),
        y: panStart.originY + (e.clientY - panStart.y),
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    fingers.current.delete(e.pointerId);
    if (fingers.current.size === 0) pinchStart.current = null;
    if (dragState && movedRef.current) {
      if (centered) setMoved({ scope: scopeKey, pos: new Map(movedPos).set(dragState.id, dragState.pos) });
      else onUpdateNodePos(dragState.id, layoutMode, dragState.pos);
    }
    setIsPanning(false);
    setPanStart(null);
    setDragState(null);
  };

  const lod = zoom < 0.48 ? 'minimal' : 'detail';
  const currentSlide = presenting ? slides[slideIndex] : undefined;
  const focusId = currentSlide?.core.id || hoveredId;

  const connectedToFocus = useMemo(() => {
    if (!focusId) return null;
    const s = new Set<string>([focusId]);
    relations.forEach((r) => {
      if (r.sourceId === focusId) s.add(r.targetId);
      if (r.targetId === focusId) s.add(r.sourceId);
    });
    return s;
  }, [focusId, relations]);

  const isEdgeActive = (sId: string, tId: string) =>
    Boolean(focusId && (sId === focusId || tId === focusId));

  // Assign dedicated non-overlapping lane indices to cross-edges so NO two lines or labels collide
  const edgeTrackMap = useMemo(() => {
    const map = new Map<string, { lane: number; side: 'top' | 'bottom' | 'left' | 'direct' }>();
    let topLane = 0;
    let bottomLane = 0;
    let leftLane = 0;

    unified.networkEdges.forEach((edge) => {
      const s = nodePositions.get(edge.sourceId);
      const t = nodePositions.get(edge.targetId);
      if (!s || !t) return;
      const kind = classifyEdge(edge, entityMap);
      const sameRow = Math.abs(s.y - t.y) < 42;
      const sameCol = Math.abs(s.x - t.x) < 42;

      if (sameCol) {
        map.set(edge.id, { lane: 0, side: 'direct' });
      } else if (kind === 'company' && sameRow) {
        const span = Math.abs(s.x - t.x);
        if (span < 370) {
          map.set(edge.id, { lane: 0, side: 'direct' });
        } else {
          map.set(edge.id, { lane: topLane++, side: 'top' });
        }
      } else if (sameRow) {
        map.set(edge.id, { lane: bottomLane++, side: 'bottom' });
      } else {
        map.set(edge.id, { lane: leftLane++, side: 'left' });
      }
    });
    return map;
  }, [unified.networkEdges, nodePositions, entityMap]);

  const renderLabelBox = (x: number, y: number, text: string, bg: string, stroke: string, textColor: string, active: boolean) => {
    const w = Math.max(88, text.length * 7.8 + 18);
    return (
      <g transform={`translate(${x}, ${y})`}>
        <rect
          x={-w / 2}
          y={-12}
          width={w}
          height={24}
          rx={6}
          fill={bg}
          stroke={stroke}
          strokeWidth={active ? 1.6 : 1.15}
          style={{ filter: 'drop-shadow(0 1px 2px rgba(15, 31, 61, 0.08))' }}
        />
        <text
          x={0}
          y={4}
          textAnchor="middle"
          fontSize={11}
          fontWeight={700}
          fill={textColor}
          style={{ fontFamily: 'Cairo, sans-serif' }}
        >
          {text}
        </text>
      </g>
    );
  };

  const renderNetworkEdge = (edge: RelationEdge) => {
    const s = nodePositions.get(edge.sourceId);
    const t = nodePositions.get(edge.targetId);
    if (!s || !t) return null;

    const kind = classifyEdge(edge, entityMap);
    const active = isEdgeActive(edge.sourceId, edge.targetId);
    const dimmed = Boolean(focusId && !active);
    const st = getEdgeStyle(edge, kind, active);
    const track = edgeTrackMap.get(edge.id) || { lane: 0, side: 'direct' };

    let pts: Array<{ x: number; y: number }> = [];
    let lx = 0;
    let ly = 0;

    const sameRow = Math.abs(s.y - t.y) < 42;
    const sameCol = Math.abs(s.x - t.x) < 42;

    if (sameCol) {
      // Straight crisp vertical arrow port-to-port (e.g., Khaled ↓ Yasser)
      const isDown = s.y < t.y;
      const x = s.x;
      const y1 = isDown ? s.y + CARD_BOTTOM_Y + 4 : s.y - 6;
      const y2 = isDown ? t.y - 8 : t.y + CARD_BOTTOM_Y + 6;
      pts = [{ x, y: y1 }, { x, y: y2 }];
      lx = x;
      ly = (y1 + y2) / 2;
    } else if (track.side === 'direct' && sameRow) {
      // Straight crisp horizontal arrow port-to-port (e.g., Khaled → Company)
      const isRight = s.x < t.x;
      const y = (s.y + t.y) / 2 + AVATAR_CENTER_Y;
      const x1 = isRight ? s.x + 56 : s.x - 56;
      const x2 = isRight ? t.x - 58 : t.x + 58;
      pts = [{ x: x1, y }, { x: x2, y }];
      lx = (x1 + x2) / 2;
      ly = y;
    } else if (track.side === 'top') {
      // Dedicated orthogonal overhead channel (e.g., Tariq → Company), clear of Heba & Khaled!
      const channelY = Math.min(s.y, t.y) - 66 - track.lane * 34;
      const x1 = s.x;
      const x2 = t.x;
      pts = [
        { x: x1, y: s.y - 6 },
        { x: x1, y: channelY },
        { x: x2, y: channelY },
        { x: x2, y: t.y - 8 },
      ];
      lx = (x1 + x2) / 2;
      ly = channelY;
    } else if (track.side === 'bottom') {
      // Dedicated orthogonal bottom channel (e.g., Tariq ↔ Khaled dispute), clear of Heba & children!
      const channelY = Math.max(s.y, t.y) + CARD_BOTTOM_Y + 34 + track.lane * 34;
      const sPortX = s.x + (s.x < t.x ? 26 : -26);
      const tPortX = t.x + (s.x < t.x ? -26 : 26);
      pts = [
        { x: sPortX, y: s.y + CARD_BOTTOM_Y + 4 },
        { x: sPortX, y: channelY },
        { x: tPortX, y: channelY },
        { x: tPortX, y: t.y + CARD_BOTTOM_Y + 6 },
      ];
      lx = (sPortX + tPortX) / 2;
      ly = channelY;
    } else {
      // Dedicated outer LEFT vertical rail for cross-generation evidence/witness links (Nadine → Abdelrahman)
      const railX = unified.famBounds.minX - 68 - track.lane * 38;
      const y1 = s.y + AVATAR_CENTER_Y;
      const y2 = t.y + AVATAR_CENTER_Y;
      pts = [
        { x: s.x - 56, y: y1 },
        { x: railX, y: y1 },
        { x: railX, y: y2 },
        { x: t.x - 58, y: y2 },
      ];
      lx = railX;
      ly = (y1 + y2) / 2;
    }

    const d = roundedOrthogonalPath(pts, 12);

    return (
      <g key={edge.id} opacity={dimmed ? 0.14 : 1} style={{ transition: 'opacity 200ms' }}>
        <path
          d={d}
          fill="none"
          stroke={st.stroke}
          strokeWidth={st.width}
          strokeDasharray={st.dash}
          strokeLinecap="round"
          strokeLinejoin="round"
          markerEnd={st.markerEnd}
          markerStart={st.markerStart}
        />
        {(lod === 'detail' || active) && renderLabelBox(lx, ly, edge.label, st.bg, st.stroke, st.text, active)}
      </g>
    );
  };

  return (
    <div className="flex flex-col lg:h-[calc(100vh-112px)] min-h-[560px] bg-white rounded-2xl border border-slate-200 overflow-hidden">
      {/* Clean Single-Mode Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 bg-white z-20">
        <div className="flex items-center gap-3 min-w-0 flex-wrap">
          <h2 className="text-base font-bold text-[#0f1f3d] whitespace-nowrap">{preset.labels.map}</h2>

          {/* Layout Mode Switcher (Tree vs Free Network) */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setLayoutMode('tree')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                layoutMode === 'tree' ? 'bg-[#0f1f3d] text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <GitBranch size={13} />
              الشجرة / الهيكل
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('graph')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                layoutMode === 'graph' ? 'bg-[#0f1f3d] text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Share2 size={13} />
              الشبكة الحرة
            </button>
          </div>

          {/* Layer Filter Segmented Control (Tree mode only) */}
          {layoutMode === 'tree' && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  ['all', 'الكل (شجرة + علاقات)'],
                  ['family', 'العائلة والنسب فقط'],
                  ['network', 'الروابط الأخرى فقط'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setLayer(id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    layer === id ? 'bg-white text-[#0f1f3d] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {hasPinned && (
            <button
              type="button"
              onClick={resetLayout}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <LayoutTemplate size={14} />
              إعادة الترتيب
            </button>
          )}
          <button
            type="button"
            disabled={searching || newLinkCount === 0 || (discoverAlways && !linksReady)}
            onClick={() => {
              if (discoverAlways && newLinks) onAutoLinkAll(newLinks.edges, newLinks.more);
              else setRequested(index);
            }}
            title="اكتشاف وربط جميع التطابقات المشتركة عبر كل الحقول وقواعد البيانات المستوردة"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 bg-[#f6eedd] text-[#7c5819] border border-[#b48a3e]/50 hover:bg-[#efe2c6] disabled:bg-slate-100 disabled:text-slate-500 disabled:border-transparent disabled:cursor-default"
          >
            <Sparkles size={14} />
            {searching || (discoverAlways && !linksReady)
              ? 'جارٍ اكتشاف الروابط...'
              : newLinkCount === 0
              ? 'كل الروابط مكتشفة'
              : `ربط تلقائي شامل${newLinkCount ? ` (${newLinkCount})` : ''}`}
          </button>
          <button
            type="button"
            disabled={buildingFamily}
            onClick={() => {
              setBuildingFamily(true);
              void onBuildFamily().finally(() => setBuildingFamily(false));
            }}
            title="ربط الأبناء بالوالدين من أعمدة اسم الأب واسم الأم واسم الزوج أو الزوجة"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:text-slate-500"
          >
            <Users size={14} />
            {buildingFamily ? 'جارٍ بناء الشجرة...' : 'بناء شجرة العائلة'}
          </button>
          <button
            type="button"
            onClick={() => onOpenAddRelation()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Link2 size={14} />
            إضافة صلة
          </button>
          <button
            type="button"
            onClick={onOpenPath}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Route size={14} />
            أقصر مسار
          </button>
          <button
            type="button"
            onClick={onOpenAddEntity}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus size={14} />
            إضافة فرد / كيان
          </button>
          <button
            type="button"
            onClick={() => {
              if (presenting) {
                setPresenting(false);
                fitToScreen();
              } else {
                setSlideIndex(0);
                setPresenting(true);
              }
            }}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              presenting
                ? 'bg-[#b48a3e] text-white hover:bg-[#9a732f]'
                : 'bg-[#0f1f3d] text-white hover:bg-[#172d54]'
            }`}
          >
            <Presentation size={14} />
            {presenting ? 'إنهاء العرض' : 'عرض تقديمي'}
          </button>
        </div>
      </div>

      {/* Who is on the map: the person in the centre, and which relatives */}
      <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 z-20">
        <div className="w-full sm:w-72">
          <EntityPicker
            label="الشخص في مركز الخريطة"
            hideLabel
            index={index}
            value={centered ? centerId : chosenCenter}
            onChange={(id) => (id ? setCenter(id) : onChangeView({ trail: [], kin: null }))}
          />
        </div>
        {view.trail.length > 1 && centered && (
          <button
            type="button"
            onClick={() => onChangeView({ ...view, trail: view.trail.slice(0, -1) })}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
          >
            <Undo2 size={13} />
            المركز السابق
          </button>
        )}
        <div role="group" aria-label="الأقارب الظاهرون على الخريطة" className="flex flex-wrap items-center gap-1.5">
          {[
            { id: null, label: 'كل الروابط', on: view.kin === null, next: null },
            {
              id: 'family',
              label: 'كل العائلة',
              on: view.kin?.length === KIN_GROUPS.length,
              next: KIN_GROUPS.map((g) => g.id),
            },
            ...KIN_GROUPS.map((g) => ({
              id: g.id,
              label: g.label,
              on: view.kin?.includes(g.id) ?? false,
              next: toggleKin(view.kin ?? [], g.id),
            })),
          ].map(({ id, label, on, next }) => (
            <button
              key={label}
              type="button"
              aria-pressed={on}
              disabled={id !== null && !centerId}
              onClick={() => {
                onChangeView({ trail: view.trail, kin: next?.length ? next : null });
                if (next?.length) {
                  setLayoutMode('tree');
                  setLayer('all');
                }
              }}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors whitespace-nowrap disabled:opacity-50 ${
                on ? 'bg-[#0f1f3d] text-white border-[#0f1f3d]' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {centered && (
          <p role="status" className="text-xs text-slate-600 tabular-nums ms-auto">
            {view.kin && entities.length <= 1
              ? 'لا أقارب مسجلين من الدرجات المختارة لهذا الشخص.'
              : `يظهر ${entities.length} من ${index.entities.length}${scope.leftOut ? ` (الحد ${MAX_MAP_PEOPLE} على الخريطة)` : ''}`}
          </p>
        )}
      </div>

      {/* Unified Spatial Canvas */}
      <div
        ref={viewportRef}
        onPointerDownCapture={handleFingerDown}
        onPointerDown={handlePointerDownCanvas}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`relative flex-1 min-h-[70vh] lg:min-h-0 overflow-hidden touch-none dotted-canvas select-none ${
          isPanning ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        dir="ltr"
      >
        <div
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            transformOrigin: '0 0',
            transition:
              isPanning || dragState
                ? 'none'
                : 'transform 520ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
          className="absolute inset-0 will-change-transform"
        >
          {/* Generation Bands (Tree mode only) */}
          {layoutMode === 'tree' && (
            <div className="pointer-events-none">
              {unified.generationLevels.map((band, idx) => (
                <div
                  key={band.depth}
                  style={{
                    position: 'absolute',
                    left: unified.bounds.minX - 42,
                    top: band.y,
                    width: Math.max(980, unified.bounds.maxX - unified.bounds.minX + 76),
                    height: 214,
                  }}
                  className={`rounded-2xl border ${
                    idx % 2 === 0
                      ? 'bg-[#0f1f3d]/[0.025] border-slate-200/70'
                      : 'bg-white/50 border-slate-200/50'
                  }`}
                >
                  <span
                    dir="rtl"
                    style={{ fontFamily: 'Cairo, sans-serif' }}
                    className="absolute top-2.5 right-4 text-[11px] font-bold text-slate-400"
                  >
                    {band.label}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Crisp Orthogonal SVG Connector Layer */}
          <svg
            width="3400"
            height="2400"
            className="absolute top-0 left-0 pointer-events-none overflow-visible"
          >
            <defs>
              {[
                ['arrow-gold', '#b48a3e'],
                ['arrow-rose', '#be123c'],
                ['arrow-amber', '#b45309'],
                ['arrow-teal', '#0f766e'],
                ['arrow-blue', '#1e40af'],
                ['arrow-slate', '#334155'],
              ].map(([id, color]) => (
                <marker
                  key={id}
                  id={id}
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="6.5"
                  markerHeight="6.5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill={color} />
                </marker>
              ))}
            </defs>

            {/* Free Network Graph View: Direct Curved Labeled Edges */}
            {layoutMode === 'graph' &&
              relations.map((edge, idx) => {
                const s = nodePositions.get(edge.sourceId);
                const t = nodePositions.get(edge.targetId);
                if (!s || !t) return null;
                const kind = classifyEdge(edge, entityMap);
                const active = isEdgeActive(edge.sourceId, edge.targetId);
                const dimmed = Boolean(focusId && !active);
                const st = getEdgeStyle(edge, kind, active);

                const sx = s.x;
                const sy = s.y + AVATAR_CENTER_Y;
                const tx = t.x;
                const ty = t.y + AVATAR_CENTER_Y;
                const mx = (sx + tx) / 2;
                const my = (sy + ty) / 2;
                const dx = tx - sx;
                const dy = ty - sy;
                const len = Math.max(1, Math.hypot(dx, dy));
                const nx = -dy / len;
                const ny = dx / len;
                const curve = (idx % 2 === 0 ? 1 : -1) * Math.min(34, len * 0.08);
                const cx = mx + nx * curve;
                const cy = my + ny * curve;

                return (
                  <g key={edge.id} opacity={dimmed ? 0.14 : 1} style={{ transition: 'opacity 200ms' }}>
                    <path
                      d={`M ${sx} ${sy} Q ${cx} ${cy}, ${tx} ${ty}`}
                      fill="none"
                      stroke={st.stroke}
                      strokeWidth={active ? st.width + 0.8 : st.width}
                      strokeDasharray={st.dash}
                      strokeLinecap="round"
                      markerEnd={st.markerEnd}
                      markerStart={st.markerStart}
                    />
                    {(lod === 'detail' || active) &&
                      renderLabelBox(cx, cy, edge.label, st.bg, st.stroke, st.text, active)}
                  </g>
                );
              })}

            {/* 1. Marriage double-gold horizontal lines (Tree mode) */}
            {layoutMode === 'tree' &&
              showFamily &&
              unified.spouseEdges.map((edge) => {
                const pA = nodePositions.get(edge.aId);
                const pB = nodePositions.get(edge.bId);
                if (!pA || !pB) return null;
                const left = pA.x < pB.x ? pA : pB;
                const right = pA.x < pB.x ? pB : pA;
                const y = (left.y + right.y) / 2 + AVATAR_CENTER_Y;
                const x1 = left.x + 50;
                const x2 = right.x - 50;
                const midX = (x1 + x2) / 2;
                const active = isEdgeActive(edge.aId, edge.bId);
                const dimmed = Boolean(focusId && !active);

                return (
                  <g key={edge.id} opacity={dimmed ? 0.16 : 1} style={{ transition: 'opacity 200ms' }}>
                    <line x1={x1} y1={y - 2} x2={x2} y2={y - 2} stroke="#b48a3e" strokeWidth={active ? 2.8 : 2} />
                    <line x1={x1} y1={y + 2} x2={x2} y2={y + 2} stroke="#d4bc8e" strokeWidth={active ? 2.2 : 1.6} />
                    {lod === 'detail' &&
                      renderLabelBox(midX, y, 'زوجان', '#fffbf2', '#b48a3e', '#8c6724', active)}
                  </g>
                );
              })}

            {/* 2. Parents -> Children -> Grandchildren exact orthogonal trunks (Tree mode) */}
            {layoutMode === 'tree' &&
              showFamily &&
              unified.familyStems.map((stem, idx) => {
                const validChildren = [...stem.childNodes, ...stem.marriedChildren]
                  .map((ch) => {
                    const live = nodePositions.get(ch.id);
                    return live ? { ...ch, x: live.x, topY: live.y } : null;
                  })
                  .filter((x): x is NonNullable<typeof x> => Boolean(x));

                if (validChildren.length === 0) return null;

                const minChildX = Math.min(...validChildren.map((c) => c.x));
                const maxChildX = Math.max(...validChildren.map((c) => c.x));
                const minChildTopY = Math.min(...validChildren.map((c) => c.topY));
                // Higher when it crosses to another branch, so that it does not run into that branch's line.
                const busY = Math.round(minChildTopY - (stem.marriedChildren.length > 0 ? 62 : 46));

                const anyActive = validChildren.some((c) =>
                  stem.parentIds.some((pid) => isEdgeActive(pid, c.id))
                );
                const dimmed = Boolean(focusId && !anyActive);
                const stroke = anyActive ? '#b48a3e' : '#0f1f3d';

                return (
                  <g key={`stem-${idx}`} opacity={dimmed ? 0.16 : 1} style={{ transition: 'opacity 200ms' }}>
                    <path
                      d={`M ${stem.stemX} ${stem.stemStartY} L ${stem.stemX} ${busY}`}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={anyActive ? 3 : 2.3}
                      strokeLinecap="round"
                    />
                    <circle cx={stem.stemX} cy={busY} r={4} fill={stroke} />
                    <path
                      d={`M ${Math.min(stem.stemX, minChildX)} ${busY} L ${Math.max(stem.stemX, maxChildX)} ${busY}`}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={anyActive ? 3 : 2.3}
                      strokeLinecap="round"
                    />
                    {validChildren.map((c) => {
                      const childActive = stem.parentIds.some((pid) => isEdgeActive(pid, c.id));
                      return (
                        <g key={`drop-${c.id}`}>
                          <path
                            d={`M ${c.x} ${busY} L ${c.x} ${c.topY - 4}`}
                            fill="none"
                            stroke={childActive ? '#b48a3e' : stroke}
                            strokeWidth={childActive ? 3 : 2.3}
                            strokeLinecap="round"
                          />
                          <circle cx={c.x} cy={c.topY - 4} r={3.6} fill="#b48a3e" stroke="#ffffff" strokeWidth={1.2} />
                        </g>
                      );
                    })}
                  </g>
                );
              })}

            {/* 3. Precision-Routed Color-Coded Relationship Network Connections (Tree mode) */}
            {layoutMode === 'tree' && showNetwork && unified.networkEdges.map((edge) => renderNetworkEdge(edge))}
          </svg>

          {/* Entity Nodes Layer */}
          {visibleEntities.map((entity) => {
            const pos = nodePositions.get(entity.core.id);
            if (!pos) return null;
            const statusMeta = STATUS_META[entity.core.status] || STATUS_META.active;
            const isSlideFocus = presenting
              ? currentSlide?.core.id === entity.core.id
              : centered && entity.core.id === centerId;
            const kin = scope.kin.get(entity.core.id);
            const hiddenLinks = scope.hidden.get(entity.core.id) ?? 0;
            const isExternal = !unified.familyIds.has(entity.core.id);
            const dimmed = Boolean(connectedToFocus && !connectedToFocus.has(entity.core.id));

            return (
              <div
                key={entity.core.id}
                data-node-card
                role="button"
                tabIndex={0}
                aria-label={`${entity.core.name} — ${entity.core.roleLabel}`}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' && e.key !== ' ') return;
                  e.preventDefault();
                  onSelectEntity(entity.core.id);
                }}
                onFocus={() => setHoveredId(entity.core.id)}
                onBlur={() => setHoveredId(null)}
                dir="rtl"
                style={{
                  position: 'absolute',
                  left: pos.x - NODE_WIDTH / 2,
                  top: pos.y,
                  width: NODE_WIDTH,
                  opacity: dimmed ? 0.28 : 1,
                  transition: dragState?.id === entity.core.id ? 'none' : 'opacity 200ms',
                }}
                onMouseEnter={() => {
                  if (!presenting && !isPanning && !dragState) setHoveredId(entity.core.id);
                }}
                onMouseLeave={() => setHoveredId(null)}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  movedRef.current = false;
                  setDragState({
                    id: entity.core.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    originX: pos.x,
                    originY: pos.y,
                    pos,
                  });
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!movedRef.current) {
                    onSelectEntity(entity.core.id);
                  }
                }}
                className="group flex flex-col items-center text-center cursor-pointer"
              >
                <div className={`p-1 transition-transform duration-150 group-hover:scale-105 ${isSlideFocus ? 'scale-108' : ''}`}>
                  <Avatar
                    core={entity.core}
                    size={lod === 'minimal' ? 'md' : 'lg'}
                    shape={entity.core.type === 'company' ? 'rounded-square' : 'circle'}
                    showRing={true}
                    className={
                      isSlideFocus
                        ? 'shadow-xl ring-[#b48a3e] ring-4'
                        : 'shadow-md group-hover:shadow-lg'
                    }
                  />
                </div>

                <div
                  className={`mt-2 px-2.5 py-1.5 rounded-xl backdrop-blur-sm border shadow-sm w-full transition-colors ${
                    isExternal
                      ? 'bg-slate-50/96 border-dashed border-slate-400 group-hover:border-[#b48a3e]'
                      : 'bg-white/96 border-slate-200 group-hover:border-[#b48a3e]'
                  }`}
                >
                  <div className="text-xs font-bold text-[#0f1f3d] leading-snug line-clamp-2 group-hover:text-[#9a732f] transition-colors">
                    {entity.core.name}
                  </div>
                  {lod !== 'minimal' && (
                    <>
                      <div className="text-[10.5px] text-slate-600 mt-0.5 truncate">
                        {entity.core.roleLabel}
                      </div>
                      <div className={`text-[10px] font-semibold mt-0.5 ${statusMeta.textClass}`}>
                        {statusMeta.label}
                        {kin && <span className="text-[#7c5819]"> · {KIN_GROUPS.find((g) => g.id === kin)?.one}</span>}
                        {isExternal && !view.kin && <span className="text-slate-500"> · علاقة خارجية</span>}
                      </div>
                    </>
                  )}
                </div>
                {centered && entity.core.id !== centerId && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setHoveredId(null);
                      setCenter(entity.core.id);
                    }}
                    title="اجعله مركز الخريطة"
                    aria-label={`اجعل ${entity.core.name} مركز الخريطة${hiddenLinks ? `، ${hiddenLinks} رابط غير ظاهر` : ''}`}
                    className="absolute top-0 end-6 flex items-center gap-1 px-1.5 py-1 rounded-md bg-white border border-[#b48a3e]/60 text-[11px] font-bold text-[#7c5819] tabular-nums shadow-sm hover:bg-[#f6eedd]"
                  >
                    <Crosshair size={12} />
                    {hiddenLinks > 0 && `+${hiddenLinks}`}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Crisp Color-Coded Legend */}
        <div
          dir="rtl"
          className="hidden md:flex items-center gap-3.5 px-3.5 py-2 rounded-lg bg-white/95 backdrop-blur-sm border border-slate-200 shadow-sm text-[11px] text-slate-700 font-medium absolute bottom-4 left-4 z-10 pointer-events-none"
        >
          <span className="flex items-center gap-1.5">
            <span className="w-4 h-[2.5px] bg-[#0f1f3d] inline-block" />
            نسب مباشر
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-4 h-[4px] border-t border-b border-[#b48a3e] inline-block" />
            زواج
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-4 h-0.5 border-t-2 border-dashed border-[#be123c] inline-block" />
            خلاف
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-4 h-0.5 border-t-2 border-dashed border-[#b45309] inline-block" />
            غير مؤكد
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-4 h-[2px] bg-[#1e40af] inline-block" />
            شراكة / شركة
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-4 h-[2px] bg-[#0f766e] inline-block" />
            مرجع / مستند
          </span>
        </div>

        {/* Zoom Controls */}
        <div
          dir="ltr"
          className="flex items-center gap-1 p-1.5 rounded-xl bg-white/95 backdrop-blur-sm border border-slate-200 shadow-sm absolute bottom-4 right-4 z-10"
        >
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.34, Number((z - 0.14).toFixed(2))))}
            aria-label="تصغير"
            className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          >
            <ZoomOut size={16} />
          </button>
          <span className="px-2 text-xs font-mono tabular-nums text-slate-700 min-w-[46px] text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.1, Number((z + 0.14).toFixed(2))))}
            aria-label="تكبير"
            className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          >
            <ZoomIn size={16} />
          </button>
          <div className="w-px h-5 bg-slate-200 mx-0.5" />
          <button
            type="button"
            onClick={fitToScreen}
            title="ملاءمة الشاشة"
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100"
            dir="rtl"
          >
            <Maximize2 size={14} />
            ملاءمة
          </button>
        </div>

        {/* Presentation Mode Floating Card */}
        {presenting && currentSlide && (
          <div
            dir="rtl"
            className="absolute top-4 left-1/2 -translate-x-1/2 z-20 bg-white/96 backdrop-blur-md border border-[#b48a3e]/40 shadow-xl rounded-2xl px-5 py-3.5 max-w-lg w-[calc(100%-32px)] flex items-center justify-between gap-4"
          >
            <button
              type="button"
              onClick={() => setSlideIndex((i) => (i - 1 + slides.length) % slides.length)}
              aria-label="الشريحة السابقة"
              className="p-2 rounded-lg border border-slate-200 hover:bg-slate-100 text-[#0f1f3d] shrink-0"
            >
              <ChevronRight size={18} />
            </button>

            <div className="min-w-0 flex-1 text-center">
              <div className="text-[11px] font-semibold text-[#9a732f] tabular-nums">
                شريحة {slideIndex + 1} من {slides.length}
              </div>
              <div className="text-sm font-bold text-[#0f1f3d] truncate mt-0.5">
                {currentSlide.core.name}
              </div>
              <p className="text-xs text-slate-600 line-clamp-2 mt-0.5">
                {currentSlide.slideSummary || currentSlide.core.roleLabel}
              </p>
              <button
                type="button"
                onClick={() => onSelectEntity(currentSlide.core.id)}
                className="text-[11px] font-semibold text-[#0f1f3d] underline decoration-[#b48a3e] mt-1.5 hover:text-[#9a732f]"
              >
                فتح التفاصيل الكاملة
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setSlideIndex((i) => (i + 1) % slides.length)}
                aria-label="الشريحة التالية"
                className="p-2 rounded-lg border border-slate-200 hover:bg-slate-100 text-[#0f1f3d]"
              >
                <ChevronLeft size={18} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setPresenting(false);
                  fitToScreen();
                }}
                aria-label="إغلاق العرض"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100"
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
