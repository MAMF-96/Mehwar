import { useDeferredValue, useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Search, X, Clock, Pin, FolderOpen, Archive, User, CornerDownLeft } from 'lucide-react';
import { Entity, CaseFile, ArchivedSnapshot, SearchHistoryItem, WorkspacePreset } from '../types/schema';
import { normalizeText, highlightQuery, formatDateAr } from '../utils/text';
import { PeopleIndex } from '../utils/peopleIndex';
import { useAsync } from '../utils/useAsync';
import { useLargePeople } from '../utils/useLargePeople';
import { Avatar } from './Avatar';

interface GlobalSearchProps {
  /** The large box of the first page, with the results below it instead of on top of the page */
  home?: boolean;
  index: PeopleIndex;
  cases: CaseFile[];
  archivedSnapshots: ArchivedSnapshot[];
  searchHistory: SearchHistoryItem[];
  preset?: WorkspacePreset;
  onRecordSearch: (query: string, resultCount: number) => void;
  onSelectEntity: (entityId: string) => void;
  onSelectCase: (caseId: string) => void;
  onSelectArchive: (snapshotId: string) => void;
  onTogglePinHistory: (id: string) => void;
  onOpenFullHistory: () => void;
  externalQuery?: string;
  onClearExternalQuery?: () => void;
}

/** Rows shown per tab; the tab itself shows the full count */
const MAX_ROWS = 100;

type ResultTab = 'entities' | 'cases' | 'archive';

function Highlighted({ text, query }: { text: string; query: string }) {
  // The whole question where it stands as it is, otherwise its first word that is here.
  const norm = normalizeText(text);
  const hit = [query, ...query.trim().split(/\s+/)].find((q) => norm.includes(normalizeText(q))) ?? query;
  const parts = highlightQuery(text, hit);
  return (
    <>
      {parts.map((part, i) =>
        part.hit ? (
          <mark key={i} className="bg-[#f6eedd] text-[#0f1f3d] font-semibold px-0.5 rounded-sm">
            {part.text}
          </mark>
        ) : (
          <span key={i}>{part.text}</span>
        )
      )}
    </>
  );
}

/** The field that holds the match, for the line under the name. */
function whereFound(entity: Entity, query: string, preset?: WorkspacePreset): { matchedIn: string; snippet: string } {
  const norm = normalizeText(query);
  const customLabelMap = new Map((preset?.customFields || []).map((f) => [f.key, f.label]));
  const checks: Array<[string, string]> = [
    ['الاسم', entity.core.name],
    ['الاسم الإنجليزي', entity.core.nameEn || ''],
    ['الصفة / الدور', entity.core.roleLabel || ''],
    ['الرقم القومي', entity.identifiers.nationalId || ''],
    ['رقم جواز السفر', entity.identifiers.passport || ''],
    ['الكود المرجعي', entity.identifiers.code || ''],
    ['البريد الإلكتروني', entity.identifiers.email || ''],
    ['الهاتف', entity.identifiers.phones.join(' · ')],
    ['تاريخ الميلاد', entity.identifiers.birthDate || ''],
    ['تاريخ الوفاة', entity.identifiers.deathDate || ''],
    ['اسم الأم', entity.identifiers.motherName || ''],
    ['العنوان', entity.identifiers.address || ''],
    ['الملاحظات', entity.notes || ''],
  ];
  // Include any extra dynamic identifier keys
  const knownIdKeys = new Set([
    'nationalId',
    'passport',
    'code',
    'email',
    'phones',
    'birthDate',
    'deathDate',
    'motherName',
    'address',
  ]);
  Object.entries(entity.identifiers || {}).forEach(([k, v]) => {
    if (!knownIdKeys.has(k) && v !== null && v !== undefined) {
      checks.push([k, String(v)]);
    }
  });
  // Include all custom modeFields
  Object.entries(entity.modeFields || {}).forEach(([k, v]) => {
    if (v) {
      checks.push([customLabelMap.get(k) || k, String(v)]);
    }
  });
  // Include all imported dynamic records
  entity.dynamicRecords.forEach((rec) => {
    Object.entries(rec.fields).forEach(([k, v]) => {
      if (v !== null && v !== undefined) {
        checks.push([`${rec.sourceName} · ${k}`, String(v)]);
      }
    });
  });

  const words = norm.split(/\s+/);
  const hit =
    checks.find(([, val]) => normalizeText(val).includes(norm)) ??
    // The words can stand in different fields. The name is on screen already, so show another one.
    checks.slice(1).find(([, val]) => words.some((w) => normalizeText(val).includes(w)));
  return { matchedIn: hit?.[0] ?? '', snippet: hit?.[1] ?? '' };
}

