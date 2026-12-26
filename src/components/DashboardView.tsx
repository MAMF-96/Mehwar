import { ArrowLeft, Calendar, Network, Upload, Plus } from 'lucide-react';
import { AppState, WorkspacePreset } from '../types/schema';
import { CASE_STATUS_LABELS, PRIORITY_LABELS } from '../data/presets';
import { formatDateAr } from '../utils/text';
import { CASE_ALERT_DAYS, daysUntil, describeDays } from '../utils/reminders';
import { Avatar } from './Avatar';

interface DashboardViewProps {
  state: AppState;
  preset: WorkspacePreset;
  pendingApprovalsCount?: number;
  onNavigate: (view: 'map' | 'cases' | 'entities' | 'import' | 'archive' | 'approvals') => void;
  onSelectEntity: (id: string) => void;
  onOpenAddCase: () => void;
}

export function DashboardView({
  state,
  preset,
  pendingApprovalsCount = 0,
  onNavigate,
  onSelectEntity,
  onOpenAddCase,
}: DashboardViewProps) {
  const nonArchivedCases = state.cases.filter((c) => c.status !== 'archived');
  const activeCases = nonArchivedCases.filter((c) => c.status === 'active');
  const upcomingDeadlines = nonArchivedCases
    .filter((c) => c.nextDate)
    .sort((a, b) => (a.nextDate || '').localeCompare(b.nextDate || ''));
  const totalDynamicRecords = state.entities.reduce((sum, e) => sum + e.dynamicRecords.length, 0);

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <p className="text-xs font-semibold text-[#9a732f] mb-1">{preset.name}</p>
          <h1 className="text-2xl font-bold text-[#0f1f3d] tracking-tight">لوحة التحكم والمتابعة</h1>
          <p className="text-sm text-slate-600 mt-1">{preset.description}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('map')}
            className="flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#0f1f3d] hover:bg-[#172d54] rounded-lg transition-colors whitespace-nowrap"
          >
            <Network size={16} />
            فتح {preset.labels.map}
          </button>
          <button
            type="button"
            onClick={onOpenAddCase}
            className="flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-[#0f1f3d] bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus size={15} />
            {preset.labels.caseSingular} جديد
          </button>
        </div>
      </div>

      {/* Flat Hairline KPI Grid (zero nested card sandwiches) */}
      <div className="grid grid-cols-2 lg:grid-cols-5 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-slate-200 overflow-hidden">
        <div className="p-5">
          <div className="text-xs font-semibold text-slate-500">إجمالي {preset.labels.cases}</div>
          <div className="text-3xl font-bold text-[#0f1f3d] tabular-nums mt-2">
            {state.cases.length}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {state.cases.length - nonArchivedCases.length} مؤرشف بالكامل
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-semibold text-slate-500">{preset.labels.cases} الجارية</div>
          <div className="text-3xl font-bold text-[#0f1f3d] tabular-nums mt-2">
            {activeCases.length}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {nonArchivedCases.filter((c) => c.priority === 'high').length} أولوية عاجلة
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-semibold text-slate-500">إجمالي {preset.labels.entities}</div>
          <div className="text-3xl font-bold text-[#0f1f3d] tabular-nums mt-2">
            {state.entities.length}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {state.relations.length} رابط موثق
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('approvals')}
          className="p-5 text-start hover:bg-slate-50/80 transition-colors"
        >
          <div className="text-xs font-semibold text-slate-500">موافقات قيد المراجعة</div>
          <div className={`text-3xl font-bold tabular-nums mt-2 ${pendingApprovalsCount > 0 ? 'text-[#9a732f]' : 'text-[#0f1f3d]'}`}>
            {pendingApprovalsCount}
          </div>
          <div className="text-xs text-[#9a732f] font-semibold mt-1">
            فتح قائمة الاعتماد
          </div>
        </button>
        <div className="p-5 col-span-2 lg:col-span-1">
          <div className="text-xs font-semibold text-slate-500">مواعيد وجلسات قادمة</div>
          <div className="text-3xl font-bold text-[#9a732f] tabular-nums mt-2">
            {upcomingDeadlines.length}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {totalDynamicRecords} سجل خارجي مرتبط
          </div>
        </div>
      </div>

      {/* Main Split: Upcoming Schedule & Active Cases */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <section className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#0f1f3d]">{preset.labels.cases} النشطة</h2>
            <button
              type="button"
              onClick={() => onNavigate('cases')}
              className="text-xs font-semibold text-[#9a732f] hover:underline flex items-center gap-1"
            >
              عرض الكل <ArrowLeft size={13} />
            </button>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {nonArchivedCases.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                لا توجد ملفات نشطة حالياً. أضف أول {preset.labels.caseSingular}.
              </div>
            ) : (
              nonArchivedCases.map((c) => {
                const st = CASE_STATUS_LABELS[c.status] || CASE_STATUS_LABELS.active;
                const pr = PRIORITY_LABELS[c.priority] || PRIORITY_LABELS.medium;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onNavigate('cases')}
                    className="w-full p-5 text-start hover:bg-slate-50/70 transition-colors block"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums mb-1.5">
                      <span className="font-mono font-medium text-slate-700">{c.referenceNumber}</span>
                      <span>·</span>
                      <span>{c.category}</span>
                      <span>·</span>
                      <span className={`font-semibold ${st.textClass}`}>{st.label}</span>
                      <span>·</span>
                      <span className={`font-semibold ${pr.textClass}`}>{pr.label}</span>
                    </div>
                    <div className="text-sm font-bold text-[#0f1f3d]">{c.title}</div>
                    <p className="text-xs text-slate-600 line-clamp-2 mt-1">{c.summary}</p>
                    <div className="flex items-center justify-between mt-3 text-[11px] text-slate-500">
                      <span>{c.courtOrAgency || '—'}</span>
                      <span className="tabular-nums">{c.entityIds.length} أطراف مرتبطة</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        <section className="lg:col-span-5 space-y-6">
          <div className="space-y-4">
            <h2 className="text-base font-bold text-[#0f1f3d] flex items-center gap-2">
              <Calendar size={16} className="text-[#9a732f]" />
              {preset.labels.nextDate}
            </h2>
            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
              {upcomingDeadlines.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">لا توجد مواعيد مسجلة</div>
              ) : (
                upcomingDeadlines.map((c) => (
                  <div key={c.id} className="p-4">
                    <div className="flex items-center justify-between gap-2 text-xs tabular-nums mb-1">
                      <span className="font-bold text-[#9a732f]">
                        {formatDateAr(c.nextDate)}
                        {c.status !== 'closed' && daysUntil(c.nextDate) <= CASE_ALERT_DAYS && (
                          <span className="ms-2 text-rose-700">{describeDays(daysUntil(c.nextDate))}</span>
                        )}
                      </span>
                      <span className="font-mono text-slate-500">{c.referenceNumber}</span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900">
                      {c.nextDateLabel || preset.labels.nextDate}
                    </div>
                    <div className="text-xs text-slate-500 truncate mt-0.5">{c.title}</div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#0f1f3d]">شخصيات محورية (انقر لوضع التركيز)</h2>
              <button
                type="button"
                onClick={() => onNavigate('import')}
                className="text-xs font-semibold text-slate-600 hover:text-[#0f1f3d] flex items-center gap-1"
              >
                <Upload size={13} /> استيراد
              </button>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
              {state.entities.slice(0, 4).map((ent) => (
                <button
                  key={ent.core.id}
                  type="button"
                  onClick={() => onSelectEntity(ent.core.id)}
                  className="w-full flex items-center gap-3 p-3.5 hover:bg-slate-50 text-start transition-colors"
                >
                  <Avatar core={ent.core} size="sm" showRing={false} />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-900 truncate">{ent.core.name}</div>
                    <div className="text-xs text-slate-500 truncate">{ent.core.roleLabel}</div>
                  </div>
                  <span className="text-[11px] font-semibold text-[#9a732f] shrink-0">عرض</span>
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
