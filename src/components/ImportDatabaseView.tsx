import { useCallback, useState, useMemo, ChangeEvent } from 'react';
import { Upload, Database, CheckCircle2 } from 'lucide-react';
import { Entity } from '../types/schema';
import {
  parseTabularData,
  previewEntityResolution,
  applyDatabaseImport,
  canBeLinkKey,
  isDefaultLinkKey,
} from '../utils/parser';
import { useAsync } from '../utils/useAsync';
import { ImportTable, readImportTables } from '../utils/bigDbFormats';

interface ImportDatabaseViewProps {
  entities: readonly Entity[];
  /** False when the data changed while the import was being prepared, so nothing was stored */
  onCommitImport: (before: readonly Entity[], updated: Entity[], summary: string) => Promise<boolean>;
}

export function ImportDatabaseView({ entities, onCommitImport }: ImportDatabaseViewProps) {
  const [rawText, setRawText] = useState('');
  const [sourceName, setSourceName] = useState('جدول منسوخ');
  // null = the user has not chosen, use the safe defaults
  const [selectedKeys, setSelectedKeys] = useState<string[] | null>(null);
  const [doneBanner, setDoneBanner] = useState<string | null>(null);
  const [readError, setReadError] = useState<string | null>(null);

  // Sheets or tables of an Excel, SQLite or Access file. Empty when the source is text.
  const [tables, setTables] = useState<ImportTable[]>([]);
  const [tableIndex, setTableIndex] = useState(0);
  const [reading, setReading] = useState(false);

  const table: ImportTable | undefined = tables[tableIndex];
  const parsed = useMemo(() => table ?? parseTabularData(rawText), [table, rawText]);
  const tooManyRows = table !== undefined && table.totalRows > table.rows.length;

  const effectiveLinkKeys = useMemo(
    () => parsed.headers.filter((h) => (selectedKeys ? selectedKeys.includes(h) : isDefaultLinkKey(h))),
    [parsed.headers, selectedKeys]
  );

  const { value: matched, done: matchingDone } = useAsync(
    useCallback(
      (signal: AbortSignal) => previewEntityResolution(parsed.rows, entities, effectiveLinkKeys, signal),
      [parsed.rows, entities, effectiveLinkKeys]
    )
  );
  const previews = (matchingDone && matched) || [];
  const [importing, setImporting] = useState(false);

  const matchedCount = previews.filter((p) => p.matchedEntityId || p.matchedRowIndex !== undefined).length;
  const newCount = previews.length - matchedCount;

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    setDoneBanner(null);
    setReadError(null);
    setReading(true);
    try {
      const found = await readImportTables(file);
      if (found.length === 0) throw new Error('لا توجد صفوف في الملف');
      setTables(found);
      setTableIndex(0);
      setRawText('');
      setSourceName(file.name);
      setSelectedKeys(null);
    } catch (err) {
      setReadError(`تعذرت قراءة الملف ${file.name}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setReading(false);
      input.value = '';
    }
  };

  const toggleKey = (header: string) => {
    setSelectedKeys(
      effectiveLinkKeys.includes(header)
        ? effectiveLinkKeys.filter((h) => h !== header)
        : [...effectiveLinkKeys, header]
    );
  };

  const handleImport = async () => {
    if (previews.length === 0 || tooManyRows || importing) return;
    setImporting(true);
    setReadError(null);
    const { updatedEntities, mergedCount, createdCount } = await applyDatabaseImport(
      entities,
      previews,
      table && table.name !== sourceName ? `${sourceName} — ${table.name}` : sourceName
    );
    const msg = `تم دمج ${mergedCount} سجل مع كيانات قائمة وإنشاء ${createdCount} كيان جديد مع الاحتفاظ بجميع الأعمدة (${parsed.headers.length} عمود).`;
    const stored = await onCommitImport(entities, updatedEntities, msg);
    setImporting(false);
    if (!stored) {
      setReadError('تغيّرت البيانات أثناء تجهيز الاستيراد، فلم يُحفظ شيء منه. اضغط زر الاستيراد مرة أخرى.');
      return;
    }
    setDoneBanner(msg);
    setRawText('');
    // The other sheets of the same file stay ready to import.
    setTables(tables.filter((t) => t !== table));
    setTableIndex(0);
    setSelectedKeys(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold text-[#0f1f3d]">استيراد قاعدة بيانات خارجية</h1>
          <p className="text-sm text-slate-600 mt-1">
            يقبل ملفات Excel وSQLite وAccess وCSV وJSON أو جدولاً منسوخاً بغض النظر عن الأعمدة — لا يتم حذف أي حقل غير معروف.
          </p>
        </div>
      </div>

      {doneBanner && (
        <div className="flex items-center gap-2.5 p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-900">
          <CheckCircle2 size={18} className="shrink-0" />
          <span>{doneBanner}</span>
        </div>
      )}

      {readError && (
        <div role="alert" className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-sm text-rose-800">
          {readError}
        </div>
      )}

      {/* Input Zone */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="text-xs font-semibold text-slate-700 block mb-1">اسم المصدر / الملف</span>
            <input
              type="text"
              value={sourceName}
              onChange={(e) => setSourceName(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
            />
          </label>
          <div className="flex items-end">
            <label className="w-full h-10 flex items-center justify-center gap-2 px-4 rounded-lg border border-dashed border-[#b48a3e] bg-[#f6eedd]/30 hover:bg-[#f6eedd]/60 text-xs font-semibold text-[#0f1f3d] cursor-pointer transition-colors">
              <Upload size={15} />
              {reading ? 'جارٍ قراءة الملف...' : 'اختر ملف Excel أو SQLite أو Access أو CSV أو JSON'}
              <input
                type="file"
                accept=".csv,.tsv,.json,.txt,.xlsx,.xls,.xlsm,.xlsb,.ods,.sqlite,.sqlite3,.db,.db3,.s3db,.sl3,.mdb,.accdb"
                disabled={reading}
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
          </div>
        </div>

        <label className="block">
          <span className="text-xs font-semibold text-slate-700 block mb-1">
            أو الصق البيانات الجدولية مباشرة (CSV / TSV / JSON)
          </span>
          <textarea
            rows={5}
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              setTables([]);
              setDoneBanner(null);
            }}
            placeholder="الاسم,الرقم القومي,رقم الهاتف,أي عمود إضافي..."
            className="w-full p-3 rounded-lg border border-slate-300 text-xs font-mono leading-relaxed"
          />
        </label>
      </div>

      {table && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <label className="block">
            <span className="text-xs font-semibold text-slate-700 block mb-1">الورقة أو الجدول المطلوب استيراده</span>
            <select
              value={tableIndex}
              onChange={(e) => {
                setTableIndex(Number(e.target.value));
                setSelectedKeys(null);
              }}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
            >
              {tables.map((t, i) => (
                <option key={t.name} value={i}>
                  {t.name} ({t.totalRows} صف)
                </option>
              ))}
            </select>
          </label>
          {tooManyRows && (
            <p role="alert" className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs font-semibold text-rose-800">
              الجدول أكبر من حد الاستيراد ({table.rows.length} صف). ابحث فيه من «قواعد البيانات الضخمة» وأضف الصفوف المطلوبة فقط.
            </p>
          )}
        </div>
      )}

      {/* Auto-Detected Columns & Link Keys Selection */}
      {parsed.headers.length > 0 && !tooManyRows && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#0f1f3d] flex items-center gap-2">
                <Database size={16} className="text-[#9a732f]" />
                مفاتيح الربط التلقائي ({parsed.headers.length} عمود مكتشف)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                الافتراضي: الرقم القومي والجواز والهاتف فقط. لا يُدمج صف مع شخص يختلف عنه في الرقم القومي. اختر الأعمدة المستخدمة لمطابقة الصفوف مع الكيانات الموجودة مسبقاً. تُفهرس جميع الأعمدة الأخرى تلقائياً داخل البحث الشامل ومحرك الربط التلقائي.
              </p>
            </div>
            <div className="text-xs tabular-nums text-slate-700 font-semibold">
              مطابق قائم: <span className="text-emerald-800">{matchedCount}</span> · كيان جديد:{' '}
              <span className="text-[#0f1f3d]">{newCount}</span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {parsed.headers.map((header) => {
              const checked = effectiveLinkKeys.includes(header);
              return (
                <button
                  key={header}
                  type="button"
                  disabled={!canBeLinkKey(header)}
                  title={canBeLinkKey(header) ? undefined : 'يشترك فيه الأقارب، فلا يصلح لدمج السجلات'}
                  onClick={() => toggleKey(header)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-50 ${
                    checked
                      ? 'bg-[#0f1f3d] text-white border-[#0f1f3d]'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {checked ? '✓ ' : ''}{header}
                </button>
              );
            })}
          </div>

          {/* Preview Table */}
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-xs min-w-[680px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="px-3 py-2.5 text-start font-semibold">قرار الربط الذكي</th>
                  {parsed.headers.slice(0, 6).map((h) => (
                    <th key={h} className="px-3 py-2.5 text-start font-semibold">
                      {h}
                    </th>
                  ))}
                  {parsed.headers.length > 6 && (
                    <th className="px-3 py-2.5 text-start font-semibold">
                      +{parsed.headers.length - 6} أعمدة أخرى
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {previews.slice(0, 12).map((p) => (
                  <tr key={p.rowIndex}>
                    <td className="px-3 py-2.5">
                      {p.matchedRowIndex !== undefined ? (
                        <span className="font-semibold text-emerald-800">
                          مكرر مع الصف {p.matchedRowIndex + 1} من نفس الملف
                        </span>
                      ) : p.matchedEntityId ? (
                        <div>
                          <span className="font-bold text-emerald-800">دمج مع: {p.matchedEntityName}</span>
                          <div className="text-[10px] text-slate-500">
                            بواسطة: {p.matchedKeys.join('، ')}
                          </div>
                        </div>
                      ) : (
                        <span className="font-semibold text-[#9a732f]">إنشاء كيان جديد</span>
                      )}
                    </td>
                    {parsed.headers.slice(0, 6).map((h) => (
                      <td key={h} className="px-3 py-2.5 text-slate-700 max-w-[160px] truncate">
                        {p.row[h] || '—'}
                      </td>
                    ))}
                    {parsed.headers.length > 6 && (
                      <td className="px-3 py-2.5 text-slate-400">محفوظة بالكامل</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void handleImport()}
              disabled={!matchingDone || importing}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-[#0f1f3d] hover:bg-[#172d54] rounded-lg disabled:opacity-60"
            >
              {importing ? 'جارٍ الاستيراد... ' : !matchingDone ? 'جارٍ مطابقة الصفوف... ' : ''}
              تنفيذ الدمج والاستيراد ({parsed.rows.length} صف)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
