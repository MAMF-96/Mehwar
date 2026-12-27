import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ArrowRight,
  ArrowLeft,
  Pencil,
  Link2,
  Printer,
  X,
  FileText,
  Database,
  Globe,
  FolderOpen,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Sparkles,
} from 'lucide-react';
import {
  Entity,
  CaseFile,
  ArchivedSnapshot,
  RelationEdge,
  WorkspacePreset,
} from '../types/schema';
import { STATUS_META, CASE_STATUS_LABELS } from '../data/presets';
import { detectTextDir, formatDateAr, parseEgyptianNationalId, generateId } from '../utils/text';
import { canonicalizeValue, discoverLinksOf } from '../utils/autoLinker';
import { PeopleIndex } from '../utils/peopleIndex';
import { useAsync } from '../utils/useAsync';
import { Avatar } from './Avatar';

interface FocusDetailViewProps {
  entity: Entity;
  /** Everyone, to follow links from this person */
  index: PeopleIndex;
  cases: CaseFile[];
  archivedSnapshots: ArchivedSnapshot[];
  preset: WorkspacePreset;
  /** Imported columns that count as main data */
  mainColumns: string[];
  isArchivedSnapshotView?: boolean;
  onClose: () => void;
  onEdit: (entity: Entity) => void;
  onAddConnection: (sourceId: string) => void;
  onJumpToEntity: (entityId: string) => void;
  onOpenCase?: (caseId: string) => void;
  onPinAutoLink?: (edge: RelationEdge) => void;
}

/** Links shown at first: someone can have many thousands */
const LIST_PAGE = 100;

