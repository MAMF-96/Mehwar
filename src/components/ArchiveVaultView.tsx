import { useState } from 'react';
import { Archive, RotateCcw, Printer, Eye } from 'lucide-react';
import { ArchivedSnapshot, Entity, WorkspacePreset } from '../types/schema';
import { formatDateAr } from '../utils/text';
import { Avatar } from './Avatar';

interface ArchiveVaultViewProps {
  snapshots: ArchivedSnapshot[];
  preset?: WorkspacePreset;
  selectedSnapshotId?: string | null;
  onSelectSnapshotId: (id: string | null) => void;
  onReopenCase: (snapshotId: string) => void;
  onOpenReport: (snapshotId: string) => void;
  onViewFrozenEntity: (entity: Entity, snapshot: ArchivedSnapshot) => void;
}

export function ArchiveVaultView({
  snapshots,
  preset,
  selectedSnapshotId,
  onSelectSnapshotId,
  onReopenCase,
  onOpenReport,
  onViewFrozenEntity,
}: ArchiveVaultViewProps) {
  const active = snapshots.find((s) => s.id === selectedSnapshotId) || snapshots[0] || null;
  const [confirmReopen, setConfirmReopen] = useState(false);

  return (
    <div className="space-y-6">
      <div className="pb-5 border-b border-slate-200">
        <h1 className="text-2xl font-bold text-[#0f1f3d] flex items-center gap-2">
          <Archive size={22} className="text-[#9a732f]" />
          {preset?.labels.archiveVault || 'خزينة الأرشيف الكامل'}
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          لقطات كاملة للقراءة فقط من الملفات المغلقة تشمل الصور وخريطة العلاقات والخط الزمني.
        </p>
      </div>

      {snapshots.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
          لا توجد ملفات مؤرشفة بعد. عند تحويل حالة ملف إلى «منتهية / مغلقة» يمكنك أرشفته بالكامل من شاشة القضايا.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {snapshots.map((snap) => (
              <button
                key={snap.id}
                type="button"
                onClick={() => {
                  onSelectSnapshotId(snap.id);
                  setConfirmReopen(false);
                }}
                className={`w-full p-4 text-start transition-colors block ${
                  active?.id === snap.id ? 'bg-slate-50' : 'hover:bg-slate-50/60'
                }`}
              >
                <div className="text-xs text-slate-500 tabular-nums">
                  {snap.caseData.referenceNumber} · {formatDateAr(snap.archivedAt)}
                </div>
                <div className={`text-sm font-bold mt-1 ${active?.id === snap.id ? 'text-[#9a732f]' : 'text-[#0f1f3d]'}`}>
                  {snap.caseData.title}
                </div>
                <div className="text-xs text-slate-600 line-clamp-1 mt-1">{snap.outcome}</div>
              </button>
            ))}
          </div>

          <div className="lg:col-span-8">
            {active && (
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
                  <div>
                    <div className="text-xs text-slate-500 tabular-nums mb-1">
                      {active.caseData.referenceNumber} · أُرشف في {formatDateAr(active.archivedAt)} · للقراءة فقط
                    </div>
                    <h2 className="text-xl font-bold text-[#0f1f3d]">{active.caseData.title}</h2>
                  </div>
                  {!confirmReopen ? (
                    <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenReport(active.id)}
                      className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0f1f3d] border border-slate-300 rounded-lg hover:bg-slate-50"
                    >
                      <Printer size={14} />
                      تقرير PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReopen(true)}
                      className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0f1f3d] border border-slate-300 rounded-lg hover:bg-slate-50"
                    >
                      <RotateCcw size={14} />
                      إعادة فتح الملف
                    </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmReopen(false)}
                        className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-lg"
                      >
                        إلغاء
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onReopenCase(active.id);
                          setConfirmReopen(false);
                        }}
                        className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0f1f3d] rounded-lg"
                      >
                        تأكيد إعادة الفتح
                      </button>
                    </div>
                  )}
                </div>

                <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl">
                  <div className="text-xs font-semibold text-slate-500 mb-1">النتيجة / القرار الختامي</div>
                  <div className="text-sm font-bold text-[#0f1f3d]">{active.outcome}</div>
                </div>

                <p className="text-sm text-slate-700 leading-relaxed">{active.caseData.summary}</p>

                {/* Frozen Entities Grid */}
                <div>
                  <h3 className="text-xs font-bold text-[#0f1f3d] mb-3">
                    الأشخاص والكيانات وقت الأرشفة ({active.entitiesSnapshot.length})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {active.entitiesSnapshot.map((ent) => (
                      <button
                        key={ent.core.id}
                        type="button"
                        onClick={() => onViewFrozenEntity(ent, active)}
                        className="flex items-center gap-3 p-3 border border-slate-200 rounded-xl hover:border-[#b48a3e] text-start transition-colors"
                      >
                        <Avatar core={ent.core} size="sm" showRing={false} />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold text-slate-900 truncate">{ent.core.name}</div>
                          <div className="text-xs text-slate-500 truncate">{ent.core.roleLabel}</div>
                        </div>
                        <Eye size={14} className="text-slate-400 shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>

                {/* Frozen Relations Snapshot */}
                <div>
                  <h3 className="text-xs font-bold text-[#0f1f3d] mb-2">
                    لقطة شبكة العلاقات ({active.relationsSnapshot.length} رابط)
                  </h3>
                  {active.relationsSnapshot.length === 0 ? (
                    <p className="text-xs text-slate-500">لا توجد روابط مسجلة داخل هذا الملف.</p>
                  ) : (
                    <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                      {active.relationsSnapshot.map((r) => {
                        const s = active.entitiesSnapshot.find((e) => e.core.id === r.sourceId);
                        const t = active.entitiesSnapshot.find((e) => e.core.id === r.targetId);
                        return (
                          <li key={r.id} className="px-4 py-2.5 text-xs flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-slate-900">{s?.core.name || r.sourceId}</span>
                            <span className="text-[#9a732f] font-semibold">— {r.label} —</span>
                            <span className="font-semibold text-slate-900">{t?.core.name || r.targetId}</span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {/* Frozen Timeline */}
                <div>
                  <h3 className="text-xs font-bold text-[#0f1f3d] mb-2">الخط الزمني المحفوظ</h3>
                  <div className="space-y-2.5">
                    {active.caseData.timeline.map((ev) => (
                      <div key={ev.id} className="text-xs pb-2 border-b border-slate-100 last:border-b-0">
                        <span className="font-semibold text-[#9a732f] tabular-nums">{formatDateAr(ev.date)}</span>
                        <span className="mx-1.5 text-slate-300">·</span>
                        <span className="font-bold text-slate-900">{ev.title}</span>
                        {ev.details && <p className="text-slate-600 mt-0.5">{ev.details}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
