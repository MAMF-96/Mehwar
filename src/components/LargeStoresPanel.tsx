import { useState } from 'react';
import { HardDrive, Trash2, X } from 'lucide-react';
import { BuildProgress, LargeStoreInfo } from '../utils/largeStore';
import { ConfirmDialog } from './Dialog';

const number = (n: number) => n.toLocaleString('en-US');
const gigabytes = (bytes: number) => `${(bytes / 1e9).toFixed(bytes < 1e9 ? 2 : 1)} GB`;

type Deletable = Pick<LargeStoreInfo, 'id' | 'name' | 'rows'>;

interface LargeStoresPanelProps {
  stores: LargeStoreInfo[];
  /** Ids of databases that were made with another key, before the program was set up again */
  unreadable: string[];
  building: (BuildProgress & { name: string }) | null;
  onCancel: () => void;
  onDelete: (store: Deletable) => void;
}

/** The databases that stay on the disk, and the progress of a new one. */
export function LargeStoresPanel({ stores, unreadable, building, onCancel, onDelete }: LargeStoresPanelProps) {
  const [deleting, setDeleting] = useState<Deletable | null>(null);
  if (stores.length === 0 && unreadable.length === 0 && !building) return null;
  return (
    <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
      <h2 className="text-base font-bold text-[#0f1f3d] flex items-center gap-2">
        <HardDrive size={16} className="text-[#9a732f]" />
        القواعد الكبيرة على هذا الجهاز
      </h2>
      <p className="text-xs text-slate-500">
        تبقى مشفرة على القرص ولا تُحمّل في الذاكرة. ابحث بأي كلمات من أي عمود وبأي ترتيب، أو برقم كامل. تُكمَل الكلمة الأخيرة وتُصحَّح الأخطاء الإملائية البسيطة، ويُجلب من تختاره مع عائلته إلى الخريطة.
        النسخة الاحتياطية لا تشملها: احتفظ بالملف الأصلي.
      </p>
      {building && (
        <div className="p-3 rounded-lg border border-[#b48a3e]/50 bg-[#f6eedd]/40 space-y-2" role="status">
          <div className="flex items-center justify-between gap-3 text-xs font-semibold text-[#0f1f3d]">
            <span className="truncate">
              جارٍ تجهيز {building.name}: {Math.floor(building.part * 100)}% · {number(building.rows)} صف
            </span>
            <button type="button" onClick={onCancel} className="flex items-center gap-1 text-rose-700 shrink-0">
              <X size={13} />
              إلغاء
            </button>
          </div>
          <progress value={building.part} max={1} className="w-full h-2" aria-label="تقدم التجهيز" />
          {building.needs > 1e9 && (
            <p className="text-xs text-slate-600">يحتاج التجهيز نحو {gigabytes(building.needs)} من القرص. تأكد أنها متاحة.</p>
          )}
          <p className="text-xs text-slate-600">أبقِ هذه الصفحة مفتوحة. القفل التلقائي متوقف حتى ينتهي التجهيز.</p>
        </div>
      )}
      <ul className="divide-y divide-slate-100">
        {[...stores, ...unreadable.map((id) => ({ id, name: 'قاعدة قديمة لا يفتحها مفتاح هذا البرنامج', rows: 0, bytes: null }))].map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
            <span className="min-w-0">
              <span className="font-semibold text-[#0f1f3d] truncate block">{s.name}</span>
              <span className="text-xs text-slate-500 tabular-nums">
                {s.bytes === null ? 'أُنشئت قبل إعداد البرنامج من جديد' : `${number(s.rows)} صف · ${gigabytes(s.bytes)}`}
              </span>
              {'index' in s || s.bytes === null || (
                <span className="text-xs text-rose-700 block">من إصدار سابق ولا يشملها البحث. استورد ملفها من جديد ثم احذف هذه النسخة.</span>
              )}
            </span>
            <button
              type="button"
              onClick={() => setDeleting(s)}
              aria-label={`حذف قاعدة ${s.name}`}
              className="p-2 text-rose-700 hover:bg-rose-50 rounded-lg shrink-0"
            >
              <Trash2 size={15} />
            </button>
          </li>
        ))}
      </ul>
      {deleting && (
        <ConfirmDialog
          title={`حذف قاعدة «${deleting.name}»؟`}
          message={`تُحذف القاعدة${deleting.rows ? ` (${number(deleting.rows)} صف)` : ''} من هذا الجهاز نهائياً، ولا يمكن التراجع. من جُلبوا منها إلى الخريطة يبقون.`}
          confirmLabel="حذف نهائي"
          onConfirm={() => {
            onDelete(deleting);
            setDeleting(null);
          }}
          onClose={() => setDeleting(null)}
        />
      )}
    </section>
  );
}
