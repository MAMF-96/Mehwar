import { useState } from 'react';
import { Plus, Archive, Pencil, Clock, FileText, Printer } from 'lucide-react';
import { CaseFile, WorkspacePreset, TimelineEvent } from '../types/schema';
import { CASE_STATUS_LABELS, PRIORITY_LABELS, EVENT_TYPE_LABELS } from '../data/presets';
import { PeopleIndex } from '../utils/peopleIndex';
import { formatDateAr, generateId } from '../utils/text';
import { Avatar } from './Avatar';

interface CasesViewProps {
  cases: CaseFile[];
  index: PeopleIndex;
  preset: WorkspacePreset;
  selectedCaseId?: string | null;
  onSelectCaseId: (id: string | null) => void;
  onAddCase: () => void;
  onEditCase: (caseFile: CaseFile) => void;
  onArchiveCase: (caseFile: CaseFile, outcome: string) => void;
  onOpenReport: (caseId: string) => void;
  onAddTimelineEvent: (caseId: string, event: TimelineEvent) => void;
  onSelectEntity: (entityId: string) => void;
}

export function CasesView({
  cases,
  index,
  preset,
  selectedCaseId,
  onSelectCaseId,
  onAddCase,
  onEditCase,
  onArchiveCase,
  onOpenReport,
  onAddTimelineEvent,
  onSelectEntity,
}: CasesViewProps) {
  const [filterStatus, setFilterStatus] = useState<'all' | 'active' | 'pending' | 'closed'>('all');
  const [newEventTitle, setNewEventTitle] = useState('');
  const [newEventDate, setNewEventDate] = useState(new Date().toISOString().slice(0, 10));
  const [newEventType, setNewEventType] = useState<TimelineEvent['type']>('session');
  const [newEventDetails, setNewEventDetails] = useState('');
  const [archiveOutcome, setArchiveOutcome] = useState('');
  const [showArchiveConfirm, setShowArchiveConfirm] = useState(false);

  const visibleCases = cases.filter((c) => {
    if (c.status === 'archived') return false;
    if (filterStatus !== 'all' && c.status !== filterStatus) return false;
    return true;
  });

  const activeCase = visibleCases.find((c) => c.id === selectedCaseId) || visibleCases[0] || null;

  const handleAddEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCase || !newEventTitle.trim()) return;
    onAddTimelineEvent(activeCase.id, {
      id: generateId('tl'),
      date: newEventDate,
      title: newEventTitle.trim(),
      type: newEventType,
      details: newEventDetails.trim(),
    });
    setNewEventTitle('');
    setNewEventDetails('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold text-[#0f1f3d]">إدارة {preset.labels.cases}</h1>
          <p className="text-sm text-slate-600 mt-1">
            تتبع المواعيد والخط الزمني والأطراف، وأرشفة الملفات المغلقة بالكامل.
          </p>
        </div>
        <button
          type="button"
          onClick={onAddCase}
          className="flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#0f1f3d] hover:bg-[#172d54] rounded-lg whitespace-nowrap"
        >
          <Plus size={16} />
          إضافة {preset.labels.caseSingular}
        </button>
      </div>

      {/* Status Segmented Filter */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
        {(
          [
            ['all', 'الكل'],
            ['active', 'جارية'],
            ['pending', 'قيد المراجعة'],
            ['closed', 'منتهية / مغلقة'],
          ] as const
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            onClick={() => setFilterStatus(val)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              filterStatus === val ? 'bg-white text-[#0f1f3d] shadow-sm' : 'text-slate-600'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left List */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {visibleCases.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              لا توجد {preset.labels.cases} ضمن هذه الحالة.
            </div>
          ) : (
            visibleCases.map((c) => {
              const st = CASE_STATUS_LABELS[c.status] || CASE_STATUS_LABELS.active;
              const pr = PRIORITY_LABELS[c.priority] || PRIORITY_LABELS.medium;
              const selected = activeCase?.id === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    onSelectCaseId(c.id);
                    setShowArchiveConfirm(false);
                  }}
                  className={`w-full p-4 text-start transition-colors block ${
                    selected ? 'bg-slate-50' : 'hover:bg-slate-50/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs tabular-nums mb-1">
                    <span className="font-mono font-semibold text-slate-700">{c.referenceNumber}</span>
                    <span className={`font-semibold ${st.textClass}`}>{st.label}</span>
                  </div>
                  <div className={`text-sm font-bold ${selected ? 'text-[#9a732f]' : 'text-[#0f1f3d]'}`}>
                    {c.title}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    {c.category} · <span className={pr.textClass}>{pr.label}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Detail Panel */}
        <div className="lg:col-span-7">
          {!activeCase ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              اختر ملفاً لعرض تفاصيله والخط الزمني.
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-200">
                <div className="space-y-1">
                  <div className="text-xs text-slate-500 tabular-nums">
                    <span className="font-mono font-semibold text-slate-700">{activeCase.referenceNumber}</span>
                    {' · '}
                    {activeCase.category}
                    {' · '}
                    <span className={`font-semibold ${CASE_STATUS_LABELS[activeCase.status]?.textClass}`}>
                      {CASE_STATUS_LABELS[activeCase.status]?.label}
                    </span>
                  </div>
                  <h2 className="text-xl font-bold text-[#0f1f3d]">{activeCase.title}</h2>
                  {activeCase.courtOrAgency && (
                    <p className="text-xs text-slate-600">{activeCase.courtOrAgency}</p>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenReport(activeCase.id)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    <Printer size={13} />
                    تقرير PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => onEditCase(activeCase)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    <Pencil size={13} />
                    تعديل
                  </button>
                  {activeCase.status === 'closed' && (
                    <button
                      type="button"
                      onClick={() => {
                        setArchiveOutcome(activeCase.outcome || '');
                        setShowArchiveConfirm(true);
                      }}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#b48a3e] hover:bg-[#9a732f] rounded-lg"
                    >
                      <Archive size={13} />
                      {preset.labels.archiveAction}
                    </button>
                  )}
                </div>
              </div>

              {showArchiveConfirm && activeCase.status === 'closed' && (
                <div className="p-4 bg-[#f6eedd]/60 border border-[#b48a3e]/40 rounded-xl space-y-3">
                  <div className="text-sm font-bold text-[#0f1f3d]">
                    حفظ لقطة كاملة للقراءة فقط في الأرشيف
                  </div>
                  <p className="text-xs text-slate-700">
                    سيتم حفظ بيانات الملف، الصور الشخصية، خريطة العلاقات، والخط الزمني في تبويب «الأرشيف».
                  </p>
                  <input
                    type="text"
                    value={archiveOutcome}
                    onChange={(e) => setArchiveOutcome(e.target.value)}
                    placeholder="اكتب النتيجة النهائية للرجوع إليه لاحقاً"
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowArchiveConfirm(false)}
                      className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-200/70 rounded-lg"
                    >
                      إلغاء
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onArchiveCase(activeCase, archiveOutcome || 'ملف مغلق ومؤرشف');
                        setShowArchiveConfirm(false);
                      }}
                      className="px-4 py-1.5 text-xs font-semibold text-white bg-[#0f1f3d] rounded-lg"
                    >
                      تأكيد الأرشفة
                    </button>
                  </div>
                </div>
              )}

              <p className="text-sm text-slate-700 leading-relaxed">{activeCase.summary}</p>

              {/* Linked Entities */}
              <div>
                <h3 className="text-xs font-bold text-[#0f1f3d] mb-3">
                  الأطراف المرتبطة ({activeCase.entityIds.length})
                </h3>
                <div className="flex flex-wrap gap-2">
                  {activeCase.entityIds.map((id) => {
                    const ent = index.get(id);
                    if (!ent) return null;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => onSelectEntity(id)}
                        className="flex items-center gap-2 ps-1.5 pe-3 py-1 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 transition-colors"
                      >
                        <Avatar core={ent.core} size="xs" showRing={false} shape="circle" />
                        {ent.core.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Chronological Timeline */}
              <div className="pt-4 border-t border-slate-100 space-y-4">
                <h3 className="text-xs font-bold text-[#0f1f3d] flex items-center gap-1.5">
                  <Clock size={14} className="text-[#9a732f]" />
                  الخط الزمني للأحداث والقرارات ({activeCase.timeline.length})
                </h3>

                <div className="space-y-3">
                  {[...activeCase.timeline]
                    .sort((a, b) => b.date.localeCompare(a.date))
                    .map((ev) => (
                      <div key={ev.id} className="pb-3 border-b border-slate-100 last:border-b-0">
                        <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
                          <span className="font-semibold text-[#9a732f]">{formatDateAr(ev.date)}</span>
                          <span>·</span>
                          <span>{EVENT_TYPE_LABELS[ev.type] || ev.type}</span>
                        </div>
                        <div className="text-sm font-bold text-slate-900 mt-0.5">{ev.title}</div>
                        {ev.details && <p className="text-xs text-slate-600 mt-1">{ev.details}</p>}
                      </div>
                    ))}
                </div>

                {/* Add Timeline Event Form */}
                <form onSubmit={handleAddEvent} className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                  <div className="text-xs font-bold text-[#0f1f3d]">إضافة حدث جديد للخط الزمني</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="date"
                      value={newEventDate}
                      onChange={(e) => setNewEventDate(e.target.value)}
                      className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs tabular-nums"
                    />
                    <select
                      value={newEventType}
                      onChange={(e) => setNewEventType(e.target.value as TimelineEvent['type'])}
                      className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
                    >
                      {Object.entries(EVENT_TYPE_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={newEventTitle}
                      onChange={(e) => setNewEventTitle(e.target.value)}
                      placeholder="عنوان الحدث"
                      className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
                    />
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newEventDetails}
                      onChange={(e) => setNewEventDetails(e.target.value)}
                      placeholder="تفاصيل إضافية (اختياري)"
                      className="flex-1 h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
                    />
                    <button
                      type="submit"
                      className="px-4 h-9 text-xs font-semibold text-white bg-[#0f1f3d] rounded-lg hover:bg-[#172d54] shrink-0"
                    >
                      إضافة
                    </button>
                  </div>
                </form>
              </div>

              {activeCase.attachments.length > 0 && (
                <div className="pt-4 border-t border-slate-100">
                  <h3 className="text-xs font-bold text-[#0f1f3d] mb-2 flex items-center gap-1.5">
                    <FileText size={14} className="text-[#9a732f]" />
                    المستندات المرفقة
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {activeCase.attachments.map((att, i) => (
                      <span
                        key={`${att}-${i}`}
                        dir="ltr"
                        className="text-xs font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1"
                      >
                        {att}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
