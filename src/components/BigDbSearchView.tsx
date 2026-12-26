import { useState, useEffect, useRef, useMemo, ChangeEvent } from 'react';
import {
  FolderOpen,
  FilePlus,
  Search,
  Square,
  Trash2,
  Download,
  HardDrive,
  Database,
  Link2,
  UserPlus,
  ChevronDown,
  ChevronUp,
  Layers,
  CheckSquare,
  Square as UncheckedIcon,
  AlertCircle,
  Sparkles,
  ExternalLink,
} from 'lucide-react';
import {
  BigSearchHit,
  BigSearchQueryMode,
  Entity,
  ExternalDbFileMeta,
} from '../types/schema';
import {
  buildMetasFromFileList,
  clearAllCatalogEntries,
  formatBytes,
  generateDemoBigDatabases,
  loadCatalogMetas,
  pickFolderWithHandles,
  removeCatalogEntry,
  resolveFileForSearch,
  saveCatalogEntries,
  supportsDirectoryPicker,
} from '../utils/bigDbStore';
import {
  FILE_INPUT_ACCEPT,
  getFormatInfo,
  isBinaryDbFormat,
  searchBinaryDatabaseFile,
} from '../utils/bigDbFormats';
import { highlightQuery, normalizeText, generateId } from '../utils/text';

interface BigDbSearchViewProps {
  entities: Entity[];
  onAttachHitToEntity: (entityId: string, hit: BigSearchHit) => void;
  onCreateEntityFromHit: (hit: BigSearchHit) => void;
  onJumpToEntity: (entityId: string) => void;
  onNotify: (msg: string) => void;
}

interface SearchProgressState {
  running: boolean;
  filesTotal: number;
  filesDone: number;
  bytesRead: number;
  bytesTotal: number;
  rowsScanned: number;
  hitsTotal: number;
  elapsedMs: number;
  skippedCount: number;
  errorCount: number;
  cancelled: boolean;
}

const INITIAL_PROGRESS: SearchProgressState = {
  running: false,
  filesTotal: 0,
  filesDone: 0,
  bytesRead: 0,
  bytesTotal: 0,
  rowsScanned: 0,
  hitsTotal: 0,
  elapsedMs: 0,
  skippedCount: 0,
  errorCount: 0,
  cancelled: false,
};

function HighlightText({ text, query }: { text: string; query: string }) {
  const parts = highlightQuery(text, query);
  return (
    <>
      {parts.map((p, i) =>
        p.hit ? (
          <mark
            key={i}
            className="bg-[#f6eedd] text-[#0f1f3d] font-bold px-0.5 rounded-sm"
          >
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        )
      )}
    </>
  );
}

function compactId(v: string): string {
  return (v || '').replace(/[\s\-_()/\\.+]/g, '').toLowerCase();
}

