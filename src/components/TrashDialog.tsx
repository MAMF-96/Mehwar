import { useState } from 'react';
import { TrashItem } from '../types/schema';
import { formatDateAr } from '../utils/text';
import { ConfirmDialog, Dialog } from './Dialog';

interface TrashDialogProps {
  trash: TrashItem[];
  onRestore: (entityId: string) => void;
  /** Removes the given items for good. */
  onPurge: (entityIds: string[]) => void;
  onClose: () => void;
}

export function TrashDialog({ trash, onRestore, onPurge, onClose }: TrashDialogProps) {
  const [purging, setPurging] = useState<TrashItem[] | null>(null);
  return (
    <Dialog label="المحذوفات" onClose={onClose}>
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-4 max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-bold text-[#0f1f3d]">المحذوفات ({trash.length})</h3>
          <button type="button" autoFocus onClick={onClose} className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-lg">
            إغلاق
          </button>
        </div>
        {trash.length === 0 && <p className="text-sm text-slate-500">لا توجد سجلات محذوفة.</p>}
        <ul className="divide-y divide-slate-100">
          {trash.map((item) => (
            <li key={item.entity.core.id} className="py-3 flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-[#0f1f3d]">{item.entity.core.name}</div>
                <div className="text-xs text-slate-500">
                  حُذف في {formatDateAr(item.deletedAt)} · {item.relations.length} رابط
                </div>
              </div>
              <div className="flex gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onRestore(item.entity.core.id)}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0f1f3d] hover:bg-[#172d54] rounded-lg"
                >
                  استعادة
                </button>
                <button
                  type="button"
                  onClick={() => setPurging([item])}
                  className="px-3 py-1.5 text-xs font-semibold text-rose-700 border border-rose-200 hover:bg-rose-50 rounded-lg"
                >
                  حذف نهائي
                </button>
              </div>
            </li>
          ))}
        </ul>
        {trash.length > 1 && (
          <button type="button" onClick={() => setPurging(trash)} className="text-xs font-semibold text-rose-700 hover:underline">
            تفريغ المحذوفات
          </button>
        )}
      </div>
      {purging && (
        <ConfirmDialog
          title={purging.length === 1 ? `حذف «${purging[0].entity.core.name}» نهائياً؟` : `حذف ${purging.length} سجل نهائياً؟`}
          message="ستُمحى البيانات والروابط ولا يمكن استعادتها بعد قفل البرنامج."
          confirmLabel="تأكيد الحذف النهائي"
          onConfirm={() => {
            onPurge(purging.map((t) => t.entity.core.id));
            setPurging(null);
          }}
          onClose={() => setPurging(null)}
        />
      )}
    </Dialog>
  );
}
