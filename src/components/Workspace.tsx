import { useState, useEffect, useCallback, useMemo } from 'react';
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
import { EMPTY_STATE, INITIAL_STATE } from '../data/seed';
import { VaultSession, SaveStatus } from '../utils/session';
import { applyModification, auditEntry } from '../utils/requests';
import { pickFields } from '../utils/fields';
import { generateId } from '../utils/text';
import { discoverAllLinks, materializeAutoLinks } from '../utils/autoLinker';
import { GlobalSearch } from './GlobalSearch';
import { DashboardView } from './DashboardView';
import { RelationshipMap } from './RelationshipMap';
import { EntitiesView } from './EntitiesView';
import { CasesView } from './CasesView';
import { ImportDatabaseView } from './ImportDatabaseView';
import { ArchiveVaultView } from './ArchiveVaultView';
import { SearchHistoryView } from './SearchHistoryView';
import { SettingsView } from './SettingsView';
import { FocusDetailView } from './FocusDetailView';
import { EntityModal, RelationModal, CaseModal } from './Modals';
import { InheritanceModal } from './InheritanceModal';
import { ConfirmDialog } from './Dialog';
import { ApprovalsView } from './ApprovalsView';
import { OnboardingWizard } from './OnboardingWizard';
import { BigDbSearchView } from './BigDbSearchView';

const ADMIN = 'المدير (Admin)';

const withAudit = (state: AppState, action: string, details: string): AppState => ({
  ...state,
  auditLog: [auditEntry(ADMIN, action, details), ...state.auditLog],
});

interface WorkspaceProps {
  session: VaultSession;
  initialState: AppState;
  notice?: string;
  onLocked: () => void;
}

