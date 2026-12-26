import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  LayoutDashboard,
  Network,
  FolderOpen,
  Users,
  Database,
  Archive,
  Clock,
  Settings,
  Sliders,
  Menu,
  X,
  ClipboardCheck,
  Lock,
  Moon,
  Sun,
  HardDrive,
  Undo2,
} from 'lucide-react';
import {
  AppState,
  AppView,
  Entity,
  CaseFile,
  RelationEdge,
  TimelineEvent,
  WorkspaceDomain,
  ArchivedSnapshot,
  WorkspacePreset,
  BigSearchHit,
} from '../types/schema';
import { EMPTY_STATE } from '../data/seed';
import { VaultSession, SaveStatus } from '../utils/session';
import { applyModification, auditEntry } from '../utils/requests';
import { pickFields } from '../utils/fields';
import { generateId } from '../utils/text';
import { mergeEntities, restoreEntity, trashEntity } from '../utils/people';
import { dueCases, needsBackup } from '../utils/reminders';
import { useIdleLock } from '../utils/useIdleLock';
import { discoverNewLinks } from '../utils/autoLinker';
import { createIndexer, Indexer } from '../utils/peopleIndex';
import { buildFamilyLinks, FamilyLinks } from '../utils/family';
import {
  buildLargeStore,
  BuildProgress,
  deleteLargeStore,
  isLargeId,
  LargePeople,
  LargeStoreInfo,
  listLargeStores,
  openLargePeople,
} from '../utils/largeStore';
import { LargePeopleAccess, LargePeopleContext } from '../utils/useLargePeople';
import { GlobalSearch } from './GlobalSearch';
import { DashboardView } from './DashboardView';
import { AUTO_DISCOVER_MAX, MapView, RelationshipMap } from './RelationshipMap';
import { EntitiesView } from './EntitiesView';
import { CasesView } from './CasesView';
import { ImportDatabaseView } from './ImportDatabaseView';
import { ArchiveVaultView } from './ArchiveVaultView';
import { SearchHistoryView } from './SearchHistoryView';
import { SettingsView } from './SettingsView';
import { FocusDetailView } from './FocusDetailView';
import { EntityModal, RelationModal, CaseModal } from './Modals';
import { ConfirmDialog, Dialog } from './Dialog';
import { MergeDialog, PathDialog } from './PeopleDialogs';
import { TrashDialog } from './TrashDialog';
import { CaseReport } from './CaseReport';
import { ApprovalsView } from './ApprovalsView';
import { OnboardingWizard } from './OnboardingWizard';
import { BigDbSearchView } from './BigDbSearchView';

const ADMIN = 'المدير (Admin)';

/** What "undo" puts back. The audit log and reference numbers only ever move forward. */
const UNDO_KEYS = [
  'customPreset',
  'entities',
  'relations',
  'cases',
  'archivedSnapshots',
  'trash',
  'pendingEntries',
  'modificationRequests',
] as const;
const MAX_UNDO = 20;

const withAudit = (state: AppState, action: string, details: string): AppState => ({
  ...state,
  auditLog: [auditEntry(ADMIN, action, details), ...state.auditLog],
});

interface WorkspaceProps {
  session: VaultSession;
  initialState: AppState;
  indexer: Indexer;
  notice?: string;
  onLocked: () => void;
}

/** Gives back the same list when nothing is left out, so that a large one is not read again. */
function inDomain<T extends { domain?: WorkspaceDomain }>(items: T[], domain: WorkspaceDomain): T[] {
  const belongs = (item: T) => (item.domain || 'default') === domain;
  return items.every(belongs) ? items : items.filter(belongs);
}

function familySummary({ children, marriages, unresolved }: FamilyLinks): string {
  const missing = unresolved > 0 ? ` بقي ${unresolved} شخص بلا والدين: الاسم غير موجود أو يحمله أكثر من شخص.` : '';
  return `شجرة العائلة: رُبط ${children} ابن أو ابنة بالوالدين، و${marriages} زواج.${missing}`;
}

