import { Pin, Trash2, Search, Clock } from 'lucide-react';
import { SearchHistoryItem } from '../types/schema';
import { formatDateTimeAr } from '../utils/text';

interface SearchHistoryViewProps {
  history: SearchHistoryItem[];
  onRerunQuery: (query: string) => void;
  onTogglePin: (id: string) => void;
  onDeleteItem: (id: string) => void;
  onClearAll: () => void;
}

export function SearchHistoryView({
  history,
  onRerunQuery,
  onTogglePin,
  onDeleteItem,
  onClearAll,
}: SearchHistoryViewProps) {
  const sorted = [...history].sort((a, b) => {
    const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
    if (pinDiff !== 0) return pinDiff;
    return b.timestamp.localeCompare(a.timestamp);
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold text-[#0f1f3d] flex items-center gap-2">
            <Clock size={22} className="text-[#9a732f]" />
            سجل البحث
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            عمليات البحث المحفوظة محلياً مع عدد النتائج وإمكانية التثبيت وإعادة التشغيل الفوري.
          </p>
        </div>
        {history.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="px-3.5 py-2 text-xs font-semibold text-rose-700 border border-rose-200 bg-rose-50 hover:bg-rose-100 rounded-lg"
          >
            مسح السجل بالكامل
          </button>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
        {sorted.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            سجل البحث فارغ. استخدم شريط البحث العلوي وستُحفظ عملياتك تلقائياً هنا.
          </div>
        ) : (
          sorted.map((item) => (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 hover:bg-slate-50/70">
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => onRerunQuery(item.query)}
                  className="text-sm font-bold text-[#0f1f3d] hover:text-[#9a732f] text-start flex items-center gap-2"
                >
                  <Search size={14} className="text-slate-400 shrink-0" />
                  <span className="truncate">{item.query}</span>
                </button>
                <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                  {formatDateTimeAr(item.timestamp)} · {item.resultCount} نتيجة
                  {item.pinned && <span className="text-[#9a732f] font-semibold"> · مثبت</span>}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onRerunQuery(item.query)}
                  className="px-3 py-1.5 text-xs font-semibold text-[#0f1f3d] bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  إعادة البحث
                </button>
                <button
                  type="button"
                  onClick={() => onTogglePin(item.id)}
                  title={item.pinned ? 'إلغاء التثبيت' : 'تثبيت'}
                  className={`p-2 rounded-lg transition-colors ${
                    item.pinned ? 'text-[#b48a3e] bg-[#f6eedd]' : 'text-slate-400 hover:bg-slate-100'
                  }`}
                >
                  <Pin size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteItem(item.id)}
                  title="حذف"
                  className="p-2 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded-lg"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
