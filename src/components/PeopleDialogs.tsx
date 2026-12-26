import { ReactNode, useMemo, useState } from 'react';
import { GitMerge, Route, X } from 'lucide-react';
import { Entity, RelationEdge } from '../types/schema';
import { DuplicateReason, findDuplicates, haveDifferentIds, shortestPath } from '../utils/people';
import { Dialog } from './Dialog';

const MAX_SUGGESTIONS = 50;

const REASON_LABELS: Record<DuplicateReason, string> = {
  nationalId: 'نفس الرقم القومي',
  passport: 'نفس جواز السفر',
  name: 'نفس الاسم فقط، راجع قبل الدمج',
};

function EntitySelect({
  label,
  entities,
  value,
  onChange,
}: {
  label: string;
  entities: Entity[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <label className="block">
      <span className="text-xs font-semibold text-slate-700 block mb-1">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
      >
        <option value="">اختر...</option>
        {entities.map((e) => (
          <option key={e.core.id} value={e.core.id}>
            {[e.core.name, e.identifiers.nationalId || e.identifiers.code].filter(Boolean).join(' — ')}
          </option>
        ))}
      </select>
    </label>
  );
}

function Panel({ title, icon, onClose, children }: { title: string; icon: ReactNode; onClose: () => void; children: ReactNode }) {
  return (
    <Dialog label={title} onClose={onClose}>
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50/70">
          <h3 className="flex items-center gap-2 text-base font-bold text-[#0f1f3d]">
            {icon}
            {title}
          </h3>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70">
            <X size={18} />
          </button>
        </div>
        <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">{children}</div>
      </div>
    </Dialog>
  );
}

interface MergeDialogProps {
  entities: Entity[];
  onMerge: (keepId: string, dropId: string) => void;
  onClose: () => void;
}

export function MergeDialog({ entities, onMerge, onClose }: MergeDialogProps) {
  const [keepId, setKeepId] = useState('');
  const [dropId, setDropId] = useState('');
  const duplicates = useMemo(() => findDuplicates(entities), [entities]);
  const keep = entities.find((e) => e.core.id === keepId);
  const drop = entities.find((e) => e.core.id === dropId);

  return (
    <Panel title="دمج السجلات المكررة" icon={<GitMerge size={17} className="text-[#9a732f]" />} onClose={onClose}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <EntitySelect label="السجل الذي يبقى" entities={entities} value={keepId} onChange={setKeepId} />
        <EntitySelect label="السجل الذي يُدمج فيه" entities={entities} value={dropId} onChange={setDropId} />
      </div>
      <p className="text-xs text-slate-600 leading-relaxed">
        تنتقل الروابط والقضايا والسجلات المستوردة إلى السجل الباقي. عند اختلاف قيمة، تبقى قيمة السجل الأول وتُحفظ الأخرى ضمن سجلاته.
        يمكن التراجع من زر «تراجع» حتى قفل البرنامج.
      </p>
      {keep && drop && haveDifferentIds(keep, drop) && (
        <p role="alert" className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs font-semibold text-rose-800">
          الرقم القومي أو جواز السفر مختلف بين السجلين، والأرجح أنهما شخصان مختلفان.
        </p>
      )}
      <div className="flex justify-end">
        <button
          type="button"
          disabled={!keep || !drop || keep === drop}
          onClick={() => {
            onMerge(keepId, dropId);
            setKeepId('');
            setDropId('');
          }}
          className="px-5 py-2 text-sm font-semibold text-white bg-[#0f1f3d] hover:bg-[#172d54] rounded-lg disabled:opacity-50"
        >
          دمج السجلين
        </button>
      </div>

      <div className="pt-4 border-t border-slate-100 space-y-2">
        <h4 className="text-xs font-bold text-[#0f1f3d]">تكرارات محتملة ({duplicates.length})</h4>
        {duplicates.length === 0 && <p className="text-xs text-slate-500">لا توجد تكرارات واضحة.</p>}
        <ul className="divide-y divide-slate-100">
          {duplicates.slice(0, MAX_SUGGESTIONS).map((d) => (
            <li key={`${d.keep.core.id}|${d.drop.core.id}`} className="py-2.5 flex items-center justify-between gap-3">
              <div className="text-sm">
                <div className="font-semibold text-slate-900">
                  {d.keep.core.name} / {d.drop.core.name}
                </div>
                <div className={`text-xs ${d.reason === 'name' ? 'text-amber-800' : 'text-emerald-800'}`}>
                  {REASON_LABELS[d.reason]}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setKeepId(d.keep.core.id);
                  setDropId(d.drop.core.id);
                }}
                className="px-3 py-1.5 text-xs font-semibold text-[#0f1f3d] border border-slate-300 hover:bg-slate-50 rounded-lg shrink-0"
              >
                اختيار
              </button>
            </li>
          ))}
        </ul>
        {duplicates.length > MAX_SUGGESTIONS && (
          <p className="text-xs text-slate-500">يظهر أول {MAX_SUGGESTIONS}. تظهر البقية بعد دمج هذه.</p>
        )}
      </div>
    </Panel>
  );
}

interface PathDialogProps {
  entities: Entity[];
  relations: RelationEdge[];
  onSelectEntity: (id: string) => void;
  onClose: () => void;
}

export function PathDialog({ entities, relations, onSelectEntity, onClose }: PathDialogProps) {
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const ready = fromId && toId && fromId !== toId;
  const byId = useMemo(() => new Map(entities.map((e) => [e.core.id, e])), [entities]);
  const path = useMemo(
    () =>
      ready ? shortestPath(relations.filter((r) => byId.has(r.sourceId) && byId.has(r.targetId)), fromId, toId) : null,
    [ready, relations, byId, fromId, toId]
  );

  const person = (id: string) => (
    <button
      type="button"
      onClick={() => onSelectEntity(id)}
      className="font-bold text-[#0f1f3d] underline decoration-[#b48a3e] hover:text-[#9a732f]"
    >
      {byId.get(id)?.core.name}
    </button>
  );

  return (
    <Panel title="أقصر مسار بين كيانين" icon={<Route size={17} className="text-[#9a732f]" />} onClose={onClose}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <EntitySelect label="من" entities={entities} value={fromId} onChange={setFromId} />
        <EntitySelect label="إلى" entities={entities} value={toId} onChange={setToId} />
      </div>
      <p className="text-xs text-slate-500">
        يعتمد على الروابط المثبتة على الخريطة فقط، لا على الروابط المكتشفة التي لم تُثبَّت بعد.
      </p>
      <div role="status">
        {ready && !path && <p className="text-sm font-semibold text-slate-700">لا يوجد مسار يربط بينهما.</p>}
        {path && (
          <>
            <p className="text-sm font-semibold text-slate-700 mb-2">عدد الخطوات: {path.length}</p>
            <ol className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
              {path.map((r) => (
                <li key={r.id} className="px-4 py-3 text-sm flex flex-wrap items-center gap-2">
                  {person(r.sourceId)}
                  <span className="text-[#9a732f] font-semibold">— {r.label} —</span>
                  {person(r.targetId)}
                  {r.strength === 'suspected' && <span className="text-xs font-semibold text-amber-800">(غير مؤكد)</span>}
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </Panel>
  );
}