export function GlobalSearch({
  home = false,
  index,
  cases,
  archivedSnapshots,
  searchHistory,
  preset,
  onRecordSearch,
  onSelectEntity,
  onSelectCase,
  onSelectArchive,
  onTogglePinHistory,
  onOpenFullHistory,
  externalQuery,
  onClearExternalQuery,
}: GlobalSearchProps) {
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<ResultTab>('entities');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (externalQuery) {
      setQuery(externalQuery);
      setOpen(true);
      inputRef.current?.focus();
      onClearExternalQuery?.();
    }
  }, [externalQuery, onClearExternalQuery]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      } else if (e.key === 'Escape' && open) {
        setOpen(false);
        inputRef.current?.blur();
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const { value: found, done } = useAsync(
    useCallback(
      async (signal: AbortSignal) => (normalizeText(deferredQuery) ? index.search(deferredQuery, { signal }) : []),
      [deferredQuery, index]
    )
  );

  const large = useLargePeople();
  const { value: foundLarge, done: largeDone } = useAsync(
    useCallback((signal: AbortSignal) => large.search(deferredQuery, MAX_ROWS, signal), [deferredQuery, large])
  );

  const matchedEntities = useMemo(() => {
    const people = [...(found ?? []), ...(foundLarge ?? []).filter((e) => !index.get(e.core.id))];
    // Only the rows on screen need to say where the match is.
    return {
      length: people.length,
      rows: people.slice(0, MAX_ROWS).map((entity) => ({ entity, ...whereFound(entity, deferredQuery, preset) })),
    };
  }, [found, foundLarge, index, deferredQuery, preset]);

  const otherResults = useMemo(() => {
    const norm = normalizeText(deferredQuery);
    if (!norm) {
      return {
        cases: [] as Array<{ item: CaseFile; snippet: string }>,
        archive: [] as Array<{ snap: ArchivedSnapshot; snippet: string }>,
      };
    }

    const matchedCases: Array<{ item: CaseFile; snippet: string }> = [];
    cases
      .filter((c) => c.status !== 'archived')
      .forEach((item) => {
        const modeText = Object.values(item.modeFields || {}).join(' ');
        const hay = `${item.referenceNumber} ${item.title} ${item.summary} ${item.courtOrAgency || ''} ${item.category} ${modeText}`;
        if (normalizeText(hay).includes(norm)) {
          matchedCases.push({
            item,
            snippet: normalizeText(item.referenceNumber).includes(norm)
              ? item.referenceNumber
              : item.courtOrAgency || item.summary,
          });
        }
      });

    const matchedArchive: Array<{ snap: ArchivedSnapshot; snippet: string }> = [];
    archivedSnapshots.forEach((snap) => {
      const entityText = snap.entitiesSnapshot
        .map((e) => {
          const dynText = e.dynamicRecords
            .map((r) => Object.values(r.fields).filter(Boolean).join(' '))
            .join(' ');
          return `${e.core.name} ${e.identifiers.nationalId || ''} ${e.identifiers.passport || ''} ${e.identifiers.code || ''} ${e.identifiers.email || ''} ${e.identifiers.phones.join(' ')} ${e.identifiers.motherName || ''} ${Object.values(e.modeFields || {}).join(' ')} ${dynText}`;
        })
        .join(' ');
      const hay = `${snap.caseData.referenceNumber} ${snap.caseData.title} ${snap.outcome} ${entityText}`;
      if (normalizeText(hay).includes(norm)) {
        matchedArchive.push({
          snap,
          snippet: snap.outcome || snap.caseData.referenceNumber,
        });
      }
    });

    return { cases: matchedCases, archive: matchedArchive };
  }, [deferredQuery, cases, archivedSnapshots]);
  const results = { entities: matchedEntities, ...otherResults };

  // The large databases stop at the first page of results.
  const more = (foundLarge?.length ?? 0) >= MAX_ROWS ? '+' : '';
  const totalCount = results.entities.length + results.cases.length + results.archive.length;

  useEffect(() => {
    if (!query.trim()) return;
    if (results.entities.length > 0) setActiveTab('entities');
    else if (results.cases.length > 0) setActiveTab('cases');
    else if (results.archive.length > 0) setActiveTab('archive');
  }, [query, results.entities.length, results.cases.length, results.archive.length]);

  const commitSearch = (q: string, count: number) => {
    const clean = q.trim();
    if (clean.length >= 2) {
      onRecordSearch(clean, count);
    }
  };

  const recentHistory = [...searchHistory]
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))
    .slice(0, 6);

  return (
    <div ref={containerRef} className={home ? 'relative' : 'relative flex-1 max-w-xl'}>
      <div className="relative flex items-center">
        <Search size={16} className="absolute start-3.5 text-slate-400 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          autoFocus={home}
          value={query}
          onFocus={() => setOpen(true)}
          aria-label="البحث العميق"
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && query.trim()) {
              commitSearch(query, totalCount);
            }
          }}
          placeholder={home ? 'اسم أو رقم أو أي كلمة من بياناتك' : 'بحث في جميع الحقول والأرشيف...'}
          className={`w-full ps-10 pe-9 border border-slate-200 ${home ? 'h-14 rounded-2xl bg-white text-base shadow-md' : 'h-10 rounded-lg bg-slate-50/80 text-sm'} text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#b48a3e] transition-colors`}
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
            aria-label="مسح البحث"
            className="absolute end-2.5 p-1 text-slate-400 hover:text-slate-700 transition-colors"
          >
            <X size={15} />
          </button>
        )}
      </div>

      {(home ? query.trim() || recentHistory.length > 0 : open) && (
        <div
          className={`mt-2 bg-white border border-slate-200 rounded-xl overflow-hidden ${
            home ? '' : 'fixed inset-x-2 top-16 sm:absolute sm:inset-x-0 sm:top-full shadow-xl shadow-slate-900/10 z-50'
          }`}
        >
          {!query.trim() ? (
            <div className="p-3">
              <div className="flex items-center justify-between px-2 pb-2 mb-1 border-b border-slate-100">
                <span className="text-xs font-semibold text-slate-600 flex items-center gap-1.5">
                  <Clock size={13} />
                  عمليات البحث الأخيرة
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpenFullHistory();
                  }}
                  className="text-xs text-[#9a732f] hover:underline whitespace-nowrap shrink-0"
                >
                  فتح السجل الكامل
                </button>
              </div>
              {recentHistory.length === 0 ? (
                <p className="text-xs text-slate-400 py-5 text-center">لا توجد عمليات بحث محفوظة بعد</p>
              ) : (
                <ul className="divide-y divide-slate-50">
                  {recentHistory.map((item) => (
                    <li key={item.id} className="flex items-center justify-between gap-2 px-2 py-2 hover:bg-slate-50 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setQuery(item.query)}
                        className="flex items-center gap-2.5 text-start flex-1 min-w-0"
                      >
                        <CornerDownLeft size={13} className="text-slate-400 shrink-0" />
                        <span className="text-sm text-slate-800 truncate">{item.query}</span>
                        <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                          {item.resultCount} نتيجة
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onTogglePinHistory(item.id)}
                        title={item.pinned ? 'إلغاء التثبيت' : 'تثبيت'}
                        className={`p-1 rounded transition-colors ${
                          item.pinned ? 'text-[#b48a3e]' : 'text-slate-300 hover:text-slate-600'
                        }`}
                      >
                        <Pin size={13} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <div>
              {/* Grouped Result Tabs */}
              <div className="flex items-center gap-1 p-2 border-b border-slate-100 bg-slate-50/70">
                <button
                  type="button"
                  onClick={() => setActiveTab('entities')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'entities'
                      ? 'bg-[#0f1f3d] text-white'
                      : 'text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  <User size={13} />
                  مطابقات الأشخاص ({results.entities.length}{more})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('cases')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'cases'
                      ? 'bg-[#0f1f3d] text-white'
                      : 'text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  <FolderOpen size={13} />
                  الملفات الحالية ({results.cases.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('archive')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'archive'
                      ? 'bg-[#0f1f3d] text-white'
                      : 'text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  <Archive size={13} />
                  الأرشيف ({results.archive.length})
                </button>
              </div>

              <div className={`p-2 ${home ? '' : 'max-h-80 overflow-y-auto'}`}>
                {!(done && largeDone) && totalCount === 0 ? (
                  <p className="py-10 text-center text-sm text-slate-500">جارٍ البحث...</p>
                ) : totalCount === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-500">
                    لا توجد مطابقات لـ «<span className="font-semibold text-slate-800">{query}</span>» في السجلات الحالية أو الأرشيف.
                  </div>
                ) : activeTab === 'entities' ? (
                  results.entities.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-400">لا توجد مطابقات ضمن الأشخاص</p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {results.entities.rows.map(({ entity, matchedIn, snippet }) => (
                        <li key={entity.core.id}>
                          <button
                            type="button"
                            onClick={() => {
                              commitSearch(query, totalCount);
                              onSelectEntity(entity.core.id);
                              setOpen(false);
                            }}
                            className="w-full flex items-center gap-3 p-2.5 rounded-lg hover:bg-slate-50 text-start transition-colors"
                          >
                            <Avatar core={entity.core} size="sm" showRing={false} />
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-semibold text-slate-900 truncate">
                                <Highlighted text={entity.core.name} query={query} />
                              </div>
                              <div className="text-xs text-slate-500 truncate mt-0.5">
                                {matchedIn && (
                                  <>
                                    {matchedIn}: <Highlighted text={snippet} query={query} />
                                  </>
                                )}
                              </div>
                            </div>
                            <span className="text-[11px] text-[#9a732f] whitespace-nowrap shrink-0">
                              وضع التركيز
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )
                ) : activeTab === 'cases' ? (
                  results.cases.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-400">لا توجد مطابقات ضمن الملفات الحالية</p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {results.cases.slice(0, MAX_ROWS).map(({ item, snippet }) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => {
                              commitSearch(query, totalCount);
                              onSelectCase(item.id);
                              setOpen(false);
                            }}
                            className="w-full flex flex-col gap-0.5 p-2.5 rounded-lg hover:bg-slate-50 text-start transition-colors"
                          >
                            <div className="text-sm font-semibold text-slate-900">
                              <Highlighted text={item.title} query={query} />
                            </div>
                            <div className="text-xs text-slate-500 tabular-nums">
                              <Highlighted text={snippet} query={query} /> · {item.category}
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )
                ) : results.archive.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400">لا توجد مطابقات داخل الأرشيف</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {results.archive.slice(0, MAX_ROWS).map(({ snap, snippet }) => (
                      <li key={snap.id}>
                        <button
                          type="button"
                          onClick={() => {
                            commitSearch(query, totalCount);
                            onSelectArchive(snap.id);
                            setOpen(false);
                          }}
                          className="w-full flex flex-col gap-0.5 p-2.5 rounded-lg hover:bg-slate-50 text-start transition-colors"
                        >
                          <div className="text-sm font-semibold text-slate-900">
                            <Highlighted text={snap.caseData.title} query={query} />
                          </div>
                          <div className="text-xs text-slate-500 tabular-nums">
                            مؤرشف في {formatDateAr(snap.archivedAt)} · <Highlighted text={snippet} query={query} />
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {(results[activeTab].length > MAX_ROWS || (more && activeTab === 'entities')) && (
                  <p className="py-3 text-center text-xs text-slate-500">
                    تظهر أول {MAX_ROWS} نتيجة. أضف كلمة لتضييق البحث.
                  </p>
                )}
              </div>
              <div className="px-3 py-2 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between text-[11px] text-slate-500">
                <span>اضغط Enter لحفظ البحث في السجل</span>
                <span className="tabular-nums">{totalCount}{more} نتيجة إجمالية</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