/** Everything the admin sees. Mounted only while unlocked, so locking drops the data from memory. */
export function Workspace({ session, initialState, notice, onLocked }: WorkspaceProps) {
  const [state, setState] = useState<AppState>(initialState);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const [confirmLockUnsaved, setConfirmLockUnsaved] = useState(false);
  const [deletingEntity, setDeletingEntity] = useState<Entity | null>(null);
  const [activeView, setActiveView] = useState<AppView>('map');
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
  const [inheritanceEntity, setInheritanceEntity] = useState<Entity | null>(null);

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

  const activePreset: WorkspacePreset = state.customPreset;

  const activeDomain: WorkspaceDomain = 'default';

  const domainEntities = useMemo(
    () => state.entities.filter((e) => (e.domain || 'default') === activeDomain),
    [state.entities, activeDomain]
  );
  const domainRelations = useMemo(
    () => state.relations.filter((r) => (r.domain || 'default') === activeDomain),
    [state.relations, activeDomain]
  );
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
    () => (focusEntityId ? state.entities.find((e) => e.core.id === focusEntityId) || null : null),
    [focusEntityId, state.entities]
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
      withAudit(
        {
          ...prev,
          entities: prev.entities.filter((e) => e.core.id !== id),
          relations: prev.relations.filter((r) => r.sourceId !== id && r.targetId !== id),
          cases: prev.cases.map((c) => ({
            ...c,
            entityIds: c.entityIds.filter((eid) => eid !== id),
          })),
        },
        'حذف كيان',
        `تم حذف «${name}» وروابطه.`
      )
    );
    setDeletingEntity(null);
    showToast('تم حذف الكيان وروابطه.');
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

  const handleAutoLinkAll = useCallback(
    (newEdges: RelationEdge[]) => {
      if (newEdges.length === 0) {
        showToast('لا توجد روابط جديدة غير مربوطة.');
        return;
      }
      setState((prev) => ({
        ...prev,
        relations: [...prev.relations, ...newEdges],
      }));
      showToast(`تم اكتشاف وتثبيت ${newEdges.length} رابط تلقائي جديد عبر جميع حقول القاعدة.`);
    },
    [showToast]
  );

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

  const navItems: Array<{
    id: AppView;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }> = [
    { id: 'dashboard', label: 'لوحة التحكم', icon: LayoutDashboard },
    { id: 'map', label: activePreset.labels.map, icon: Network },
    { id: 'cases', label: activePreset.labels.cases, icon: FolderOpen },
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
          <div className="text-[11px] text-[#c8a256] mt-0.5">إدارة القضايا وشبكات العلاقات</div>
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
      <div className="flex-1 min-w-0 flex flex-col">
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
              entities={domainEntities}
              cases={domainCases}
              archivedSnapshots={domainSnapshots}
              searchHistory={state.searchHistory}
              preset={activePreset}
              onRecordSearch={handleRecordSearch}
              onSelectEntity={(id) => {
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
              entities={domainEntities}
              relations={domainRelations}
              preset={activePreset}
              onSelectEntity={(id) => {
                setFocusSnapshotContext(null);
                setFocusEntityId(id);
              }}
              onUpdateNodePos={handleUpdateNodePos}
              onResetNodePos={handleResetNodePos}
              onOpenAddEntity={() => setEditingEntity(null)}
              onOpenAddRelation={(sourceId) => setRelationModalSourceId(sourceId || '')}
              onAutoLinkAll={handleAutoLinkAll}
            />
          )}

          {activeView === 'cases' && (
            <CasesView
              cases={domainCases}
              entities={domainEntities}
              preset={activePreset}
              selectedCaseId={selectedCaseId}
              onSelectCaseId={setSelectedCaseId}
              onAddCase={() => setEditingCase(null)}
              onEditCase={(c) => setEditingCase(c)}
              onArchiveCase={handleArchiveCase}
              onAddTimelineEvent={handleAddTimelineEvent}
              onSelectEntity={(id) => {
                setFocusSnapshotContext(null);
                setFocusEntityId(id);
              }}
            />
          )}

          {activeView === 'entities' && (
            <EntitiesView
              entities={domainEntities}
              relations={domainRelations}
              preset={activePreset}
              onSelectEntity={(id) => {
                setFocusSnapshotContext(null);
                setFocusEntityId(id);
              }}
              onAddEntity={() => setEditingEntity(null)}
              onEditEntity={(ent) => setEditingEntity(ent)}
              onDeleteEntity={setDeletingEntity}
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
              entities={domainEntities}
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
              onCommitImport={(updatedDomainEntities, summary) => {
                const stamped = updatedDomainEntities.map((e) => ({
                  ...e,
                  domain: e.domain || activeDomain,
                }));
                const discoveredNew = materializeAutoLinks(
                  discoverAllLinks(stamped, domainRelations, activePreset),
                  domainRelations,
                  'new_pairs'
                ).length;
                setState((prev) => {
                  const otherDomain = prev.entities.filter((e) => (e.domain || 'default') !== activeDomain);
                  return {
                    ...prev,
                    entities: [...otherDomain, ...stamped],
                  };
                });
                showToast(
                  discoveredNew > 0
                    ? `${summary} — اكتُشف ${discoveredNew} رابط تلقائي جاهز في الخريطة.`
                    : summary
                );
              }}
            />
          )}

          {activeView === 'archive' && (
            <ArchiveVaultView
              snapshots={domainSnapshots}
              preset={activePreset}
              selectedSnapshotId={selectedSnapshotId}
              onSelectSnapshotId={setSelectedSnapshotId}
              onReopenCase={handleReopenCase}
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
              onAudit={(action, details) => setState((prev) => withAudit(prev, action, details))}
              demoState={INITIAL_STATE}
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
          allEntities={domainEntities}
          relations={domainRelations}
          cases={domainCases}
          archivedSnapshots={domainSnapshots}
          preset={activePreset}
          onClose={() => setFocusEntityId(null)}
          onEdit={(ent) => setEditingEntity(ent)}
          onAddConnection={(sourceId) => setRelationModalSourceId(sourceId)}
          onOpenInheritance={(ent) => setInheritanceEntity(ent)}
          onJumpToEntity={(id) => setFocusEntityId(id)}
          onOpenCase={(caseId) => {
            setFocusEntityId(null);
            setSelectedCaseId(caseId);
            setActiveView('cases');
          }}
          onPinAutoLink={handlePinAutoLink}
        />
      )}

      {focusSnapshotContext && (
        <FocusDetailView
          entity={focusSnapshotContext.entity}
          allEntities={focusSnapshotContext.snapshot.entitiesSnapshot}
          relations={focusSnapshotContext.snapshot.relationsSnapshot}
          cases={[focusSnapshotContext.snapshot.caseData]}
          archivedSnapshots={[focusSnapshotContext.snapshot]}
          preset={activePreset}
          isArchivedSnapshotView={true}
          onClose={() => setFocusSnapshotContext(null)}
          onEdit={() => {}}
          onAddConnection={() => {}}
          onOpenInheritance={() => {}}
          onJumpToEntity={(id) => {
            const target = focusSnapshotContext.snapshot.entitiesSnapshot.find((e) => e.core.id === id);
            if (target) {
              setFocusSnapshotContext({ entity: target, snapshot: focusSnapshotContext.snapshot });
            }
          }}
        />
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
          entities={domainEntities}
          preset={activePreset}
          onSave={handleSaveCase}
          onClose={() => setEditingCase(undefined)}
        />
      )}

      {relationModalSourceId !== undefined && (
        <RelationModal
          entities={domainEntities}
          cases={domainCases}
          preset={activePreset}
          initialSourceId={relationModalSourceId || undefined}
          onSave={handleSaveRelation}
          onClose={() => setRelationModalSourceId(undefined)}
        />
      )}

      {inheritanceEntity && (
        <InheritanceModal
          personName={inheritanceEntity.core.name}
          onClose={() => setInheritanceEntity(null)}
        />
      )}

      {deletingEntity && (
        <ConfirmDialog
          title={`حذف «${deletingEntity.core.name}»؟`}
          message="سيُحذف الكيان وكل روابطه وسجلاته المستوردة، ويُزال من القضايا الجارية. لا يمكن التراجع عن الحذف. لقطات الأرشيف لا تتأثر."
          confirmLabel="حذف نهائي"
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
  );
}