export function BigDbSearchView({
  entities,
  onAttachHitToEntity,
  onCreateEntityFromHit,
  onJumpToEntity,
  onNotify,
}: BigDbSearchViewProps) {
  const [catalog, setCatalog] = useState<ExternalDbFileMeta[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [catalogFilter, setCatalogFilter] = useState('');
  const [catalogExpanded, setCatalogExpanded] = useState(true);
  const [catalogPageLimit, setCatalogPageLimit] = useState(100);

  // Search controls
  const [query, setQuery] = useState('');
  const [queryMode, setQueryMode] = useState<BigSearchQueryMode>('any');
  const [columnFilter, setColumnFilter] = useState('');
  const [workerCount, setWorkerCount] = useState(4);
  const [maxHitsPerFile, setMaxHitsPerFile] = useState(100);
  const [globalHitCap, setGlobalHitCap] = useState(1000);

  // Results & progress
  const [progress, setProgress] = useState<SearchProgressState>(INITIAL_PROGRESS);
  const [hits, setHits] = useState<BigSearchHit[]>([]);
  const [expandedHitId, setExpandedHitId] = useState<string | null>(null);
  const [hitsDisplayLimit, setHitsDisplayLimit] = useState(120);
  const [generatingDemo, setGeneratingDemo] = useState(false);

  // In-memory session File objects (for <input type="file"> / demo instant re-search)
  const sessionFilesRef = useRef<Map<string, File>>(new Map());
  const workersRef = useRef<Worker[]>([]);
  const cancelFlagRef = useRef(false);
  const activeJobIdRef = useRef('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  // Load persisted catalog metadata on mount
  useEffect(() => {
    let alive = true;
    loadCatalogMetas().then((metas) => {
      if (!alive) return;
      metas.sort((a, b) => a.relativePath.localeCompare(b.relativePath, 'ar'));
      setCatalog(metas);
      setSelectedIds(new Set(metas.map((m) => m.id)));
    });
    return () => {
      alive = false;
      workersRef.current.forEach((w) => w.terminate());
      workersRef.current = [];
    };
  }, []);

  // Pre-index existing entities for O(1) instant hit-to-entity matching
  const entityLookup = useMemo(() => {
    const byCompact = new Map<string, Entity>();
    const byName = new Map<string, Entity>();
    entities.forEach((e) => {
      if (e.identifiers.nationalId) {
        byCompact.set(compactId(e.identifiers.nationalId), e);
      }
      if (e.identifiers.passport) {
        byCompact.set(compactId(e.identifiers.passport), e);
      }
      if (e.identifiers.code) {
        byCompact.set(compactId(e.identifiers.code), e);
      }
      e.identifiers.phones.forEach((p) => {
        const c = compactId(p);
        if (c.length >= 7) byCompact.set(c, e);
      });
      if (e.core.name) byName.set(normalizeText(e.core.name), e);
      if (e.core.nameEn) byName.set(normalizeText(e.core.nameEn), e);
    });
    return { byCompact, byName };
  }, [entities]);

  const findMatchingEntity = (hit: BigSearchHit): Entity | null => {
    for (const val of Object.values(hit.fields)) {
      const c = compactId(val);
      if (c.length >= 6 && entityLookup.byCompact.has(c)) {
        return entityLookup.byCompact.get(c)!;
      }
      const n = normalizeText(val);
      if (n.length >= 4 && entityLookup.byName.has(n)) {
        return entityLookup.byName.get(n)!;
      }
    }
    return null;
  };

  const totalSizeBytes = useMemo(
    () => catalog.reduce((sum, f) => sum + f.sizeBytes, 0),
    [catalog]
  );

  const filteredCatalog = useMemo(() => {
    const q = normalizeText(catalogFilter);
    if (!q) return catalog;
    return catalog.filter(
      (f) =>
        normalizeText(f.name).includes(q) ||
        normalizeText(f.relativePath).includes(q) ||
        normalizeText(f.ext).includes(q)
    );
  }, [catalog, catalogFilter]);

  const mergeIntoCatalog = (incoming: ExternalDbFileMeta[]) => {
    setCatalog((prev) => {
      const map = new Map(prev.map((m) => [m.id, m]));
      incoming.forEach((m) => map.set(m.id, m));
      return Array.from(map.values()).sort((a, b) =>
        a.relativePath.localeCompare(b.relativePath, 'ar')
      );
    });
    setSelectedIds((prev) => {
      const next = new Set(prev);
      incoming.forEach((m) => next.add(m.id));
      return next;
    });
  };

  const handlePickFolder = async () => {
    if (supportsDirectoryPicker()) {
      try {
        onNotify('جارٍ فحص المجلد واستخراج قائمة الملفات...');
        const picked = await pickFolderWithHandles();
        if (picked.length === 0) {
          onNotify('لم يتم العثور على قواعد بيانات مدعومة (Excel / SQLite / Access / SQL / CSV / JSON / XML / TXT) داخل المجلد.');
          return;
        }
        picked.forEach(({ meta, file }) => sessionFilesRef.current.set(meta.id, file));
        await saveCatalogEntries(picked.map(({ meta, handle }) => ({ meta, handle })));
        mergeIntoCatalog(picked.map((p) => p.meta));
        onNotify(`تم ربط ${picked.length.toLocaleString('ar-EG')} قاعدة بيانات بنجاح (محفوظة للبحث الدائم).`);
        return;
      } catch (err) {
        // User canceled or iframe blocked showDirectoryPicker -> fallback gracefully
        if ((err as DOMException)?.name === 'AbortError') return;
      }
    }
    folderInputRef.current?.click();
  };

  const handleFilesSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const built = buildMetasFromFileList(files);
    if (built.length === 0) {
      onNotify('يرجى اختيار ملفات مدعومة: Excel (.xlsx/.xls)، SQLite (.sqlite/.db)، Access (.mdb/.accdb)، SQL (.sql)، CSV/TSV، JSON/JSONL، XML، أو TXT.');
      e.target.value = '';
      return;
    }
    built.forEach(({ meta, file }) => sessionFilesRef.current.set(meta.id, file));
    mergeIntoCatalog(built.map((b) => b.meta));
    saveCatalogEntries(built.map(({ meta }) => ({ meta })));
    onNotify(`تمت إضافة ${built.length.toLocaleString('ar-EG')} قاعدة بيانات جاهزة للبحث.`);
    e.target.value = '';
  };

  const handleLoadDemo = async () => {
    setGeneratingDemo(true);
    try {
      const demos = await generateDemoBigDatabases();
      demos.forEach(({ meta, file }) => sessionFilesRef.current.set(meta.id, file));
      await saveCatalogEntries(demos.map(({ meta, blob }) => ({ meta, demoBlob: blob })));
      mergeIntoCatalog(demos.map((d) => d.meta));
      onNotify('تم توليد قواعد تجريبية متعددة الصيغ (CSV + Excel + SQL + SQLite) جاهزة للبحث الفوري.');
    } finally {
      setGeneratingDemo(false);
    }
  };

  const handleRemoveFile = async (id: string) => {
    sessionFilesRef.current.delete(id);
    await removeCatalogEntry(id);
    setCatalog((prev) => prev.filter((f) => f.id !== id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const handleClearCatalog = async () => {
    if (progress.running) handleStopSearch();
    sessionFilesRef.current.clear();
    await clearAllCatalogEntries();
    setCatalog([]);
    setSelectedIds(new Set());
    setHits([]);
    setProgress(INITIAL_PROGRESS);
    onNotify('تم تفريغ قائمة قواعد البيانات.');
  };

  const handleStopSearch = () => {
    cancelFlagRef.current = true;
    const jobId = activeJobIdRef.current;
    workersRef.current.forEach((w) => {
      try {
        w.postMessage({ type: 'cancel', jobId });
        w.terminate();
      } catch {
        // ignore
      }
    });
    workersRef.current = [];
    setProgress((prev) => ({ ...prev, running: false, cancelled: true }));
  };

  const handleStartSearch = async () => {
    const cleanQuery = query.trim();
    if (!cleanQuery) {
      onNotify('أدخل كلمة البحث أو رقم الهاتف أو الرقم القومي أولاً.');
      return;
    }

    const targets = catalog.filter((f) => selectedIds.has(f.id));
    if (targets.length === 0) {
      onNotify('اربط مجلداً أو أضف ملفات وحدد قاعدة بيانات واحدة على الأقل.');
      return;
    }

    // Stop any previous run
    handleStopSearch();
    cancelFlagRef.current = false;

    const jobId = generateId('bigjob');
    activeJobIdRef.current = jobId;
    const startedAt = performance.now();
    const totalBytes = targets.reduce((s, f) => s + f.sizeBytes, 0);

    setHits([]);
    setExpandedHitId(null);
    setHitsDisplayLimit(120);
    setProgress({
      running: true,
      filesTotal: targets.length,
      filesDone: 0,
      bytesRead: 0,
      bytesTotal: totalBytes,
      rowsScanned: 0,
      hitsTotal: 0,
      elapsedMs: 0,
      skippedCount: 0,
      errorCount: 0,
      cancelled: false,
    });

    // Spawn Web Worker pool (runs chunked streaming off the main UI thread!)
    const poolSize = Math.max(1, Math.min(workerCount, targets.length));
    const workers: Worker[] = Array.from({ length: poolSize }, () =>
      new Worker(new URL('../workers/bigSearch.worker.ts', import.meta.url), {
        type: 'module',
      })
    );
    workersRef.current = workers;

    let queueIdx = 0;
    let totalHitsCollected = 0;
    let accumulatedRows = 0;
    let accumulatedBytes = 0;
    let filesCompleted = 0;
    let skipped = 0;
    let errors = 0;

    // Throttled UI state flusher keeps React fast at 60fps even with millions of rows/sec
    let pendingHits: BigSearchHit[] = [];
    const flushTimer = window.setInterval(() => {
      if (pendingHits.length > 0) {
        const chunk = pendingHits;
        pendingHits = [];
        setHits((prev) => {
          if (prev.length >= globalHitCap) return prev;
          return prev.concat(chunk.slice(0, globalHitCap - prev.length));
        });
      }
      setProgress({
        running: true,
        filesTotal: targets.length,
        filesDone: filesCompleted,
        bytesRead: accumulatedBytes,
        bytesTotal: totalBytes,
        rowsScanned: accumulatedRows,
        hitsTotal: totalHitsCollected,
        elapsedMs: performance.now() - startedAt,
        skippedCount: skipped,
        errorCount: errors,
        cancelled: cancelFlagRef.current,
      });
    }, 100);

    const runNextOnWorker = async (worker: Worker): Promise<void> => {
      while (!cancelFlagRef.current && totalHitsCollected < globalHitCap) {
        const myIdx = queueIdx++;
        if (myIdx >= targets.length) break;

        const meta = targets[myIdx];
        const file = await resolveFileForSearch(meta, sessionFilesRef.current);
        if (!file) {
          skipped++;
          filesCompleted++;
          accumulatedBytes += meta.sizeBytes;
          continue;
        }
        // Cache resolved File object in session map for instant repeat searches
        sessionFilesRef.current.set(meta.id, file);

        const remainingCap = Math.max(1, Math.min(maxHitsPerFile, globalHitCap - totalHitsCollected));

        // Route binary databases (Excel, SQLite, Access) to in-browser format engines
        if (isBinaryDbFormat(meta.name)) {
          const res = await searchBinaryDatabaseFile({
            fileId: meta.id,
            fileName: meta.name,
            relativePath: meta.relativePath,
            file,
            query: cleanQuery,
            mode: queryMode,
            columnFilter: columnFilter.trim() || undefined,
            maxHits: remainingCap,
            isCancelled: () => cancelFlagRef.current,
          });
          accumulatedBytes += meta.sizeBytes;
          accumulatedRows += res.rowsScanned;
          if (res.error) {
            errors++;
          }
          if (res.hits.length > 0) {
            const allowed = Math.max(0, globalHitCap - totalHitsCollected);
            const slice = res.hits.slice(0, allowed);
            totalHitsCollected += slice.length;
            pendingHits.push(...slice);
          }
          filesCompleted++;
          continue;
        }

        await new Promise<void>((resolve) => {
          const onMsg = (ev: MessageEvent) => {
            const msg = ev.data;
            if (!msg || msg.jobId !== jobId || msg.fileId !== meta.id) return;
            if (msg.type === 'progress') {
              accumulatedBytes += msg.deltaBytes || 0;
              accumulatedRows += msg.deltaRows || 0;
            } else if (msg.type === 'hits') {
              const incoming: BigSearchHit[] = msg.hits || [];
              const allowed = Math.max(0, globalHitCap - totalHitsCollected);
              const slice = incoming.slice(0, allowed);
              totalHitsCollected += slice.length;
              pendingHits.push(...slice);
              if (totalHitsCollected >= globalHitCap) {
                worker.postMessage({ type: 'cancel', jobId });
              }
            } else if (msg.type === 'file_done') {
              filesCompleted++;
              worker.removeEventListener('message', onMsg);
              resolve();
            } else if (msg.type === 'file_error') {
              errors++;
              filesCompleted++;
              worker.removeEventListener('message', onMsg);
              resolve();
            }
          };
          worker.addEventListener('message', onMsg);
          worker.postMessage({
            type: 'search',
            jobId,
            fileId: meta.id,
            fileName: meta.name,
            relativePath: meta.relativePath,
            file,
            query: cleanQuery,
            mode: queryMode,
            columnFilter: columnFilter.trim() || undefined,
            maxHits: remainingCap,
          });
        });
      }
    };

    try {
      await Promise.all(workers.map((w) => runNextOnWorker(w)));
    } finally {
      window.clearInterval(flushTimer);
      workers.forEach((w) => w.terminate());
      workersRef.current = [];
      if (pendingHits.length > 0) {
        const finalChunk = pendingHits;
        setHits((prev) => {
          if (prev.length >= globalHitCap) return prev;
          return prev.concat(finalChunk.slice(0, globalHitCap - prev.length));
        });
      }
      setProgress({
        running: false,
        filesTotal: targets.length,
        filesDone: filesCompleted,
        bytesRead: accumulatedBytes,
        bytesTotal: totalBytes,
        rowsScanned: accumulatedRows,
        hitsTotal: totalHitsCollected,
        elapsedMs: performance.now() - startedAt,
        skippedCount: skipped,
        errorCount: errors,
        cancelled: cancelFlagRef.current,
      });
    }
  };

  const handleExportResultsCsv = () => {
    if (hits.length === 0) return;
    const allCols = new Set<string>();
    hits.forEach((h) => Object.keys(h.fields).forEach((k) => allCols.add(k)));
    const cols = Array.from(allCols);
    const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['الملف', 'الجدول / الورقة', 'المسار', 'رقم الصف', 'العمود المطابق', ...cols].map(esc).join(',');
    const rows = hits.map((h) =>
      [h.fileName, h.subSource || '', h.relativePath, String(h.rowNumber), h.matchedColumn, ...cols.map((c) => h.fields[c] || '')]
        .map(esc)
        .join(',')
    );
    const bom = '\uFEFF';
    const blob = new Blob([bom + [header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `نتائج_البحث_المتعدد_${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`تم تصدير ${hits.length} نتيجة إلى ملف CSV.`);
  };

  const toggleAllVisible = () => {
    const allSelected =
      filteredCatalog.length > 0 && filteredCatalog.every((f) => selectedIds.has(f.id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      filteredCatalog.forEach((f) => {
        if (allSelected) next.delete(f.id);
        else next.add(f.id);
      });
      return next;
    });
  };

  const pct =
    progress.bytesTotal > 0
      ? Math.min(100, Math.round((progress.bytesRead / progress.bytesTotal) * 100))
      : progress.filesTotal > 0
      ? Math.min(100, Math.round((progress.filesDone / progress.filesTotal) * 100))
      : 0;

  const rowsPerSec =
    progress.elapsedMs > 50 ? Math.round((progress.rowsScanned / progress.elapsedMs) * 1000) : 0;

  const visibleCatalog = filteredCatalog.slice(0, catalogPageLimit);
  const visibleHits = hits.slice(0, hitsDisplayLimit);

  return (
    <div className="space-y-6">
      {/* Hidden multi-file and directory fallback inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={FILE_INPUT_ACCEPT}
        onChange={handleFilesSelected}
        className="hidden"
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory=""
        onChange={handleFilesSelected}
        className="hidden"
      />

      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold text-[#0f1f3d] flex items-center gap-2.5">
            <HardDrive size={24} className="text-[#b48a3e]" />
            البحث المتدفق في قواعد البيانات المتعددة
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            يدعم البحث الموحّد في 1,000+ قاعدة بيانات بصيغ متعددة: <strong>Excel</strong> (.xlsx/.xls)، <strong>SQLite</strong> (.sqlite/.db)، <strong>Access</strong> (.mdb/.accdb)، <strong>SQL</strong> (.sql)، <strong>CSV/TSV</strong>، <strong>JSON/JSONL</strong>، <strong>XML</strong>، و<strong>TXT/LOG</strong> — محلياً دون رفع أي بيانات.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleLoadDemo}
            disabled={generatingDemo}
            className="flex items-center gap-2 px-3.5 py-2 text-xs font-bold text-[#7c5819] bg-[#f6eedd] border border-[#b48a3e]/50 hover:bg-[#efe2c6] rounded-lg transition-colors whitespace-nowrap"
          >
            <Sparkles size={14} />
            {generatingDemo ? 'جارٍ التوليد...' : 'بيانات اختبار (CSV + Excel + SQL + SQLite)'}
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#0f1f3d] bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <FilePlus size={14} />
            إضافة ملفات متعددة
          </button>
          <button
            type="button"
            onClick={handlePickFolder}
            className="flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[#0f1f3d] hover:bg-[#172d54] rounded-lg transition-colors whitespace-nowrap"
          >
            <FolderOpen size={14} />
            ربط مجلد كامل (+1000 ملف)
          </button>
        </div>
      </div>

      {/* Search Control Panel */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search size={17} className="absolute start-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !progress.running) handleStartSearch();
              }}
              placeholder="ابحث بالاسم، الرقم القومي، رقم الهاتف (مثال: 01119044521 أو سعاد حسن)..."
              className="w-full h-11 ps-10 pe-4 rounded-xl border border-slate-300 text-sm focus:border-[#b48a3e]"
            />
          </div>

          <input
            type="text"
            value={columnFilter}
            onChange={(e) => setColumnFilter(e.target.value)}
            placeholder="تصفية بعمود محدد (اختياري)"
            className="h-11 px-3.5 rounded-xl border border-slate-300 text-sm lg:w-52"
          />

          {progress.running ? (
            <button
              type="button"
              onClick={handleStopSearch}
              className="h-11 px-6 flex items-center justify-center gap-2 text-sm font-bold text-white bg-rose-700 hover:bg-rose-800 rounded-xl whitespace-nowrap shrink-0"
            >
              <Square size={15} />
              إيقاف فوري
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStartSearch}
              className="h-11 px-6 flex items-center justify-center gap-2 text-sm font-bold text-white bg-[#0f1f3d] hover:bg-[#172d54] rounded-xl whitespace-nowrap shrink-0"
            >
              <Search size={15} />
              بحث في {selectedIds.size.toLocaleString('ar-EG')} قاعدة
            </button>
          )}
        </div>

        {/* Advanced Options Row */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-100 text-xs">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                ['any', 'أي كلمة (OR)'],
                ['all', 'جميع الكلمات (AND)'],
                ['exact', 'عبارة مطابقة'],
                ['compact', 'هاتف / رقم (تجاهل الفواصل)'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setQueryMode(m)}
                className={`px-3 py-1.5 rounded-md font-semibold transition-colors whitespace-nowrap ${
                  queryMode === m ? 'bg-white text-[#0f1f3d] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-slate-600">
            <label className="flex items-center gap-1.5">
              <span>المعالجة المتوازية:</span>
              <select
                value={workerCount}
                onChange={(e) => setWorkerCount(Number(e.target.value))}
                className="h-8 px-2 rounded-md border border-slate-300 text-xs font-mono"
              >
                <option value={2}>2 Workers</option>
                <option value={4}>4 Workers</option>
                <option value={8}>8 Workers</option>
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              <span>حد النتائج لكل ملف:</span>
              <select
                value={maxHitsPerFile}
                onChange={(e) => setMaxHitsPerFile(Number(e.target.value))}
                className="h-8 px-2 rounded-md border border-slate-300 text-xs font-mono"
              >
                <option value={50}>50</option>
                <option value={100}>100</option>
                <option value={500}>500</option>
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              <span>الحد الإجمالي:</span>
              <select
                value={globalHitCap}
                onChange={(e) => setGlobalHitCap(Number(e.target.value))}
                className="h-8 px-2 rounded-md border border-slate-300 text-xs font-mono"
              >
                <option value={500}>500</option>
                <option value={1000}>1,000</option>
                <option value={5000}>5,000</option>
              </select>
            </label>
          </div>
        </div>
      </div>

      {/* Live Streaming Progress Panel */}
      {(progress.running || progress.filesTotal > 0) && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#0f1f3d] flex items-center gap-2">
              <Layers size={15} className="text-[#b48a3e]" />
              {progress.running
                ? 'جارٍ المسح المتدفق عبر الملفات...'
                : progress.cancelled
                ? 'تم إيقاف البحث بناءً على طلبك'
                : 'اكتمل المسح المتدفق'}
            </span>
            <span className="font-mono tabular-nums font-semibold text-slate-700">
              {pct}% · {(progress.elapsedMs / 1000).toFixed(2)}s
            </span>
          </div>

          <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-150 ${
                progress.cancelled ? 'bg-amber-600' : 'bg-[#0f1f3d]'
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 text-xs">
            <div className="bg-slate-50 rounded-lg p-3">
              <div className="text-slate-500">الملفات المفحوصة</div>
              <div className="text-base font-bold font-mono tabular-nums text-[#0f1f3d] mt-0.5">
                {progress.filesDone.toLocaleString('en-US')} / {progress.filesTotal.toLocaleString('en-US')}
              </div>
            </div>
            <div className="bg-slate-50 rounded-lg p-3">
              <div className="text-slate-500">الصفوف المقروءة</div>
              <div className="text-base font-bold font-mono tabular-nums text-[#0f1f3d] mt-0.5">
                {progress.rowsScanned.toLocaleString('en-US')}
              </div>
            </div>
            <div className="bg-slate-50 rounded-lg p-3">
              <div className="text-slate-500">السرعة والحجم</div>
              <div className="text-sm font-bold font-mono tabular-nums text-[#0f1f3d] mt-0.5">
                {rowsPerSec.toLocaleString('en-US')} صف/ث · {formatBytes(progress.bytesRead)}
              </div>
            </div>
            <div className="bg-[#f6eedd]/60 rounded-lg p-3">
              <div className="text-[#7c5819]">التطابقات المكتشفة</div>
              <div className="text-base font-bold font-mono tabular-nums text-[#7c5819] mt-0.5">
                {progress.hitsTotal.toLocaleString('en-US')}
              </div>
            </div>
          </div>

          {(progress.skippedCount > 0 || progress.errorCount > 0) && (
            <div className="flex items-center gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              <AlertCircle size={14} className="shrink-0" />
              <span>
                {progress.skippedCount > 0 &&
                  `تم تخطي ${progress.skippedCount} ملف يحتاج إعادة تحديد المجلد (بسبب صلاحية المتصفح للجلسة). `}
                {progress.errorCount > 0 && `حدث خطأ في قراءة ${progress.errorCount} ملف.`}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Mounted Databases Catalog (Collapsible for crisp workspace) */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setCatalogExpanded((p) => !p)}
            className="flex items-center gap-2 text-sm font-bold text-[#0f1f3d]"
          >
            <Database size={16} className="text-[#b48a3e]" />
            <span>
              فهرس قواعد البيانات المربوطة ({catalog.length.toLocaleString('en-US')} ملف · {formatBytes(totalSizeBytes)})
            </span>
            {catalogExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>

          {catalog.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleAllVisible}
                className="text-xs font-semibold text-[#0f1f3d] hover:text-[#9a732f] px-2.5 py-1 rounded-md hover:bg-slate-200/70"
              >
                تحديد / إلغاء تحديد الكل
              </button>
              <button
                type="button"
                onClick={handleClearCatalog}
                className="text-xs font-semibold text-rose-700 hover:bg-rose-50 px-2.5 py-1 rounded-md flex items-center gap-1"
              >
                <Trash2 size={13} />
                تفريغ القائمة
              </button>
            </div>
          )}
        </div>

        {catalogExpanded && (
          <div className="p-4 space-y-3">
            {catalog.length === 0 ? (
              <div className="py-10 text-center space-y-3">
                <HardDrive size={32} className="mx-auto text-slate-300" />
                <div className="text-sm font-bold text-[#0f1f3d]">لا توجد قواعد بيانات مربوطة بعد</div>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  اضغط «ربط مجلد كامل (+1000 ملف)» لقراءة جميع ملفات CSV / JSONL / TXT من القرص مباشرةً، أو جرّب البيانات الاختبارية (100,000 سجل) لقياس الأداء فوراً.
                </p>
              </div>
            ) : (
              <>
                {catalog.length > 8 && (
                  <input
                    type="text"
                    value={catalogFilter}
                    onChange={(e) => setCatalogFilter(e.target.value)}
                    placeholder="تصفية قائمة الملفات بالاسم أو المجلد أو الامتداد..."
                    className="w-full sm:w-96 h-9 px-3 rounded-lg border border-slate-200 text-xs"
                  />
                )}
                <div className="max-h-60 overflow-y-auto border border-slate-100 rounded-xl divide-y divide-slate-100">
                  {visibleCatalog.map((meta) => {
                    const checked = selectedIds.has(meta.id);
                    const hasLiveAccess =
                      sessionFilesRef.current.has(meta.id) ||
                      meta.hasPersistentHandle ||
                      meta.isDemo;
                    return (
                      <div
                        key={meta.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs hover:bg-slate-50"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(meta.id)) next.delete(meta.id);
                              else next.add(meta.id);
                              return next;
                            })
                          }
                          className="flex items-center gap-2.5 text-start min-w-0 flex-1"
                        >
                          {checked ? (
                            <CheckSquare size={15} className="text-[#0f1f3d] shrink-0" />
                          ) : (
                            <UncheckedIcon size={15} className="text-slate-300 shrink-0" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-[#0f1f3d] truncate">{meta.name}</div>
                            <div className="text-[11px] text-slate-500 truncate" dir="ltr">
                              {meta.relativePath}
                            </div>
                          </div>
                        </button>

                        <div className="flex items-center gap-3 shrink-0">
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded font-mono ${getFormatInfo(meta.ext).badgeClass}`}
                          >
                            {getFormatInfo(meta.ext).label}
                          </span>
                          <span
                            className={`text-[10.5px] font-semibold ${
                              hasLiveAccess ? 'text-emerald-800' : 'text-amber-700'
                            }`}
                          >
                            {meta.isDemo
                              ? 'تجريبي محفوظ'
                              : meta.hasPersistentHandle
                              ? 'مقبض دائم'
                              : sessionFilesRef.current.has(meta.id)
                              ? 'جاهز بالجلسة'
                              : 'يلزم إعادة الربط'}
                          </span>
                          <span className="font-mono tabular-nums text-slate-600 min-w-[66px] text-end">
                            {formatBytes(meta.sizeBytes)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveFile(meta.id)}
                            title="إزالة من القائمة"
                            className="p-1 text-slate-400 hover:text-rose-700 rounded"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {filteredCatalog.length > catalogPageLimit && (
                  <div className="text-center pt-1">
                    <button
                      type="button"
                      onClick={() => setCatalogPageLimit((l) => l + 200)}
                      className="text-xs font-semibold text-[#0f1f3d] hover:text-[#9a732f] underline"
                    >
                      عرض المزيد ({(filteredCatalog.length - catalogPageLimit).toLocaleString('en-US')} ملف متبقٍ)
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </section>

      {/* Search Results Table */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-[#0f1f3d]">
            النتائج ({hits.length.toLocaleString('en-US')})
          </h2>
          {hits.length > 0 && (
            <button
              type="button"
              onClick={handleExportResultsCsv}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0f1f3d] bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
            >
              <Download size={13} />
              تصدير النتائج (CSV)
            </button>
          )}
        </div>

        {hits.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">
            {progress.running
              ? 'جارٍ قراءة الملفات والبحث عن أول تطابق...'
              : 'أدخل عبارة البحث واضغط «بحث» لعرض النتائج المتدفقة من جميع القواعد.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {visibleHits.map((hit) => {
              const matchedEntity = findMatchingEntity(hit);
              const expanded = expandedHitId === hit.id;
              const fieldEntries = Object.entries(hit.fields);
              return (
                <div key={hit.id} className="p-4 hover:bg-slate-50/70 transition-colors space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded font-mono ${getFormatInfo(hit.fileName).badgeClass}`}
                        >
                          {getFormatInfo(hit.fileName).label}
                        </span>
                        <span className="font-bold text-[#0f1f3d] font-mono">{hit.fileName}</span>
                        {hit.subSource && (
                          <>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span className="text-[#0f1f3d] font-semibold">{hit.subSource}</span>
                          </>
                        )}
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="text-slate-500 font-mono tabular-nums">صف #{hit.rowNumber.toLocaleString('en-US')}</span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="text-[#8c6724] font-semibold">تطابق في: {hit.matchedColumn}</span>
                      </div>

                      <div className="text-sm text-slate-800 leading-relaxed break-words">
                        <HighlightText text={hit.fields[hit.matchedColumn] || hit.rawLine} query={query} />
                      </div>

                      {/* Quick secondary fields preview */}
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                        {fieldEntries
                          .filter(([k]) => k !== hit.matchedColumn)
                          .slice(0, 4)
                          .map(([k, v]) => (
                            <span key={k}>
                              <strong className="text-slate-600">{k}:</strong>{' '}
                              <HighlightText text={v || '—'} query={query} />
                            </span>
                          ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setExpandedHitId(expanded ? null : hit.id)}
                        className="px-2.5 py-1.5 text-xs font-semibold text-slate-600 border border-slate-200 hover:bg-slate-100 rounded-lg"
                      >
                        {expanded ? 'إخفاء الأعمدة' : `كل الأعمدة (${fieldEntries.length})`}
                      </button>

                      {matchedEntity ? (
                        <>
                          <button
                            type="button"
                            onClick={() => onJumpToEntity(matchedEntity.core.id)}
                            className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#0f1f3d] underline decoration-[#b48a3e]"
                          >
                            {matchedEntity.core.name}
                            <ExternalLink size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onAttachHitToEntity(matchedEntity.core.id, hit)}
                            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#b48a3e] hover:bg-[#9a732f] rounded-lg"
                          >
                            <Link2 size={13} />
                            إلحاق بالملف
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onCreateEntityFromHit(hit)}
                          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#0f1f3d] hover:bg-[#172d54] rounded-lg"
                        >
                          <UserPlus size={13} />
                          إضافة ككيان
                        </button>
                      )}
                    </div>
                  </div>

                  {expanded && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2 border-t border-slate-100">
                      {fieldEntries.map(([k, v]) => (
                        <div key={k} className="bg-slate-50 rounded-lg px-3 py-2 text-xs">
                          <div className="text-[11px] font-semibold text-slate-500">{k}</div>
                          <div className="text-slate-900 mt-0.5 break-words">
                            <HighlightText text={v || '—'} query={query} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {hits.length > hitsDisplayLimit && (
              <div className="p-4 text-center">
                <button
                  type="button"
                  onClick={() => setHitsDisplayLimit((l) => l + 200)}
                  className="text-xs font-bold text-[#0f1f3d] hover:text-[#9a732f] underline"
                >
                  عرض المزيد من النتائج ({(hits.length - hitsDisplayLimit).toLocaleString('en-US')} متبقية)
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Subtle architectural capacity note */}
      <p className="text-[11px] text-slate-500 leading-relaxed">
        ملاحظة تقنية: تُقرأ ملفات CSV/TSV/JSONL/SQL/XML/TXT بتدفق مجزأ (4MB) داخل Web Workers متوازية، بينما تُفحص ملفات Excel (.xlsx/.xls/.ods) عبر SheetJS، وقواعد SQLite (.sqlite/.db) عبر sql.js WebAssembly، وقواعد Access (.mdb/.accdb) عبر mdb-reader محلياً بالكامل داخل الجهاز دون رفع أي بيانات.
      </p>
    </div>
  );
}
