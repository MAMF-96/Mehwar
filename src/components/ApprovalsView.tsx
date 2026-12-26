import { useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Pencil,
  FilePlus2,
  FileEdit,
  History,
  Paperclip,
  ArrowLeft,
} from 'lucide-react';
import { PendingEntry, ModificationRequest, AuditLogEntry, WorkspacePreset } from '../types/schema';
import { Avatar } from './Avatar';

interface ApprovalsViewProps {
  preset: WorkspacePreset;
  pendingEntries: PendingEntry[];
  modificationRequests: ModificationRequest[];
  auditLog: AuditLogEntry[];
  onApproveEntry: (pendingId: string) => void;
  onEditAndApproveEntry: (entry: PendingEntry) => void;
  onRejectEntry: (pendingId: string) => void;
  onApproveModRequest: (requestId: string) => void;
  onRejectModRequest: (requestId: string) => void;
}

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function ApprovalsView({
  preset,
  pendingEntries,
  modificationRequests,
  auditLog,
  onApproveEntry,
  onEditAndApproveEntry,
  onRejectEntry,
  onApproveModRequest,
  onRejectModRequest,
}: ApprovalsViewProps) {
  const [tab, setTab] = useState<'entries' | 'modifications'>('entries');

  const openEntries = pendingEntries.filter((p) => p.status === 'pending');
  const openMods = modificationRequests.filter((m) => m.status === 'pending');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold text-[#0f1f3d]">الموافقات وطلبات التعديل</h1>
          <p className="text-sm text-slate-600 mt-1">
            مراجعة الإدخالات الواردة من واجهة الإدخال المعزولة وطلبات تعديل السجلات السابقة قبل اعتمادها في قاعدة البيانات.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => setTab('entries')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
              tab === 'entries'
                ? 'bg-white text-[#0f1f3d] shadow-sm'
                : 'text-slate-600 hover:text-[#0f1f3d]'
            }`}
          >
            <FilePlus2 size={14} />
            إدخالات جديدة
            <span className="font-mono tabular-nums text-[11px] text-[#9a732f]">({openEntries.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('modifications')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
              tab === 'modifications'
                ? 'bg-white text-[#0f1f3d] shadow-sm'
                : 'text-slate-600 hover:text-[#0f1f3d]'
            }`}
          >
            <FileEdit size={14} />
            طلبات التعديل
            <span className="font-mono tabular-nums text-[11px] text-[#9a732f]">({openMods.length})</span>
          </button>
        </div>
      </div>

      {/* Tab 1: Pending New Entries */}
      {tab === 'entries' && (
        <div className="space-y-4">
          {openEntries.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
              لا توجد إدخالات جديدة بانتظار المراجعة حالياً.
            </div>
          ) : (
            openEntries.map((item) => {
              const fieldLabels = new Map(preset.customFields.map((f) => [f.key, f.label]));
              const modeEntries = Object.entries(item.entity.modeFields || {});
              const extraRecords = item.entity.dynamicRecords || [];

              return (
                <article
                  key={item.id}
                  className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <Avatar
                        core={item.entity.core}
                        size="md"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1">
                          <span className="font-mono font-bold text-[#9a732f] tabular-nums">
                            {item.referenceId}
                          </span>
                          <span>·</span>
                          <span>{item.submittedBy}</span>
                          <span>·</span>
                          <span className="tabular-nums">{formatDateTime(item.submittedAt)}</span>
                        </div>
                        <h2 className="text-lg font-bold text-[#0f1f3d] truncate">
                          {item.entity.core.name}
                        </h2>
                        <div className="text-xs text-slate-600 mt-0.5">{item.entity.core.roleLabel}</div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onApproveEntry(item.id)}
                        className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0f1f3d] hover:bg-[#172d54] text-white text-xs font-bold transition-colors"
                      >
                        <CheckCircle2 size={14} />
                        اعتماد ونشر
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditAndApproveEntry(item)}
                        className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-[#0f1f3d] text-xs font-semibold transition-colors"
                      >
                        <Pencil size={13} />
                        تعديل ثم نشر
                      </button>
                      <button
                        type="button"
                        onClick={() => onRejectEntry(item.id)}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-semibold transition-colors"
                      >
                        <XCircle size={14} />
                        رفض / حذف
                      </button>
                    </div>
                  </div>

                  {/* Submitted Details Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2.5 text-xs">
                    {item.entity.identifiers.phones.length > 0 && (
                      <div>
                        <span className="text-slate-500 block">الهاتف</span>
                        <span dir="ltr" className="font-mono font-semibold text-slate-900 tabular-nums">
                          {item.entity.identifiers.phones.join('، ')}
                        </span>
                      </div>
                    )}
                    {item.entity.identifiers.nationalId && (
                      <div>
                        <span className="text-slate-500 block">الرقم القومي</span>
                        <span dir="ltr" className="font-mono font-semibold text-slate-900 tabular-nums">
                          {item.entity.identifiers.nationalId}
                        </span>
                      </div>
                    )}
                    {item.entity.identifiers.email && (
                      <div>
                        <span className="text-slate-500 block">البريد الإلكتروني</span>
                        <span dir="ltr" className="font-medium text-slate-900">
                          {item.entity.identifiers.email}
                        </span>
                      </div>
                    )}
                    {item.entity.identifiers.motherName && (
                      <div>
                        <span className="text-slate-500 block">اسم الأم</span>
                        <span className="font-medium text-slate-900">{item.entity.identifiers.motherName}</span>
                      </div>
                    )}
                    {item.entity.identifiers.address && (
                      <div className="sm:col-span-2">
                        <span className="text-slate-500 block">العنوان</span>
                        <span className="font-medium text-slate-900">{item.entity.identifiers.address}</span>
                      </div>
                    )}
                    {modeEntries.map(([k, v]) => (
                      <div key={k}>
                        <span className="text-slate-500 block">{fieldLabels.get(k) || k}</span>
                        <span className="font-medium text-slate-900">{v}</span>
                      </div>
                    ))}
                    {extraRecords.flatMap((rec) =>
                      Object.entries(rec.fields).map(([k, v]) => (
                        <div key={`${rec.id}-${k}`}>
                          <span className="text-slate-500 block">{k}</span>
                          <span className="font-medium text-slate-900">{String(v ?? '')}</span>
                        </div>
                      ))
                    )}
                  </div>

                  {(item.entity.notes || item.entity.attachments.length > 0) && (
                    <div className="pt-3 border-t border-slate-100 flex flex-col gap-2 text-xs">
                      {item.entity.notes && (
                        <p className="text-slate-700 leading-relaxed">{item.entity.notes}</p>
                      )}
                      {item.entity.attachments.length > 0 && (
                        <div className="flex flex-wrap gap-3 text-slate-500">
                          {item.entity.attachments.map((att) => (
                            <span key={att} className="inline-flex items-center gap-1 font-mono" dir="ltr">
                              <Paperclip size={12} />
                              {att}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      )}

      {/* Tab 2: Modification Requests */}
      {tab === 'modifications' && (
        <div className="space-y-4">
          {openMods.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
              لا توجد طلبات تعديل بانتظار المراجعة حالياً.
            </div>
          ) : (
            openMods.map((req) => (
              <article
                key={req.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-4 pb-3 border-b border-slate-100">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1">
                      <span className="font-mono font-bold text-[#9a732f] tabular-nums">
                        {req.referenceId}
                      </span>
                      <span>·</span>
                      <span>{req.fieldLabel}</span>
                      <span>·</span>
                      <span>{req.submittedBy}</span>
                      <span>·</span>
                      <span className="tabular-nums">{formatDateTime(req.submittedAt)}</span>
                    </div>
                    <h2 className="text-base font-bold text-[#0f1f3d]">
                      {req.targetEntityName || 'سجل غير محدد في القاعدة الحالية'}
                    </h2>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onApproveModRequest(req.id)}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0f1f3d] hover:bg-[#172d54] text-white text-xs font-bold transition-colors"
                    >
                      <CheckCircle2 size={14} />
                      موافقة وتطبيق التعديل
                    </button>
                    <button
                      type="button"
                      onClick={() => onRejectModRequest(req.id)}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-semibold transition-colors"
                    >
                      <XCircle size={14} />
                      رفض
                    </button>
                  </div>
                </div>

                {/* Comparison Row */}
                <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-3 items-center">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] font-semibold text-slate-500 mb-1">القيمة الأصلية</div>
                    <div className="text-sm font-semibold text-slate-800 break-words">
                      {req.targetEntityId
                        ? req.originalValue || '— فارغ —'
                        : 'لم يُعثر على سجل واحد مطابق للرقم المرجعي'}
                    </div>
                  </div>
                  <ArrowLeft size={16} className="text-[#9a732f] mx-auto hidden md:block" />
                  <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200">
                    <div className="text-[11px] font-semibold text-[#9a732f] mb-1">القيمة الجديدة المطلوبة</div>
                    <div className="text-sm font-bold text-[#0f1f3d] break-words">
                      {req.requestedValue}
                    </div>
                  </div>
                </div>

                <div className="text-xs text-slate-600">
                  <span className="font-bold text-slate-800">السبب: </span>
                  {req.reason}
                </div>
              </article>
            ))
          )}
        </div>
      )}

      {/* Quiet Audit Log */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center gap-2">
          <History size={15} className="text-[#9a732f]" />
          <h2 className="text-sm font-bold text-[#0f1f3d]">سجل التدقيق (Audit Log)</h2>
        </div>
        {auditLog.length === 0 ? (
          <div className="p-5 text-xs text-slate-500">لا توجد حركات مسجلة بعد.</div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
            {auditLog.slice(0, 25).map((log) => (
              <div
                key={log.id}
                className="px-5 py-3 flex flex-wrap items-baseline justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-bold text-[#0f1f3d]">{log.action}</span>
                  <span className="text-slate-400 mx-2">·</span>
                  <span className="text-slate-600">{log.details}</span>
                </div>
                <div className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                  {log.actor} — {formatDateTime(log.timestamp)}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