export function FocusDetailView({
  entity,
  index,
  cases,
  archivedSnapshots,
  preset,
  mainColumns,
  isArchivedSnapshotView = false,
  onClose,
  onEdit,
  onAddConnection,
  onJumpToEntity,
  onOpenCase,
  onPinAutoLink,
}: FocusDetailViewProps) {
  // Determine initial reading direction from entity language
  const autoDir = useMemo<'rtl' | 'ltr'>(() => {
    if (entity.core.preferredLang === 'en') return 'ltr';
    if (entity.core.preferredLang === 'ar') return 'rtl';
    return detectTextDir(`${entity.notes || ''} ${Object.values(entity.modeFields || {}).join(' ')}`);
  }, [entity]);

  const [viewDir, setViewDir] = useState<'rtl' | 'ltr'>(autoDir);
  const [secondaryExpanded, setSecondaryExpanded] = useState(false);

  useEffect(() => {
    setViewDir(autoDir);
    setSecondaryExpanded(false);
  }, [entity.core.id, autoDir]);

  // Escape closes Focus Mode
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // An open dialog on top handles Escape itself.
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const isLtr = viewDir === 'ltr';
  const statusMeta = STATUS_META[entity.core.status] || STATUS_META.active;
  const parsedId = parseEgyptianNationalId(entity.identifiers.nationalId);

  // Linked active & archived cases
  const linkedCases = useMemo(
    () => cases.filter((c) => c.status !== 'archived' && c.entityIds.includes(entity.core.id)),
    [cases, entity.core.id]
  );

  const linkedArchived = useMemo(
    () =>
      archivedSnapshots.filter((snap) =>
        snap.entitiesSnapshot.some((e) => [entity.core.id, ...(entity.mergedIds ?? [])].includes(e.core.id))
      ),
    [archivedSnapshots, entity.core.id, entity.mergedIds]
  );

  // Direct graph connections
  const directRelations = useMemo(
    () =>
      index.relationsOf(entity.core.id).flatMap((edge) => {
        const other = index.get(edge.sourceId === entity.core.id ? edge.targetId : edge.sourceId);
        return other ? [{ edge, other }] : [];
      }),
    [index, entity.core.id]
  );

  // Universal cross-field discovered matches for this entity
  const { value: discovered, done: discoveredReady } = useAsync(
    useCallback((signal: AbortSignal) => discoverLinksOf(entity, index, preset, signal), [entity, index, preset])
  );
  const discoveredLinks = (discoveredReady && discovered) || [];

  const [listLimit, setListLimit] = useState(LIST_PAGE);
  useEffect(() => setListLimit(LIST_PAGE), [entity.core.id]);

  /** OTHER entities sharing a value across ALL fields (identifiers, modeFields, dynamicRecords) */
  const findSharedEntities = (value: string): Entity[] => {
    const normalized = canonicalizeValue(value);
    return discoveredLinks
      .filter((l) => l.normalizedValue === normalized)
      .flatMap((l) => index.get(l.otherEntityId) ?? []);
  };

  const primaryIdSet = useMemo(
    () => new Set(preset.primaryIdentifiers || ['phones', 'nationalId']),
    [preset.primaryIdentifiers]
  );
  const directManager = useMemo(() => {
    if (!entity.managerId) return null;
    return index.get(entity.managerId) ?? null;
  }, [entity.managerId, index]);

  const t = isLtr
    ? {
        back: 'Back to Relationship Map',
        close: 'Close',
        edit: 'Edit Profile',
        addConn: 'Add Connection',
        print: 'Print / PDF Report',
        contactTitle: 'Contact & Identifiers',
        modeTitle: 'Workspace Details',
        relationsTitle: 'Direct Connections',
        casesTitle: 'Linked Cases & Archive',
        externalTitle: 'Linked External Database Records',
        notesTitle: 'Notes & Attached Files',
        nationalId: 'National ID / Code',
        phones: 'Phone Numbers',
        email: 'Email',
        birthDate: 'Date of Birth',
        deathDate: 'Date of Passing',
        motherName: "Mother's Name",
        address: 'Address',
        noDynamic: 'No external database records linked yet.',
        noCases: 'No linked cases found.',
        sharedMatches: 'Shared match:',
        langToggle: 'التبديل للعربية (RTL)',
        archiveTag: 'Read-Only Archived Snapshot',
      }
    : {
        back: 'العودة لشجرة العائلة',
        close: 'إغلاق العرض',
        edit: 'تعديل البيانات',
        addConn: 'إضافة صلة قرابة / رابط',
        print: 'طباعة تقرير كامل',
        contactTitle: 'بيانات الاتصال والمعرّفات الأساسية',
        modeTitle: `تفاصيل ${preset.name}`,
        relationsTitle: 'الروابط المباشرة',
        casesTitle: `${preset.labels.cases} والأرشيف المرتبط`,
        externalTitle: 'سجلات قواعد البيانات الخارجية المرتبطة',
        notesTitle: 'الملاحظات والمستندات المرفقة',
        nationalId: 'الرقم القومي / الكود',
        phones: 'أرقام الهاتف',
        email: 'البريد الإلكتروني',
        birthDate: 'تاريخ الميلاد',
        deathDate: 'تاريخ الوفاة',
        motherName: 'اسم الأم',
        address: 'العنوان',
        noDynamic: 'لا توجد سجلات خارجية مستوردة مرتبطة بهذا الكيان حتى الآن.',
        noCases: 'لا توجد ملفات مرتبطة بهذا الكيان حالياً.',
        sharedMatches: 'تطابق مشترك مع:',
        langToggle: 'Preview English (LTR)',
        archiveTag: 'لقطة مؤرشفة للعرض فقط',
      };

  const displayName = isLtr && entity.core.nameEn ? entity.core.nameEn : entity.core.name;
  const secondaryName = isLtr ? entity.core.name : entity.core.nameEn;

  const renderClickableValue = (val?: string, mono = false) => {
    if (!val) return <span className="text-slate-400">—</span>;
    const matches = findSharedEntities(val);
    return (
      <div className="space-y-1">
        <span className={`text-slate-900 font-medium break-words ${mono ? 'font-mono tabular-nums text-[13px]' : ''}`}>
          {val}
        </span>
        {matches.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 no-print">
            <span className="text-[11px] text-[#8c6724] font-semibold">{t.sharedMatches}</span>
            {matches.map((m) => (
              <button
                key={m.core.id}
                type="button"
                onClick={() => onJumpToEntity(m.core.id)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0f1f3d] underline decoration-[#b48a3e] hover:text-[#9a732f]"
              >
                {m.core.name}
                <ExternalLink size={11} />
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    /* Full-screen solid #f8fafc canvas — completely hides the map behind it */
    <div
      dir={viewDir}
      className="fixed inset-0 z-50 bg-[#f8fafc] overflow-y-auto focus-enter print-container"
    >
      {/* Top Action Bar */}
      <div className="sticky top-0 z-20 bg-[#f8fafc]/95 backdrop-blur-sm border-b border-slate-200 no-print">
        <div className="max-w-7xl mx-auto px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-[#0f1f3d] hover:bg-slate-200/70 rounded-lg transition-colors whitespace-nowrap"
            >
              {isLtr ? <ArrowLeft size={15} /> : <ArrowRight size={15} />}
              {t.back}
            </button>
            {isArchivedSnapshotView && (
              <span className="text-xs font-semibold text-amber-800">{t.archiveTag}</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setViewDir((d) => (d === 'rtl' ? 'ltr' : 'rtl'))}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 bg-white hover:bg-slate-50 rounded-lg whitespace-nowrap"
            >
              <Globe size={13} />
              {t.langToggle}
            </button>
            {!isArchivedSnapshotView && (
              <>
                <button
                  type="button"
                  onClick={() => onEdit(entity)}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                >
                  <Pencil size={13} />
                  {t.edit}
                </button>
                <button
                  type="button"
                  onClick={() => onAddConnection(entity.core.id)}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                >
                  <Link2 size={13} />
                  {t.addConn}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0f1f3d] hover:bg-[#172d54] rounded-lg whitespace-nowrap"
            >
              <Printer size={13} />
              {t.print}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t.close}
              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 rounded-lg"
            >
              <X size={17} />
            </button>
          </div>
        </div>
      </div>

      {/* Main Language-Aware Split: 75% Details Panel / 25% Docked Portrait
          In RTL (Arabic): First column is RIGHT (details ~75%), Second column is LEFT (portrait ~25%).
          In LTR (English): First column is LEFT (details ~75%), Second column is RIGHT (portrait ~25%). */}
      <div className="max-w-7xl mx-auto px-6 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* SPACIOUS DETAILS PANEL (~75% = 9/12 columns) */}
          <div className="lg:col-span-9 space-y-8 order-2 lg:order-1">
            {/* Header Block */}
            <header className="pb-6 border-b border-slate-200">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-500 mb-2">
                <span className={statusMeta.textClass}>{statusMeta.label}</span>
                <span aria-hidden="true">·</span>
                <span className="text-[#9a732f]">{entity.core.roleLabel}</span>
                {entity.identifiers.code && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{entity.identifiers.code}</span>
                  </>
                )}
              </div>
              <h1 className="text-3xl font-bold text-[#0f1f3d] tracking-tight leading-snug">
                {displayName}
              </h1>
              {secondaryName && (
                <p className="text-sm text-slate-500 mt-1">{secondaryName}</p>
              )}
              {entity.identifiers.nationalId && (
                <div className="mt-3 text-sm text-slate-600 flex flex-wrap items-center gap-3">
                  <span>{t.nationalId}:</span>
                  <span className="font-mono tabular-nums font-semibold text-[#0f1f3d]">
                    {entity.identifiers.nationalId}
                  </span>
                  {parsedId?.gender && (
                    <span className="text-xs text-slate-500">· {parsedId.gender}</span>
                  )}
                </div>
              )}
            </header>

            {/* Main data: see mainFields.ts */}
            <section>
              <h2 className="text-sm font-bold text-[#9a732f] pb-2 mb-4 border-b border-slate-200">
                {isLtr ? 'Primary Data' : 'البيانات الرئيسية'}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4 text-sm">
                {primaryIdSet.has('phones') && (
                  <div className="bg-white rounded-xl border border-slate-200 p-4">
                    <div className="text-xs text-slate-500 mb-1">{t.phones}</div>
                    {entity.identifiers.phones.length > 0 ? (
                      <div className="space-y-1">
                        {entity.identifiers.phones.map((ph) => (
                          <div key={ph}>{renderClickableValue(ph, true)}</div>
                        ))}
                      </div>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </div>
                )}
                {primaryIdSet.has('nationalId') && (
                  <div className="bg-white rounded-xl border border-slate-200 p-4">
                    <div className="text-xs text-slate-500 mb-1">{t.nationalId}</div>
                    {renderClickableValue(entity.identifiers.nationalId, true)}
                  </div>
                )}
                {primaryIdSet.has('passport') && (
                  <div className="bg-white rounded-xl border border-slate-200 p-4">
                    <div className="text-xs text-slate-500 mb-1">{isLtr ? 'Passport Number' : 'رقم جواز السفر'}</div>
                    {renderClickableValue(entity.identifiers.passport, true)}
                  </div>
                )}
                {primaryIdSet.has('email') && (
                  <div className="bg-white rounded-xl border border-slate-200 p-4">
                    <div className="text-xs text-slate-500 mb-1">{t.email}</div>
                    {renderClickableValue(entity.identifiers.email, true)}
                  </div>
                )}
                {primaryIdSet.has('motherName') && (
                  <div className="bg-white rounded-xl border border-slate-200 p-4">
                    <div className="text-xs text-slate-500 mb-1">{t.motherName}</div>
                    {renderClickableValue(entity.identifiers.motherName)}
                  </div>
                )}
                {primaryIdSet.has('birthDate') && (
                  <div className="bg-white rounded-xl border border-slate-200 p-4">
                    <div className="text-xs text-slate-500 mb-1">{t.birthDate}</div>
                    <span className="text-slate-900 tabular-nums font-medium">
                      {entity.identifiers.birthDate || parsedId?.birthDate || '—'}
                    </span>
                  </div>
                )}
                {primaryIdSet.has('code') && (
                  <div className="bg-white rounded-xl border border-slate-200 p-4">
                    <div className="text-xs text-slate-500 mb-1">{isLtr ? 'Reference Code' : 'الكود المرجعي'}</div>
                    {renderClickableValue(entity.identifiers.code, true)}
                  </div>
                )}
                {primaryIdSet.has('address') && (
                  <div className="bg-white rounded-xl border border-slate-200 p-4 sm:col-span-2 lg:col-span-3">
                    <div className="text-xs text-slate-500 mb-1">{t.address}</div>
                    {renderClickableValue(entity.identifiers.address)}
                  </div>
                )}
                {preset.customFields
                  .filter((f) => f.isPrimary !== false)
                  .map((field) => {
                    const val = entity.modeFields[field.key];
                    if (!val) return null;
                    return (
                      <div key={field.key} className="bg-white rounded-xl border border-[#b48a3e]/40 p-4">
                        <div className="text-xs text-slate-500 mb-1">{field.label}</div>
                        <div className="font-bold text-[#0f1f3d]">{val}</div>
                      </div>
                    );
                  })}
                {mainColumns.map((column) => {
                  const val = entity.dynamicRecords.map((r) => r.fields[column]).find(Boolean);
                  if (!val) return null;
                  return (
                    <div key={column} className="bg-white rounded-xl border border-slate-200 p-4">
                      <div className="text-xs text-slate-500 mb-1">{column}</div>
                      {renderClickableValue(String(val))}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* SECONDARY DATA SECTION (collapsible for crisp hierarchy) */}
            <section className="border border-slate-200 rounded-2xl overflow-hidden bg-white">
              <button
                type="button"
                onClick={() => setSecondaryExpanded((prev) => !prev)}
                className="w-full px-5 py-3.5 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-sm font-bold text-[#0f1f3d] transition-colors no-print"
              >
                <span>{isLtr ? 'Secondary & Detailed Data' : 'البيانات الفرعية والتفصيلية'}</span>
                {secondaryExpanded ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
              </button>
              <div className={secondaryExpanded ? 'p-5 border-t border-slate-100' : 'hidden print:block p-5'}>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4 text-sm">
                  {!primaryIdSet.has('phones') && (
                    <div>
                      <div className="text-xs text-slate-500 mb-1">{t.phones}</div>
                      {entity.identifiers.phones.length > 0
                        ? entity.identifiers.phones.map((ph) => <div key={ph}>{renderClickableValue(ph, true)}</div>)
                        : <span className="text-slate-400">—</span>}
                    </div>
                  )}
                  {!primaryIdSet.has('nationalId') && (
                    <div>
                      <div className="text-xs text-slate-500 mb-1">{t.nationalId}</div>
                      {renderClickableValue(entity.identifiers.nationalId, true)}
                    </div>
                  )}
                  {!primaryIdSet.has('passport') && entity.identifiers.passport && (
                    <div>
                      <div className="text-xs text-slate-500 mb-1">{isLtr ? 'Passport Number' : 'رقم جواز السفر'}</div>
                      {renderClickableValue(entity.identifiers.passport, true)}
                    </div>
                  )}
                  {!primaryIdSet.has('motherName') && (
                    <div>
                      <div className="text-xs text-slate-500 mb-1">{t.motherName}</div>
                      {renderClickableValue(entity.identifiers.motherName)}
                    </div>
                  )}
                  {!primaryIdSet.has('birthDate') && (
                    <div>
                      <div className="text-xs text-slate-500 mb-1">{t.birthDate}</div>
                      <span className="text-slate-900 tabular-nums">
                        {entity.identifiers.birthDate || parsedId?.birthDate || '—'}
                      </span>
                    </div>
                  )}
                  {entity.identifiers.deathDate && (
                    <div>
                      <div className="text-xs text-slate-500 mb-1">{t.deathDate}</div>
                      <span className="text-slate-900 tabular-nums">{entity.identifiers.deathDate}</span>
                    </div>
                  )}
                  {!primaryIdSet.has('email') && (
                    <div>
                      <div className="text-xs text-slate-500 mb-1">{t.email}</div>
                      {renderClickableValue(entity.identifiers.email, true)}
                    </div>
                  )}
                  {!primaryIdSet.has('code') && entity.identifiers.code && (
                    <div>
                      <div className="text-xs text-slate-500 mb-1">{isLtr ? 'Reference Code' : 'الكود المرجعي'}</div>
                      {renderClickableValue(entity.identifiers.code, true)}
                    </div>
                  )}
                  {!primaryIdSet.has('address') && (
                    <div className="sm:col-span-2 lg:col-span-3">
                      <div className="text-xs text-slate-500 mb-1">{t.address}</div>
                      {renderClickableValue(entity.identifiers.address)}
                    </div>
                  )}
                  {preset.customFields
                    .filter((f) => f.isPrimary === false)
                    .map((field) => {
                      const val = entity.modeFields[field.key];
                      if (!val) return null;
                      return (
                        <div key={field.key}>
                          <div className="text-xs text-slate-500 mb-1">{field.label}</div>
                          <div className="font-semibold text-slate-900">{val}</div>
                        </div>
                      );
                    })}
                  {Object.entries(entity.modeFields)
                    .filter(([k, v]) => v && !preset.customFields.some((f) => f.key === k))
                    .map(([k, v]) => (
                      <div key={k}>
                        <div className="text-xs text-slate-500 mb-1">{k}</div>
                        <div className="font-semibold text-slate-900">{v}</div>
                      </div>
                    ))}
                </div>
              </div>
            </section>

            {/* Keep directManager reference used if present */}
            {directManager && (
              <section className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">{isLtr ? 'Direct Manager' : 'المسؤول المباشر'}</span>
                <button
                  type="button"
                  onClick={() => onJumpToEntity(directManager.core.id)}
                  className="text-xs font-bold text-[#0f1f3d] underline decoration-[#b48a3e] hover:text-[#9a732f]"
                >
                  {directManager.core.name}
                </button>
              </section>
            )}

            {/* Direct Relations */}
            {directRelations.length > 0 && (
              <section>
                <h2 className="text-sm font-bold text-[#0f1f3d] pb-2 mb-4 border-b border-slate-200">
                  {t.relationsTitle} ({directRelations.length})
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {directRelations.slice(0, listLimit).map(({ edge, other }) => (
                    <button
                      key={edge.id}
                      type="button"
                      onClick={() => onJumpToEntity(other.core.id)}
                      className="flex items-center gap-3 p-3 bg-white border border-slate-200 rounded-xl hover:border-[#b48a3e] text-start transition-colors"
                    >
                      <Avatar core={other.core} size="sm" showRing={false} />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-slate-900 truncate">
                          {isLtr && other.core.nameEn ? other.core.nameEn : other.core.name}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          <span className={edge.strength === 'suspected' ? 'text-amber-800 font-semibold' : 'text-[#9a732f] font-semibold'}>
                            {edge.label}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span>{edge.strength === 'suspected' ? (isLtr ? 'Suspected' : 'محتملة') : (isLtr ? 'Confirmed' : 'مؤكدة')}</span>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
                {directRelations.length > listLimit && (
                  <button
                    type="button"
                    onClick={() => setListLimit((n) => n + LIST_PAGE)}
                    className="mt-3 text-xs font-semibold text-[#9a732f] hover:underline no-print"
                  >
                    {isLtr ? 'Show more' : 'عرض المزيد'}
                  </button>
                )}
              </section>
            )}

            {/* Auto-Discovered Cross-Field Links across ALL database inputs */}
            {discoveredLinks.length > 0 && (
              <section>
                <h2 className="text-sm font-bold text-[#0f1f3d] pb-2 mb-4 border-b border-slate-200 flex items-center gap-2">
                  <Sparkles size={15} className="text-[#b48a3e]" />
                  {isLtr
                    ? `Auto-Discovered Links Across All Fields (${discoveredLinks.length})`
                    : `روابط مكتشفة تلقائياً من جميع حقول القاعدة (${discoveredLinks.length})`}
                </h2>
                <div className="space-y-2.5">
                  {discoveredLinks.slice(0, listLimit).map((dl) => {
                    const other = index.get(dl.otherEntityId);
                    return (
                      <div
                        key={dl.id}
                        className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-white border border-dashed border-[#b48a3e]/55 rounded-xl"
                      >
                        <div className="min-w-0 flex-1 flex items-center gap-3">
                          {other && <Avatar core={other.core} size="sm" showRing={false} />}
                          <div className="min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => onJumpToEntity(dl.otherEntityId)}
                              className="text-sm font-bold text-[#0f1f3d] hover:text-[#9a732f] underline decoration-[#b48a3e]/60 inline-flex items-center gap-1"
                            >
                              {other && isLtr && other.core.nameEn ? other.core.nameEn : dl.otherEntityName}
                              <ExternalLink size={12} />
                            </button>
                            <div className="text-xs text-slate-600 mt-0.5 break-words">
                              <span>
                                {dl.myFieldLabel === dl.otherFieldLabel
                                  ? dl.myFieldLabel
                                  : `${dl.myFieldLabel} ↔ ${dl.otherFieldLabel}`}
                              </span>
                              <span aria-hidden="true"> · </span>
                              <span className="font-semibold text-[#8c6724]">{dl.value}</span>
                            </div>
                          </div>
                        </div>

                        {!isArchivedSnapshotView && onPinAutoLink && (
                          dl.alreadyLinked ? (
                            <span className="text-[11px] font-semibold text-emerald-800 px-2.5 py-1 no-print shrink-0">
                              {isLtr ? 'Pinned on Map' : 'مُثبّت على الخريطة'}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                onPinAutoLink({
                                  domain: 'default',
                                  id: generateId('rel-auto'),
                                  sourceId: dl.sourceId,
                                  targetId: dl.targetId,
                                  label: dl.suggestedRelationLabel,
                                  strength: 'suspected',
                                  notes: `رابط مُكتشف تلقائياً نتيجة تطابق القيمة «${dl.value}» بين (${dl.fieldLabelA}) و(${dl.fieldLabelB}).`,
                                })
                              }
                              className="no-print flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#b48a3e] hover:bg-[#9a732f] rounded-lg transition-colors shrink-0"
                            >
                              <Link2 size={13} />
                              {isLtr ? 'Pin as Link' : 'تثبيت كرابط'}
                            </button>
                          )
                        )}
                      </div>
                    );
                  })}
                </div>
                {discoveredLinks.length > listLimit && (
                  <button
                    type="button"
                    onClick={() => setListLimit((n) => n + LIST_PAGE)}
                    className="mt-3 text-xs font-semibold text-[#9a732f] hover:underline no-print"
                  >
                    {isLtr ? 'Show more' : 'عرض المزيد'}
                  </button>
                )}
              </section>
            )}

            {/* Linked Cases & Archived Snapshots */}
            <section>
              <h2 className="text-sm font-bold text-[#0f1f3d] pb-2 mb-4 border-b border-slate-200 flex items-center gap-2">
                <FolderOpen size={15} className="text-[#9a732f]" />
                {t.casesTitle}
              </h2>
              {linkedCases.length === 0 && linkedArchived.length === 0 ? (
                <p className="text-sm text-slate-500">{t.noCases}</p>
              ) : (
                <div className="space-y-3">
                  {linkedCases.map((c) => {
                    const st = CASE_STATUS_LABELS[c.status] || CASE_STATUS_LABELS.active;
                    return (
                      <div
                        key={c.id}
                        className="flex flex-wrap items-center justify-between gap-3 p-4 bg-white border border-slate-200 rounded-xl"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs text-slate-500 tabular-nums mb-1">
                            {c.referenceNumber} · {c.category} · <span className={`font-semibold ${st.textClass}`}>{st.label}</span>
                          </div>
                          <div className="text-sm font-bold text-[#0f1f3d]">{c.title}</div>
                          {c.nextDate && (
                            <div className="text-xs text-slate-600 mt-1 tabular-nums">
                              {c.nextDateLabel || preset.labels.nextDate}: {formatDateAr(c.nextDate)}
                            </div>
                          )}
                        </div>
                        {onOpenCase && !isArchivedSnapshotView && (
                          <button
                            type="button"
                            onClick={() => onOpenCase(c.id)}
                            className="text-xs font-semibold text-[#0f1f3d] hover:text-[#9a732f] underline decoration-[#b48a3e] no-print"
                          >
                            {isLtr ? 'Open Case' : 'عرض الملف'}
                          </button>
                        )}
                      </div>
                    );
                  })}

                  {linkedArchived.map((snap) => (
                    <div
                      key={snap.id}
                      className="p-4 bg-slate-100/80 border border-slate-200 rounded-xl"
                    >
                      <div className="text-xs text-slate-500 tabular-nums mb-1">
                        {snap.caseData.referenceNumber} · {isLtr ? 'Archived' : 'مؤرشفة في'} {formatDateAr(snap.archivedAt)}
                      </div>
                      <div className="text-sm font-bold text-slate-800">{snap.caseData.title}</div>
                      <div className="text-xs text-slate-600 mt-1">{snap.outcome}</div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Linked External Database Records (Dynamic Schema-less Key-Value Store) */}
            <section>
              <h2 className="text-sm font-bold text-[#0f1f3d] pb-2 mb-4 border-b border-slate-200 flex items-center gap-2">
                <Database size={15} className="text-[#9a732f]" />
                {t.externalTitle} ({entity.dynamicRecords.length})
              </h2>
              {entity.dynamicRecords.length === 0 ? (
                <p className="text-sm text-slate-500">{t.noDynamic}</p>
              ) : (
                <div className="space-y-4">
                  {entity.dynamicRecords.map((rec) => (
                    <div key={rec.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#0f1f3d] font-mono">{rec.sourceName}</span>
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {formatDateAr(rec.importedAt)}
                          {rec.matchedBy && rec.matchedBy.length > 0 && ` · رُبط بواسطة: ${rec.matchedBy.join('، ')}`}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 divide-slate-100">
                        {Object.entries(rec.fields).map(([key, value]) => {
                          const strVal = value === null || value === undefined ? '' : String(value);
                          return (
                            <div key={key} className="px-4 py-3 border-b border-slate-100">
                              <div className="text-[11px] font-semibold text-slate-500 mb-0.5">{key}</div>
                              <div className="text-sm">{renderClickableValue(strVal)}</div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Notes & Local File Paths */}
            <section>
              <h2 className="text-sm font-bold text-[#0f1f3d] pb-2 mb-4 border-b border-slate-200 flex items-center gap-2">
                <FileText size={15} className="text-[#9a732f]" />
                {t.notesTitle}
              </h2>
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                  {entity.notes || (isLtr ? 'No notes recorded.' : 'لا توجد ملاحظات مسجلة.')}
                </p>
                {entity.attachments.length > 0 && (
                  <div className="pt-4 border-t border-slate-100">
                    <div className="text-xs font-semibold text-slate-500 mb-2">
                      {isLtr ? 'Attached Files & Local Paths' : 'المرفقات ومسارات الملفات المحلية'}
                    </div>
                    <ul className="space-y-1.5">
                      {entity.attachments.map((att, i) => (
                        <li
                          key={`${att}-${i}`}
                          dir="ltr"
                          className="text-xs font-mono text-slate-700 bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2 break-all"
                        >
                          {att}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* DOCKED PORTRAIT COLUMN (~25% = 3/12 columns)
              In RTL: visually LEFT. In LTR: visually RIGHT. */}
          <aside className="lg:col-span-3 order-1 lg:order-2 lg:sticky lg:top-24 flex flex-col items-center text-center">
            <div className="w-full max-w-[260px] mx-auto">
              <div className="p-1.5 rounded-[20px] ring-2 ring-[#b48a3e]/75 bg-white shadow-lg">
                <Avatar
                  core={entity.core}
                  size="xl"
                  shape="rounded-square"
                  showRing={false}
                  className="max-w-none"
                />
              </div>

              <div className="mt-5 space-y-1.5">
                <div className={`text-xs font-bold ${statusMeta.textClass}`}>
                  {statusMeta.label} · {entity.core.roleLabel}
                </div>
                <h2 className="text-lg font-bold text-[#0f1f3d] leading-snug">{displayName}</h2>
                {entity.identifiers.code && (
                  <div className="text-xs font-mono text-slate-500 tabular-nums">
                    {entity.identifiers.code}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={onClose}
                className="no-print mt-6 w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0f1f3d] hover:bg-[#172d54] rounded-xl shadow-sm transition-colors"
              >
                {isLtr ? <ArrowLeft size={16} /> : <ArrowRight size={16} />}
                {t.back}
              </button>

              <p className="no-print mt-3 text-[11px] text-slate-400">
                {isLtr ? 'Press Escape to return to canvas' : 'اضغط Escape للعودة إلى الخريطة'}
              </p>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
