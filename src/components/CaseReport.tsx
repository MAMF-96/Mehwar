import { ReactNode, useEffect } from 'react';
import { ArrowRight, Printer } from 'lucide-react';
import { CaseFile, Entity, RelationEdge, WorkspacePreset } from '../types/schema';
import { CASE_STATUS_LABELS, EVENT_TYPE_LABELS, PRIORITY_LABELS } from '../data/presets';
import { formatDateAr } from '../utils/text';

interface CaseReportProps {
  caseFile: CaseFile;
  /** The people and links to report on: live ones, or those frozen in an archive snapshot. */
  entities: Entity[];
  relations: RelationEdge[];
  preset: WorkspacePreset;
  archivedAt?: string;
  onClose: () => void;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-bold text-[#9a732f] pb-1 border-b border-slate-200 break-after-avoid">{title}</h2>
      {children}
    </section>
  );
}

/** Full-page report. The browser's print dialog saves it as PDF, so nothing leaves this computer. */
export function CaseReport({ caseFile, entities, relations, preset, archivedAt, onClose }: CaseReportProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const parties = entities.filter((e) => caseFile.entityIds.includes(e.core.id));
  const nameOf = new Map(parties.map((e) => [e.core.id, e.core.name]));
  const links = relations.filter((r) => nameOf.has(r.sourceId) && nameOf.has(r.targetId));
  const facts: Array<[string, string | undefined]> = [
    ['التصنيف', caseFile.category],
    ['الحالة', CASE_STATUS_LABELS[caseFile.status]?.label],
    ['الأولوية', PRIORITY_LABELS[caseFile.priority]?.label],
    ['الجهة', caseFile.courtOrAgency],
    [caseFile.nextDateLabel || preset.labels.nextDate, caseFile.nextDate && formatDateAr(caseFile.nextDate)],
    ['تاريخ الأرشفة', archivedAt && formatDateAr(archivedAt)],
    ...Object.entries(caseFile.modeFields).map(([key, value]): [string, string] => [
      preset.customFields.find((f) => f.key === key)?.label ?? key,
      value,
    ]),
  ];

  return (
    <div dir="rtl" className="fixed inset-0 z-50 bg-[#f8fafc] overflow-y-auto print-container">
      <div className="sticky top-0 bg-[#f8fafc]/95 border-b border-slate-200 no-print">
        <div className="max-w-4xl mx-auto px-6 py-3.5 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-[#0f1f3d] hover:bg-slate-200/70 rounded-lg"
          >
            <ArrowRight size={15} />
            رجوع
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0f1f3d] hover:bg-[#172d54] rounded-lg"
          >
            <Printer size={13} />
            طباعة / حفظ PDF
          </button>
        </div>
      </div>

      <article className="max-w-4xl mx-auto px-6 py-8 space-y-6 text-sm text-slate-800">
        <header>
          <div className="text-xs text-slate-500">
            <span className="font-mono font-semibold">{caseFile.referenceNumber}</span> · تقرير بتاريخ{' '}
            {formatDateAr(new Date().toISOString())}
          </div>
          <h1 className="text-2xl font-bold text-[#0f1f3d] mt-1">{caseFile.title}</h1>
        </header>

        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          {facts
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-slate-500">{label}</dt>
                <dd className="font-semibold">{value}</dd>
              </div>
            ))}
        </dl>

        {caseFile.summary && (
          <Section title="الملخص">
            <p className="leading-relaxed whitespace-pre-wrap">{caseFile.summary}</p>
          </Section>
        )}
        {caseFile.outcome && (
          <Section title="النتيجة / القرار الختامي">
            <p className="font-semibold">{caseFile.outcome}</p>
          </Section>
        )}

        <Section title={`الأطراف (${parties.length})`}>
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-500 border-b border-slate-200">
                {['الاسم', 'الصفة', 'الرقم القومي / الكود', 'الهاتف', 'العنوان'].map((h) => (
                  <th key={h} className="py-2 pe-3 text-start font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {parties.map((e) => (
                <tr key={e.core.id} className="break-inside-avoid">
                  <td className="py-2 pe-3 font-bold">{e.core.name}</td>
                  <td className="py-2 pe-3">{e.core.roleLabel}</td>
                  <td className="py-2 pe-3 tabular-nums">{e.identifiers.nationalId || e.identifiers.code || '—'}</td>
                  <td className="py-2 pe-3 tabular-nums">{e.identifiers.phones.join('، ') || '—'}</td>
                  <td className="py-2">{e.identifiers.address || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>

        {links.length > 0 && (
          <Section title={`العلاقات بين الأطراف (${links.length})`}>
            <ul className="space-y-1.5">
              {links.map((r) => (
                <li key={r.id} className="break-inside-avoid">
                  <b>{nameOf.get(r.sourceId)}</b> — {r.label} — <b>{nameOf.get(r.targetId)}</b>
                  {r.strength === 'suspected' && ' (غير مؤكد)'}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {caseFile.timeline.length > 0 && (
          <Section title="الخط الزمني">
            <ol className="space-y-3">
              {[...caseFile.timeline]
                .sort((a, b) => a.date.localeCompare(b.date))
                .map((ev) => (
                  <li key={ev.id} className="break-inside-avoid">
                    <div className="text-xs text-slate-500">
                      {formatDateAr(ev.date)} · {EVENT_TYPE_LABELS[ev.type] || ev.type}
                    </div>
                    <div className="font-bold">{ev.title}</div>
                    {ev.details && <p>{ev.details}</p>}
                  </li>
                ))}
            </ol>
          </Section>
        )}

        {caseFile.attachments.length > 0 && (
          <Section title="المستندات">
            <ul dir="ltr" className="font-mono text-xs space-y-1">
              {caseFile.attachments.map((a, i) => (
                <li key={`${a}-${i}`}>{a}</li>
              ))}
            </ul>
          </Section>
        )}
      </article>
    </div>
  );
}