/** Everything the admin sees. Mounted only while unlocked, so locking drops the data from memory. */
export function Workspace({ session, initialState, indexer, notice, onLocked }: WorkspaceProps) {
  const [state, setState] = useState<AppState>(initialState);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const [confirmLockUnsaved, setConfirmLockUnsaved] = useState(false);
  const [deletingEntity, setDeletingEntity] = useState<Entity | null>(null);
  const [activeView, setActiveView] = useState<AppView>('map');
  const [mapView, setMapView] = useState<MapView>({ trail: [], kin: null });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [publishingPendingId, setPublishingPendingId] = useState<string | null>(null);
  const [showSetupWizard, setShowSetupWizard] = useState(false);

  // Focus Detail Mode state (can show live entity OR frozen entity inside an archived snapshot)
  const [focusEntityId, setFocusEntityId] = useState<string | null>(null);
  const [focusSnapshotContext, setFocusSnapshotContext] = useState<{
    entity: Entity;
    snapshot: ArchivedSnapshot;
  } | null>(null);

  // Active selections
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string | null>(null);
  const [externalSearchQuery, setExternalSearchQuery] = useState<string | undefined>(undefined);

  // Modals
  const [editingEntity, setEditingEntity] = useState<Entity | null | undefined>(undefined);
  const [editingCase, setEditingCase] = useState<CaseFile | null | undefined>(undefined);
  const [relationModalSourceId, setRelationModalSourceId] = useState<string | null | undefined>(undefined);
  const [showMerge, setShowMerge] = useState(false);
  const [showPath, setShowPath] = useState(false);
  const [showTrash, setShowTrash] = useState(false);
  const [report, setReport] = useState<{ caseId: string } | { snapshotId: string } | null>(null);
  const [hideDueAlert, setHideDueAlert] = useState(false);
  const [hideBackupAlert, setHideBackupAlert] = useState(false);

  // Toast feedback
  const [toast, setToast] = useState<string | null>(notice ?? null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  useEffect(() => {
    session.onStatus = setSaveStatus;
    return () => {
      session.onStatus = () => {};
    };
  }, [session]);

  // Each change of the data is one step back, kept in memory until the workspace is locked.
  const [undoStack, setUndoStack] = useState<AppState[]>([]);
  const lastState = useRef(state);
  const undoing = useRef(false);
  useEffect(() => {
    const before = lastState.current;
    lastState.current = state;
    if (undoing.current) {
      undoing.current = false;
      return;
    }
    if (UNDO_KEYS.some((key) => before[key] !== state[key])) {
      setUndoStack((stack) => [...stack.slice(1 - MAX_UNDO), before]);
    }
  }, [state]);

  const handleUndo = () => {
    const before = undoStack.at(-1);
    if (!before) return;
    undoing.current = true;
    setUndoStack((stack) => stack.slice(0, -1));
    setState((prev) =>
      withAudit(
        { ...prev, ...Object.fromEntries(UNDO_KEYS.map((key) => [key, before[key]])) },
        'تراجع',
        'تم التراجع عن آخر تعديل في البيانات.'
      )
    );
    showToast('تم التراجع عن آخر تعديل.');
  };

  useEffect(() => {
    if (state !== initialState) session.schedule(state);
  }, [state, initialState, session]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void session.flush().catch(() => {});
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (session.hasUnsavedChanges) e.preventDefault();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, [session]);

  // Sync Command-Center Dark Mode class onto document root
  useEffect(() => {
    document.documentElement.classList.toggle('dark', Boolean(state.darkMode));
  }, [state.darkMode]);

  const handleLockApp = useCallback(async () => {
    try {
      await session.flush();
      onLocked();
    } catch {
      setConfirmLockUnsaved(true);
    }
  }, [session, onLocked]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // The key's position, so the shortcut also works on an Arabic keyboard layout.
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyL') {
        e.preventDefault();
        void handleLockApp();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleLockApp]);

  // Databases that are too large for memory. They stay on the disk.
  const [largeStores, setLargeStores] = useState<LargeStoreInfo[]>([]);
  const [unreadableStores, setUnreadableStores] = useState<string[]>([]);
  const [largePeople, setLargePeople] = useState<LargePeople | null>(null);
  const [building, setBuilding] = useState<(BuildProgress & { name: string }) | null>(null);
  const buildAbort = useRef<AbortController | null>(null);
  useEffect(() => () => buildAbort.current?.abort(), []);
  const refreshLargeStores = useCallback(async () => {
    const { stores, unreadable } = await listLargeStores(session.dataKey);
    setLargePeople(await openLargePeople(stores, session.dataKey));
    setLargeStores(stores);
    setUnreadableStores(unreadable);
  }, [session]);
  useEffect(() => {
    refreshLargeStores().catch((err) => showToast(`تعذّر فتح القواعد الكبيرة: ${String(err)}`));
  }, [refreshLargeStores, showToast]);

  const idleWarning = useIdleLock(handleLockApp, building !== null);

  // Paper is white: a report printed in dark mode would come out unreadable.
  useEffect(() => {
    const light = () => document.documentElement.classList.remove('dark');
    const restore = () => document.documentElement.classList.toggle('dark', Boolean(state.darkMode));
    window.addEventListener('beforeprint', light);
    window.addEventListener('afterprint', restore);
    return () => {
      window.removeEventListener('beforeprint', light);
      window.removeEventListener('afterprint', restore);
    };
  }, [state.darkMode]);

  const activePreset: WorkspacePreset = state.customPreset;

  const activeDomain: WorkspaceDomain = 'default';

  const domainEntities = useMemo(
    () => inDomain(state.entities, activeDomain),
    [state.entities, activeDomain]
  );
  const domainRelations = useMemo(
    () => inDomain(state.relations, activeDomain),
    [state.relations, activeDomain]
  );
  const index = useMemo(() => indexer(domainEntities, domainRelations), [indexer, domainEntities, domainRelations]);
  const latestIndex = useRef(index);
  // Search and link discovery are ready before they are first used. After an edit only the changed part is read.
  useEffect(() => {
    latestIndex.current = index;
    const abort = new AbortController();
    const prepare = async () => {
      await index.prepareSearch(abort.signal);
      await index.prepareValues(abort.signal);
    };
    prepare().catch((err) => {
      if (!abort.signal.aborted) throw err;
    });
    return () => abort.abort();
  }, [index]);
  const domainCases = useMemo(
    () => state.cases.filter((c) => (c.domain || 'default') === activeDomain),
    [state.cases, activeDomain]
  );
  const domainSnapshots = useMemo(
    () => state.archivedSnapshots.filter((s) => (s.domain || 'default') === activeDomain),
    [state.archivedSnapshots, activeDomain]
  );

  const scopedState = useMemo<AppState>(
    () => ({
      ...state,
      entities: domainEntities,
      relations: domainRelations,
      cases: domainCases,
      archivedSnapshots: domainSnapshots,
    }),
    [state, domainEntities, domainRelations, domainCases, domainSnapshots]
  );

  const focusEntity = useMemo(
    () => (focusEntityId ? index.get(focusEntityId) ?? null : null),
    [focusEntityId, index]
  );

  const snapshot = focusSnapshotContext?.snapshot;
  const snapshotIndex = useMemo(
    () => (snapshot ? createIndexer()(snapshot.entitiesSnapshot, snapshot.relationsSnapshot) : null),
    [snapshot]
  );

  // Handlers
  const handleCompleteOnboarding = (configuredPreset: WorkspacePreset) => {
    setState((prev) => ({
      ...prev,
      activeMode: 'custom',
      customPreset: configuredPreset,
      onboardingCompleted: true,
    }));
    setShowSetupWizard(false);
    // Nothing to show until the user brings in data.
    if (state.entities.length === 0) setActiveView('import');
    showToast('تم حفظ البيانات الرئيسية والفرعية بنجاح.');
  };

  const handleSaveEntity = (saved: Entity) => {
    if (publishingPendingId) {
      const pend = state.pendingEntries.find((p) => p.id === publishingPendingId);
      setState((prev) =>
        withAudit(
          {
            ...prev,
            entities: [...prev.entities.filter((e) => e.core.id !== saved.core.id), saved],
            pendingEntries: prev.pendingEntries.map((p) =>
              p.id === publishingPendingId ? { ...p, status: 'approved', entity: saved } : p
            ),
          },
          'تعديل ونشر إدخال جديد',
          `تم تعديل واعتماد السجل ${pend?.referenceId || ''} (${saved.core.name}) وإضافته لقاعدة البيانات.`
        )
      );
      setPublishingPendingId(null);
      setEditingEntity(undefined);
      showToast('تم تعديل السجل واعتماده ونشره في قاعدة البيانات.');
      return;
    }

    setState((prev) => {
      const exists = prev.entities.some((e) => e.core.id === saved.core.id);
      const nextEntities = exists
        ? prev.entities.map((e) => (e.core.id === saved.core.id ? saved : e))
        : [...prev.entities, saved];
      return withAudit(
        { ...prev, entities: nextEntities },
        exists ? 'تعديل كيان' : 'إضافة كيان',
        saved.core.name
      );
    });
    setEditingEntity(undefined);
    showToast('تم حفظ بيانات الكيان بنجاح.');
  };

  const handleDeleteEntity = (entity: Entity) => {
    const { id, name } = entity.core;
    setState((prev) =>
      withAudit(trashEntity(prev, id), 'حذف كيان', `نُقل «${name}» وروابطه إلى المحذوفات.`)
    );
    setDeletingEntity(null);
    showToast('نُقل الكيان وروابطه إلى المحذوفات.');
  };

  const handleRestoreEntity = (id: string) => {
    const name = state.trash.find((t) => t.entity.core.id === id)?.entity.core.name;
    setState((prev) => withAudit(restoreEntity(prev, id), 'استعادة كيان محذوف', name ?? id));
    showToast(`تمت استعادة «${name}» وروابطه.`);
  };

  const handlePurgeTrash = (ids: string[]) => {
    setState((prev) =>
      withAudit(
        { ...prev, trash: prev.trash.filter((t) => !ids.includes(t.entity.core.id)) },
        'حذف نهائي',
        `حُذف ${ids.length} سجل نهائياً.`
      )
    );
  };

  const handleMerge = (keepId: string, dropId: string) => {
    const nameOf = (id: string) => index.get(id)?.core.name;
    const details = `دُمج «${nameOf(dropId)}» في «${nameOf(keepId)}».`;
    setState((prev) => withAudit(mergeEntities(prev, keepId, dropId), 'دمج سجلين', details));
    showToast(details);
  };

  const handleUpdateNodePos = useCallback(
    (entityId: string, layout: 'tree' | 'graph', pos: { x: number; y: number }) => {
      setState((prev) => ({
        ...prev,
        entities: prev.entities.map((e) =>
          e.core.id === entityId ? { ...e, pinnedPos: { ...e.pinnedPos, [layout]: pos } } : e
        ),
      }));
    },
    []
  );

  const handleResetNodePos = useCallback((layout: 'tree' | 'graph') => {
    setState((prev) => ({
      ...prev,
      entities: prev.entities.map((e) =>
        e.pinnedPos?.[layout] ? { ...e, pinnedPos: { ...e.pinnedPos, [layout]: undefined } } : e
      ),
    }));
  }, []);

  const handleSaveRelation = (edge: RelationEdge) => {
    setState((prev) => ({ ...prev, relations: [...prev.relations, edge] }));
    setRelationModalSourceId(undefined);
    showToast('تمت إضافة الرابط بنجاح.');
  };

  const handlePinAutoLink = useCallback(
    (edge: RelationEdge) => {
      setState((prev) => ({
        ...prev,
        relations: [...prev.relations, edge],
      }));
      showToast('تم تثبيت الرابط المكتشف على الخريطة.');
    },
    [showToast]
  );

  const handleBuildFamily = async () => {
    const before = latestIndex.current;
    const family = await buildFamilyLinks(before);
    if (latestIndex.current !== before) {
      showToast('تغيّرت البيانات أثناء بناء الشجرة. اضغط الزر مرة أخرى.');
      return;
    }
    if (family.edges.length > 0) setState((prev) => ({ ...prev, relations: [...prev.relations, ...family.edges] }));
    showToast(familySummary(family));
  };

  const handleAutoLinkAll = useCallback(
    (newEdges: RelationEdge[], more: boolean) => {
      if (newEdges.length === 0) {
        showToast('لا توجد روابط جديدة غير مربوطة.');
        return;
      }
      setState((prev) => ({
        ...prev,
        relations: [...prev.relations, ...newEdges],
      }));
      showToast(`تم اكتشاف وتثبيت ${newEdges.length} رابط تلقائي جديد عبر جميع حقول القاعدة.${more ? ' بقيت روابط أخرى: اضغط الزر مرة أخرى.' : ''}`);
    },
    [showToast]
  );

  const handleCommitImport = async (before: readonly Entity[], updated: Entity[], summary: string) => {
    const people = indexer(updated, domainRelations);
    await people.prepare();
    const family = await buildFamilyLinks(people);
    const relations = family.edges.length > 0 ? [...domainRelations, ...family.edges] : domainRelations;
    const next = indexer(updated, relations);
    await next.prepare();
    // On request only when there are very many people: see the button on the map.
    const found = updated.length <= AUTO_DISCOVER_MAX ? (await discoverNewLinks(next, activePreset)).edges.length : 0;
    // Someone edited in the meantime: storing this list would undo that edit.
    if (latestIndex.current.entities !== before || latestIndex.current.relations !== domainRelations) return false;
    setState((prev) => ({
      ...prev,
      entities:
        prev.entities === before
          ? updated
          : [...prev.entities.filter((e) => (e.domain || 'default') !== activeDomain), ...updated],
      relations: family.edges.length > 0 ? [...prev.relations, ...family.edges] : prev.relations,
    }));
    showToast(
      [
        summary,
        (family.edges.length > 0 || family.unresolved > 0) && familySummary(family),
        found > 0 && `اكتُشف ${found} رابط تلقائي جاهز في الخريطة.`,
      ]
        .filter(Boolean)
        .join(' — ')
    );
    return true;
  };

  const handleBuildLarge = async (file: File) => {
    const abort = new AbortController();
    buildAbort.current = abort;
    setBuilding({ name: file.name, part: 0, rows: 0 });
    try {
      const store = await buildLargeStore(
        file,
        session.dataKey,
        (progress) => setBuilding({ name: file.name, ...progress }),
        abort.signal
      );
      await refreshLargeStores();
      setState((prev) => withAudit(prev, 'إضافة قاعدة كبيرة', `أُضيفت «${store.name}» (${store.rows} صف).`));
      showToast(`القاعدة جاهزة: ${store.rows.toLocaleString('en-US')} صف. ابحث عن شخص لعرض عائلته.`);
    } catch (err) {
      showToast(abort.signal.aborted ? 'أُلغي تجهيز القاعدة.' : `تعذّر تجهيز القاعدة: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBuilding(null);
    }
  };

  const handleDeleteLarge = async (store: Pick<LargeStoreInfo, 'id' | 'name' | 'rows'>) => {
    await deleteLargeStore(store.id);
    await refreshLargeStores();
    setState((prev) => withAudit(prev, 'حذف قاعدة كبيرة', `حُذفت «${store.name}» (${store.rows} صف) من هذا الجهاز.`));
  };

  const broughtIn = useRef(new Set<string>());
  const largeAccess = useMemo<LargePeopleAccess>(
    () => ({
      search: async (query, max, signal) => largePeople?.search(query, max, signal) ?? [],
      bring: async (id) => {
        const family = await largePeople?.family(id).catch((err) => {
          showToast(`تعذّرت قراءة القاعدة الكبيرة: ${String(err)}`);
          return null;
        });
        if (!family) return;
        broughtIn.current.add(id);
        const { current } = latestIndex;
        const entities = family.entities.filter((e) => !current.get(e.core.id));
        const relations = family.relations.filter(
          (r) => !current.relationsOf(r.sourceId).some((o) => o.sourceId === r.targetId || o.targetId === r.targetId)
        );
        if (entities.length === 0 && relations.length === 0) return;
        setState((prev) => ({
          ...prev,
          entities: [...prev.entities, ...entities],
          relations: [...prev.relations, ...relations],
        }));
      },
    }),
    [largePeople, showToast]
  );
  // Whoever moves to the centre of the map brings the next relatives with them.
  const mapCenter = mapView.trail.at(-1);
  useEffect(() => {
    if (!mapCenter || !isLargeId(mapCenter) || broughtIn.current.has(mapCenter)) return;
    void largeAccess.bring(mapCenter);
  }, [mapCenter, largeAccess]);

  const handleAttachHitToEntity = useCallback(
    (entityId: string, hit: BigSearchHit) => {
      const recId = generateId('dyn-big');
      setState((prev) => ({
        ...prev,
        entities: prev.entities.map((e) =>
          e.core.id === entityId
            ? {
                ...e,
                dynamicRecords: [
                  {
                    id: recId,
                    sourceName: `${hit.fileName}${hit.subSource ? ` · ${hit.subSource}` : ''} (صف #${hit.rowNumber})`,
                    importedAt: new Date().toISOString(),
                    matchedBy: [hit.matchedColumn],
                    fields: { ...hit.fields },
                  },
                  ...e.dynamicRecords,
                ],
              }
            : e
        ),
      }));
      showToast(`تم إلحاق السجل من ${hit.fileName} بملف الكيان.`);
    },
    [showToast]
  );

  const handleCreateEntityFromHit = useCallback(
    (hit: BigSearchHit) => {
      const picked = pickFields(hit.fields);
      const name = picked.name || hit.fields[hit.matchedColumn] || `سجل ${hit.fileName} #${hit.rowNumber}`;

      const newEntity: Entity = {
        domain: 'default',
        core: {
          id: generateId('ent-big'),
          name,
          type: 'person',
          status: 'active',
          roleLabel: `مستخرج من ${hit.fileName}`,
          preferredLang: 'ar',
          createdAt: new Date().toISOString(),
        },
        identifiers: {
          phones: picked.phone ? [picked.phone] : [],
          nationalId: picked.nationalId,
          email: picked.email,
          address: picked.address,
          motherName: picked.motherName,
          passport: picked.passport,
          birthDate: picked.birthDate,
          code: `#${state.nextRefNumber}`,
        },
        modeFields: {},
        dynamicRecords: [
          {
            id: generateId('dyn-big'),
            sourceName: `${hit.fileName}${hit.subSource ? ` · ${hit.subSource}` : ''} (صف #${hit.rowNumber})`,
            importedAt: new Date().toISOString(),
            matchedBy: [hit.matchedColumn],
            fields: { ...hit.fields },
          },
        ],
        notes: `تم استخراج هذا الكيان من البحث المتدفق في الملف ${hit.relativePath} (صف رقم ${hit.rowNumber}).`,
        attachments: [],
      };

      setState((prev) => ({
        ...prev,
        nextRefNumber: prev.nextRefNumber + 1,
        entities: [...prev.entities, newEntity],
      }));
      setFocusSnapshotContext(null);
      setFocusEntityId(newEntity.core.id);
      showToast(`تم إنشاء كيان جديد «${name}» وفتح وضع التركيز.`);
    },
    [state.nextRefNumber, showToast]
  );

  const handleSaveCase = (saved: CaseFile) => {
    setState((prev) => {
      const exists = prev.cases.some((c) => c.id === saved.id);
      const nextCases = exists
        ? prev.cases.map((c) => (c.id === saved.id ? saved : c))
        : [saved, ...prev.cases];
      return { ...prev, cases: nextCases };
    });
    setSelectedCaseId(saved.id);
    setEditingCase(undefined);
    showToast('تم حفظ الملف بنجاح.');
  };

  const handleAddTimelineEvent = (caseId: string, event: TimelineEvent) => {
    setState((prev) => ({
      ...prev,
      cases: prev.cases.map((c) =>
        c.id === caseId ? { ...c, timeline: [...c.timeline, event] } : c
      ),
    }));
    showToast('تمت إضافة الحدث إلى الخط الزمني.');
  };

  const handleArchiveCase = (caseFile: CaseFile, outcome: string) => {
    const frozenEntities = JSON.parse(
      JSON.stringify(state.entities.filter((e) => caseFile.entityIds.includes(e.core.id)))
    ) as Entity[];
    const frozenRelations = JSON.parse(
      JSON.stringify(
        state.relations.filter(
          (r) => caseFile.entityIds.includes(r.sourceId) && caseFile.entityIds.includes(r.targetId)
        )
      )
    ) as RelationEdge[];
    const archivedCase: CaseFile = {
      ...JSON.parse(JSON.stringify(caseFile)),
      status: 'archived',
      outcome,
    };
    const snapshot: ArchivedSnapshot = {
      domain: caseFile.domain || 'default',
      id: generateId('arch'),
      caseId: caseFile.id,
      archivedAt: new Date().toISOString(),
      outcome,
      caseData: archivedCase,
      entitiesSnapshot: frozenEntities,
      relationsSnapshot: frozenRelations,
    };
    setState((prev) => ({
      ...prev,
      cases: prev.cases.map((c) => (c.id === caseFile.id ? archivedCase : c)),
      archivedSnapshots: [snapshot, ...prev.archivedSnapshots],
    }));
    setSelectedSnapshotId(snapshot.id);
    setActiveView('archive');
    showToast('تمت أرشفة الملف بالكامل داخل خزينة الأرشيف.');
  };

  const handleReopenCase = (snapshotId: string) => {
    const snap = state.archivedSnapshots.find((s) => s.id === snapshotId);
    if (!snap) return;
    // The snapshot stays in the vault: it is the record of how the case was closed.
    setState((prev) => {
      const exists = prev.cases.some((c) => c.id === snap.caseId);
      return withAudit(
        {
          ...prev,
          cases: exists
            ? prev.cases.map((c) => (c.id === snap.caseId ? { ...c, status: 'active' } : c))
            : [{ ...snap.caseData, status: 'active' }, ...prev.cases],
        },
        'إعادة فتح ملف مؤرشف',
        `${snap.caseData.referenceNumber} — ${snap.caseData.title}`
      );
    });
    setSelectedCaseId(snap.caseId);
    setActiveView('cases');
    showToast('تمت إعادة فتح الملف. لقطة الأرشيف محفوظة كما هي.');
  };

  const handleRecordSearch = useCallback((query: string, resultCount: number) => {
    setState((prev) => {
      const existing = prev.searchHistory.find(
        (h) => h.query.toLowerCase() === query.toLowerCase()
      );
      if (existing) {
        return {
          ...prev,
          searchHistory: [
            { ...existing, timestamp: new Date().toISOString(), resultCount },
            ...prev.searchHistory.filter((h) => h.id !== existing.id),
          ],
        };
      }
      return {
        ...prev,
        searchHistory: [
          {
            id: generateId('sh'),
            query,
            timestamp: new Date().toISOString(),
            resultCount,
            pinned: false,
          },
          ...prev.searchHistory.slice(0, 49),
        ],
      };
    });
  }, []);

  // Approval Workflow Handlers
  const handleApproveEntry = (pendingId: string) => {
    const pend = state.pendingEntries.find((p) => p.id === pendingId);
    if (pend?.status !== 'pending') return;
    setState((prev) =>
      withAudit(
        {
          ...prev,
          entities: [
            ...prev.entities.filter((e) => e.core.id !== pend.entity.core.id),
            { ...pend.entity, domain: activeDomain },
          ],
          pendingEntries: prev.pendingEntries.map((p) => (p.id === pendingId ? { ...p, status: 'approved' } : p)),
        },
        'اعتماد ونشر إدخال جديد',
        `تم اعتماد السجل ${pend.referenceId} (${pend.entity.core.name}) ونقله لقاعدة البيانات الرئيسية.`
      )
    );
    showToast(`تم اعتماد ونشر السجل ${pend.referenceId}.`);
  };

  const handleRejectEntry = (pendingId: string) => {
    const pend = state.pendingEntries.find((p) => p.id === pendingId);
    if (!pend) return;
    setState((prev) =>
      withAudit(
        {
          ...prev,
          pendingEntries: prev.pendingEntries.map((p) => (p.id === pendingId ? { ...p, status: 'rejected' } : p)),
        },
        'رفض / حذف إدخال معلق',
        `تم رفض السجل ${pend.referenceId} (${pend.entity.core.name}).`
      )
    );
    showToast(`تم رفض السجل ${pend.referenceId}.`);
  };

  const handleApproveModRequest = (requestId: string) => {
    const req = state.modificationRequests.find((m) => m.id === requestId);
    if (req?.status !== 'pending') return;
    const next = applyModification(state, req);
    if (!next) {
      showToast(`لم يُطبَّق التعديل: الرقم ${req.referenceId} لا يطابق سجلاً واحداً بعينه. الطلب ما زال معلقاً.`);
      return;
    }
    setState(
      withAudit(
        next,
        'اعتماد وتطبيق طلب تعديل',
        `تم تعديل «${req.fieldLabel}» للسجل ${req.referenceId} إلى «${req.requestedValue}».`
      )
    );
    showToast(`تم تطبيق التعديل على السجل ${req.referenceId}.`);
  };

  const handleRejectModRequest = (requestId: string) => {
    const req = state.modificationRequests.find((m) => m.id === requestId);
    if (!req) return;
    setState((prev) =>
      withAudit(
        {
          ...prev,
          modificationRequests: prev.modificationRequests.map((m) =>
            m.id === requestId ? { ...m, status: 'rejected' } : m
          ),
        },
        'رفض طلب تعديل',
        `تم رفض طلب تعديل «${req.fieldLabel}» للسجل ${req.referenceId}.`
      )
    );
    showToast(`تم رفض طلب التعديل للسجل ${req.referenceId}.`);
  };

  /** Replaces all data, but keeps this vault's log and never hands out a used reference number. */
  const handleReplaceState = (next: AppState, action: string, details: string) => {
    setState((prev) =>
      withAudit(
        {
          ...next,
          auditLog: prev.auditLog,
          nextRefNumber: Math.max(prev.nextRefNumber, next.nextRefNumber),
          onboardingCompleted: true,
        },
        action,
        details
      )
    );
    setFocusEntityId(null);
    setFocusSnapshotContext(null);
    setSelectedCaseId(null);
    setSelectedSnapshotId(null);
  };

  const pendingApprovalsCount = useMemo(
    () =>
      state.pendingEntries.filter((p) => p.status === 'pending').length +
      state.modificationRequests.filter((m) => m.status === 'pending').length,
    [state.pendingEntries, state.modificationRequests]
  );

  const due = useMemo(() => dueCases(domainCases), [domainCases]);

  const reportData = useMemo(() => {
    if (!report) return null;
    if ('caseId' in report) {
      const caseFile = domainCases.find((c) => c.id === report.caseId);
      return caseFile ? { caseFile, entities: domainEntities, relations: domainRelations } : null;
    }
    const snap = domainSnapshots.find((s) => s.id === report.snapshotId);
    return snap
      ? {
          caseFile: snap.caseData,
          entities: snap.entitiesSnapshot,
          relations: snap.relationsSnapshot,
          archivedAt: snap.archivedAt,
        }
      : null;
  }, [report, domainCases, domainEntities, domainRelations, domainSnapshots]);
  const closeReport = useCallback(() => setReport(null), []);

  const navItems: Array<{
    id: AppView;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }> = [
    { id: 'dashboard', label: 'لوحة التحكم', icon: LayoutDashboard },
    { id: 'map', label: activePreset.labels.map, icon: Network },
    { id: 'cases', label: activePreset.labels.cases, icon: FolderOpen, badge: due.length },
    { id: 'entities', label: activePreset.labels.entities, icon: Users },
    {
      id: 'approvals',
      label: 'الموافقات وطلبات التعديل',
      icon: ClipboardCheck,
      badge: pendingApprovalsCount,
    },
    { id: 'bigsearch', label: 'قواعد البيانات الضخمة', icon: HardDrive },
    { id: 'import', label: 'استيراد قاعدة بيانات', icon: Database },
    { id: 'archive', label: activePreset.labels.archiveVault, icon: Archive },
    { id: 'history', label: 'سجل البحث', icon: Clock },
    { id: 'settings', label: 'الإعدادات والنسخ', icon: Settings },
  ];

  const handleNavClick = (view: AppView) => {
    setActiveView(view);
    setMobileMenuOpen(false);
  };

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[#0f1f3d] text-slate-100 select-none">
      {/* Brand Header */}
      <div className="px-5 py-5 border-b border-white/10 flex items-center justify-between">
        <div>
          <div className="text-xl font-bold tracking-tight text-white">مِحور</div>
          <div className="text-[11px] text-[#c8a256] mt-0.5">إدارة البيانات وشبكات العلاقات</div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 text-slate-300 hover:text-white"
          aria-label="إغلاق القائمة"
        >
          <X size={18} />
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors text-start ${
                active
                  ? 'bg-white/12 text-white font-semibold'
                  : 'text-slate-300 hover:bg-white/6 hover:text-white'
              }`}
            >
              <Icon size={17} className={active ? 'text-[#c8a256] shrink-0' : 'text-slate-400 shrink-0'} />
              <span className="truncate flex-1">{item.label}</span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span className="px-1.5 py-0.5 text-[10px] font-bold font-mono tabular-nums rounded-md bg-[#b48a3e] text-white shrink-0">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Custom Primary/Secondary Fields Config Button */}
      <div className="p-4 border-t border-white/10">
        <button
          type="button"
          onClick={() => {
            setShowSetupWizard(true);
            setMobileMenuOpen(false);
          }}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-[#b48a3e] hover:bg-[#9a732f] text-white text-xs font-bold transition-colors"
        >
          <Sliders size={14} />
          البيانات الرئيسية والفرعية
        </button>
      </div>
    </div>
  );

  if (!state.onboardingCompleted || showSetupWizard) {
    return (
      <OnboardingWizard
        initialPreset={state.customPreset}
        onComplete={handleCompleteOnboarding}
        onCancel={state.onboardingCompleted ? () => setShowSetupWizard(false) : undefined}
      />
    );
  }

  return (
    <LargePeopleContext.Provider value={largeAccess}>
    <div className="min-h-screen flex bg-[#f8fafc] text-slate-900" dir="rtl">
      {/* Desktop Persistent Sidebar */}
      <aside className="hidden lg:block w-[256px] shrink-0 h-screen sticky top-0 no-print">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="w-[260px] h-full shadow-2xl">{SidebarContent}</div>
          <div
            className="flex-1 bg-slate-950/50"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col print-behind">
        {/* Top Utility Header */}
        <header className="sticky top-0 z-30 h-16 px-4 lg:px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="فتح القائمة"
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <Menu size={20} />
            </button>

            <GlobalSearch
              index={index}
              cases={domainCases}
              archivedSnapshots={domainSnapshots}
              searchHistory={state.searchHistory}
              preset={activePreset}
              onRecordSearch={handleRecordSearch}
              onSelectEntity={async (id) => {
                if (isLargeId(id) && !index.get(id)) await largeAccess.bring(id);
                setFocusSnapshotContext(null);
                setFocusEntityId(id);
              }}
              onSelectCase={(id) => {
                setSelectedCaseId(id);
                setActiveView('cases');
              }}
              onSelectArchive={(id) => {
                setSelectedSnapshotId(id);
                setActiveView('archive');
              }}
              onTogglePinHistory={(id) =>
                setState((prev) => ({
                  ...prev,
                  searchHistory: prev.searchHistory.map((h) =>
                    h.id === id ? { ...h, pinned: !h.pinned } : h
                  ),
                }))
              }
              onOpenFullHistory={() => setActiveView('history')}
              externalQuery={externalSearchQuery}
              onClearExternalQuery={() => setExternalSearchQuery(undefined)}
            />
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="hidden md:flex items-center gap-2 text-xs font-semibold text-slate-600">
              <span className="text-[#9a732f]">{activePreset.shortName}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {domainEntities.length} كيان
              </span>
            </div>
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              title="تراجع عن آخر تعديل"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-[#0f1f3d] disabled:opacity-40"
            >
              <Undo2 size={13} />
              <span className="sr-only sm:not-sr-only">تراجع</span>
            </button>
            <button
              type="button"
              onClick={() => setState((prev) => ({ ...prev, darkMode: !prev.darkMode }))}
              title={state.darkMode ? 'التبديل للوضع النهاري' : 'التبديل للوضع الداكن (غرفة العمليات)'}
              aria-label={state.darkMode ? 'الوضع النهاري' : 'الوضع الداكن'}
              className="p-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[#0f1f3d] transition-colors"
            >
              {state.darkMode ? <Sun size={14} className="text-[#c8a256]" /> : <Moon size={14} />}
            </button>
            <button
              type="button"
              onClick={() => void handleLockApp()}
              title="قفل البرنامج (Ctrl + L)"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-[#0f1f3d] hover:text-white hover:border-[#0f1f3d] text-xs font-semibold text-[#0f1f3d] transition-colors"
            >
              <Lock size={13} />
              <span className="hidden sm:inline">قفل البرنامج</span>
            </button>
          </div>
        </header>

        {saveStatus === 'failed' && (
          <div role="alert" className="px-4 lg:px-6 py-2.5 bg-rose-700 text-white text-xs font-semibold flex flex-wrap items-center gap-3 no-print">
            لم تُحفظ آخر التعديلات على القرص. لا تغلق النافذة. تحقق من المساحة المتاحة أو صدّر نسخة احتياطية من الإعدادات.
            <button
              type="button"
              onClick={() => void session.flush().catch(() => {})}
              className="px-3 py-1 rounded-md bg-white text-rose-800"
            >
              إعادة المحاولة
            </button>
          </div>
        )}

        {due.length > 0 && !hideDueAlert && (
          <Alert
            text={`${due.length} ملف موعده خلال 7 أيام أو فات موعده.`}
            action="عرض المواعيد"
            onAction={() => setActiveView('dashboard')}
            onHide={() => setHideDueAlert(true)}
          />
        )}
        {needsBackup(state) && !hideBackupAlert && (
          <Alert
            text="لم تُصدَّر نسخة احتياطية خلال آخر 7 أيام. مسح بيانات المتصفح يحذف كل شيء."
            action="إلى النسخ الاحتياطي"
            onAction={() => setActiveView('settings')}
            onHide={() => setHideBackupAlert(true)}
          />
        )}

        {/* Active Workspace View */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {activeView === 'dashboard' && (
            <DashboardView
              state={scopedState}
              preset={activePreset}
              pendingApprovalsCount={pendingApprovalsCount}
              onNavigate={setActiveView}
              onSelectEntity={(id) => {
                setFocusSnapshotContext(null);
                setFocusEntityId(id);
              }}
              onOpenAddCase={() => setEditingCase(null)}
            />
          )}

          {activeView === 'map' && (
            <RelationshipMap
              index={index}
              view={mapView}
              onChangeView={setMapView}
              preset={activePreset}
              onSelectEntity={(id) => {
                setFocusSnapshotContext(null);
                setFocusEntityId(id);
              }}
              onUpdateNodePos={handleUpdateNodePos}
              onResetNodePos={handleResetNodePos}
              onOpenAddEntity={() => setEditingEntity(null)}
              onOpenAddRelation={(sourceId) => setRelationModalSourceId(sourceId || '')}
              onOpenPath={() => setShowPath(true)}
              onAutoLinkAll={handleAutoLinkAll}
              onBuildFamily={handleBuildFamily}
            />
          )}

          {activeView === 'cases' && (
            <CasesView
              cases={domainCases}
              index={index}
              preset={activePreset}
              selectedCaseId={selectedCaseId}
              onSelectCaseId={setSelectedCaseId}
              onAddCase={() => setEditingCase(null)}
              onEditCase={(c) => setEditingCase(c)}
              onArchiveCase={handleArchiveCase}
              onOpenReport={(caseId) => setReport({ caseId })}
              onAddTimelineEvent={handleAddTimelineEvent}
              onSelectEntity={(id) => {
                setFocusSnapshotContext(null);
                setFocusEntityId(id);
              }}
            />
          )}

          {activeView === 'entities' && (
            <EntitiesView
              index={index}
              preset={activePreset}
              onSelectEntity={(id) => {
                setFocusSnapshotContext(null);
                setFocusEntityId(id);
              }}
              onAddEntity={() => setEditingEntity(null)}
              onEditEntity={(ent) => setEditingEntity(ent)}
              onDeleteEntity={setDeletingEntity}
              trashCount={state.trash.length}
              onOpenTrash={() => setShowTrash(true)}
              onOpenMerge={() => setShowMerge(true)}
            />
          )}

          {activeView === 'approvals' && (
            <ApprovalsView
              preset={activePreset}
              pendingEntries={state.pendingEntries}
              modificationRequests={state.modificationRequests}
              auditLog={state.auditLog}
              onApproveEntry={handleApproveEntry}
              onEditAndApproveEntry={(pending) => {
                setPublishingPendingId(pending.id);
                setEditingEntity(pending.entity);
              }}
              onRejectEntry={handleRejectEntry}
              onApproveModRequest={handleApproveModRequest}
              onRejectModRequest={handleRejectModRequest}
            />
          )}

          {activeView === 'bigsearch' && (
            <BigDbSearchView
              index={index}
              onAttachHitToEntity={handleAttachHitToEntity}
              onCreateEntityFromHit={handleCreateEntityFromHit}
              onJumpToEntity={(id) => {
                setFocusSnapshotContext(null);
                setFocusEntityId(id);
              }}
              onNotify={showToast}
            />
          )}

          {activeView === 'import' && (
            <ImportDatabaseView
              entities={domainEntities}
              onCommitImport={handleCommitImport}
              largeStores={largeStores}
              unreadableStores={unreadableStores}
              building={building}
              onBuildLarge={(file) => void handleBuildLarge(file)}
              onCancelLarge={() => buildAbort.current?.abort()}
              onDeleteLarge={(store) => void handleDeleteLarge(store)}
            />
          )}

          {activeView === 'archive' && (
            <ArchiveVaultView
              snapshots={domainSnapshots}
              preset={activePreset}
              selectedSnapshotId={selectedSnapshotId}
              onSelectSnapshotId={setSelectedSnapshotId}
              onReopenCase={handleReopenCase}
              onOpenReport={(snapshotId) => setReport({ snapshotId })}
              onViewFrozenEntity={(entity, snapshot) => {
                setFocusEntityId(null);
                setFocusSnapshotContext({ entity, snapshot });
              }}
            />
          )}

          {activeView === 'history' && (
            <SearchHistoryView
              history={state.searchHistory}
              onRerunQuery={(q) => setExternalSearchQuery(q)}
              onTogglePin={(id) =>
                setState((prev) => ({
                  ...prev,
                  searchHistory: prev.searchHistory.map((h) =>
                    h.id === id ? { ...h, pinned: !h.pinned } : h
                  ),
                }))
              }
              onDeleteItem={(id) =>
                setState((prev) => ({
                  ...prev,
                  searchHistory: prev.searchHistory.filter((h) => h.id !== id),
                }))
              }
              onClearAll={() => {
                setState((prev) => ({ ...prev, searchHistory: [] }));
                showToast('تم مسح سجل البحث.');
              }}
            />
          )}

          {activeView === 'settings' && (
            <SettingsView
              state={state}
              session={session}
              onUpdateCustomPreset={(preset) =>
                setState((prev) => ({ ...prev, customPreset: preset, activeMode: 'custom' }))
              }
              onReplaceState={handleReplaceState}
              onExported={(details) =>
                setState((prev) =>
                  withAudit({ ...prev, lastBackupAt: new Date().toISOString() }, 'تصدير نسخة احتياطية', details)
                )
              }
              onAudit={(action, details) => setState((prev) => withAudit(prev, action, details))}
              emptyState={EMPTY_STATE}
              onOpenSetupWizard={() => setShowSetupWizard(true)}
            />
          )}
        </main>
      </div>

      {/* CLEAN LANGUAGE-AWARE FOCUS DETAIL MODE (Covers entire viewport, ZERO background tree visible) */}
      {focusEntity && (
        <FocusDetailView
          entity={focusEntity}
          index={index}
          cases={domainCases}
          archivedSnapshots={domainSnapshots}
          preset={activePreset}
          onClose={() => setFocusEntityId(null)}
          onEdit={(ent) => setEditingEntity(ent)}
          onAddConnection={(sourceId) => setRelationModalSourceId(sourceId)}
          onJumpToEntity={(id) => setFocusEntityId(id)}
          onOpenCase={(caseId) => {
            setFocusEntityId(null);
            setSelectedCaseId(caseId);
            setActiveView('cases');
          }}
          onPinAutoLink={handlePinAutoLink}
        />
      )}

      {focusSnapshotContext && snapshotIndex && (
        <FocusDetailView
          entity={focusSnapshotContext.entity}
          index={snapshotIndex}
          cases={[focusSnapshotContext.snapshot.caseData]}
          archivedSnapshots={[focusSnapshotContext.snapshot]}
          preset={activePreset}
          isArchivedSnapshotView={true}
          onClose={() => setFocusSnapshotContext(null)}
          onEdit={() => {}}
          onAddConnection={() => {}}
          onJumpToEntity={(id) => {
            const target = focusSnapshotContext.snapshot.entitiesSnapshot.find((e) => e.core.id === id);
            if (target) {
              setFocusSnapshotContext({ entity: target, snapshot: focusSnapshotContext.snapshot });
            }
          }}
        />
      )}

      {reportData && <CaseReport {...reportData} preset={activePreset} onClose={closeReport} />}

      {showMerge && (
        <MergeDialog index={index} onMerge={handleMerge} onClose={() => setShowMerge(false)} />
      )}

      {showPath && (
        <PathDialog
          index={index}
          onSelectEntity={(id) => {
            setShowPath(false);
            setFocusSnapshotContext(null);
            setFocusEntityId(id);
          }}
          onClose={() => setShowPath(false)}
        />
      )}

      {showTrash && (
        <TrashDialog
          trash={state.trash}
          onRestore={handleRestoreEntity}
          onPurge={handlePurgeTrash}
          onClose={() => setShowTrash(false)}
        />
      )}

      {idleWarning && (
        <Dialog label="سيُقفل البرنامج" onClose={() => {}} size="max-w-md">
          <p role="alert" className="bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 text-sm font-semibold text-[#0f1f3d]">
            سيُقفل البرنامج خلال دقيقة لعدم النشاط. حرّك الفأرة أو اضغط أي مفتاح للمتابعة.
          </p>
        </Dialog>
      )}

      {/* CRUD Modals */}
      {editingEntity !== undefined && (
        <EntityModal
          entity={editingEntity}
          preset={activePreset}
          onSave={handleSaveEntity}
          onClose={() => {
            setEditingEntity(undefined);
            setPublishingPendingId(null);
          }}
        />
      )}

      {editingCase !== undefined && (
        <CaseModal
          caseFile={editingCase}
          index={index}
          preset={activePreset}
          onSave={handleSaveCase}
          onClose={() => setEditingCase(undefined)}
        />
      )}

      {relationModalSourceId !== undefined && (
        <RelationModal
          index={index}
          cases={domainCases}
          preset={activePreset}
          initialSourceId={relationModalSourceId || undefined}
          onSave={handleSaveRelation}
          onClose={() => setRelationModalSourceId(undefined)}
        />
      )}

      {deletingEntity && (
        <ConfirmDialog
          title={`حذف «${deletingEntity.core.name}»؟`}
          message="سيُنقل الكيان وروابطه وسجلاته المستوردة إلى المحذوفات، ويُزال من الملفات. يمكنك استعادته من «المحذوفات». لقطات الأرشيف لا تتأثر."
          confirmLabel="نقل إلى المحذوفات"
          onConfirm={() => handleDeleteEntity(deletingEntity)}
          onClose={() => setDeletingEntity(null)}
        />
      )}

      {confirmLockUnsaved && (
        <ConfirmDialog
          title="لم تُحفظ آخر التعديلات"
          message="تعذّرت الكتابة على القرص. إذا قفلت البرنامج الآن ستضيع التعديلات التي لم تُحفظ."
          confirmLabel="قفل وفقدان التعديلات"
          onConfirm={onLocked}
          onClose={() => setConfirmLockUnsaved(false)}
        />
      )}

      {/* Subtle Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[80] bg-[#0f1f3d] text-white text-xs font-semibold px-5 py-3 rounded-xl shadow-xl border border-[#b48a3e]/40 max-w-[90vw] text-center no-print"
        >
          {toast}
        </div>
      )}
    </div>
    </LargePeopleContext.Provider>
  );
}

function Alert({ text, action, onAction, onHide }: { text: string; action: string; onAction: () => void; onHide: () => void }) {
  return (
    <div
      role="status"
      className="px-4 lg:px-6 py-2 bg-[#f6eedd] border-b border-[#b48a3e]/40 text-xs font-semibold text-[#5f4517] flex flex-wrap items-center gap-3 no-print"
    >
      {text}
      <button type="button" onClick={onAction} className="underline">
        {action}
      </button>
      <button type="button" onClick={onHide} aria-label={`إخفاء: ${text}`} className="ms-auto p-1">
        <X size={14} />
      </button>
    </div>
  );
}
