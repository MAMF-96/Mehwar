import { useDeferredValue, useState, useMemo } from 'react';
import { Plus, Search, Pencil, Trash2, Eye, Sparkles, GitMerge } from 'lucide-react';
import { Entity, EntityType, RelationEdge, WorkspacePreset } from '../types/schema';
import { STATUS_META } from '../data/presets';
import { normalizeText } from '../utils/text';
import { discoverAllLinks } from '../utils/autoLinker';
import { Avatar } from './Avatar';

interface EntitiesViewProps {
  entities: Entity[];
  relations?: RelationEdge[];
  preset: WorkspacePreset;
  onSelectEntity: (id: string) => void;
  onAddEntity: () => void;
  onEditEntity: (entity: Entity) => void;
  onDeleteEntity: (entity: Entity) => void;
  trashCount: number;
  onOpenTrash: () => void;
  onOpenMerge: () => void;
}

const PAGE_SIZE = 100;

export function EntitiesView({
  entities,
  relations = [],
  preset,
  onSelectEntity,
  onAddEntity,
  onEditEntity,
  onDeleteEntity,
  trashCount,
  onOpenTrash,
  onOpenMerge,
}: EntitiesViewProps) {
  const [filterType, setFilterType] = useState<'all' | EntityType>('all');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const deferredSearch = useDeferredValue(search);

  const autoLinkCounts = useMemo(() => {
    const counts = new Map<string, number>();
    discoverAllLinks(entities, relations, preset).forEach((dl) => {
      counts.set(dl.sourceId, (counts.get(dl.sourceId) || 0) + 1);
      counts.set(dl.targetId, (counts.get(dl.targetId) || 0) + 1);
    });
    return counts;
  }, [entities, relations, preset]);

  const filtered = useMemo(() => {
    const q = normalizeText(deferredSearch);
    return entities.filter((e) => {
      if (filterType !== 'all' && e.core.type !== filterType) return false;
      if (!q) return true;
      const modeText = Object.values(e.modeFields || {}).join(' ');
      const dynText = e.dynamicRecords
        .map((r) => Object.values(r.fields).filter(Boolean).join(' '))
        .join(' ');
      const idText = Object.values(e.identifiers || {})
        .map((v) => (Array.isArray(v) ? v.join(' ') : String(v || '')))
        .join(' ');
      const hay = `${e.core.name} ${e.core.nameEn || ''} ${e.core.roleLabel} ${idText} ${modeText} ${dynText} ${e.notes || ''}`;
      return normalizeText(hay).includes(q);
    });
  }, [entities, filterType, deferredSearch]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold text-[#0f1f3d]">أرشيف {preset.labels.entities}</h1>
          <p className="text-sm text-slate-600 mt-1">
            الأشخاص والشركات والمواقع المرتبطة بالملفات مع سجلات قواعد البيانات الخارجية.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onOpenMerge}
          className="flex items-center gap-2 px-3.5 py-2 text-sm font-semibold text-[#0f1f3d] bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
        >
          <GitMerge size={15} />
          دمج المكرر
        </button>
        <button
          type="button"
          onClick={onOpenTrash}
          className="flex items-center gap-2 px-3.5 py-2 text-sm font-semibold text-[#0f1f3d] bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
        >
          <Trash2 size={15} />
          المحذوفات ({trashCount})
        </button>
        <button
          type="button"
          onClick={onAddEntity}
          className="flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#0f1f3d] hover:bg-[#172d54] rounded-lg whitespace-nowrap"
        >
          <Plus size={16} />
          إضافة {preset.labels.mainEntity}
        </button>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          {(
            [
              ['all', 'الكل'],
              ['person', 'أشخاص'],
              ['company', 'شركات'],
              ['location', 'مواقع'],
              ['asset', 'أصول'],
              ['vehicle', 'مركبات'],
              ['account', 'حسابات'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setFilterType(val)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                filterType === val ? 'bg-white text-[#0f1f3d] shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search size={15} className="absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setLimit(PAGE_SIZE);
            }}
            aria-label="تصفية الكيانات"
            placeholder="تصفية بالاسم أو الرقم القومي أو الهاتف..."
            className="w-full h-9 ps-9 pe-3 rounded-lg border border-slate-200 bg-white text-sm"
          />
        </div>
      </div>

      {/* Dense Crisp Data Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-sm min-w-[720px]">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80 text-xs text-slate-600">
              <th className="px-4 py-3 text-start font-semibold">الاسم والصفة</th>
              <th className="px-4 py-3 text-start font-semibold">الرقم القومي / الكود</th>
              <th className="px-4 py-3 text-start font-semibold">الهاتف</th>
              <th className="px-4 py-3 text-start font-semibold">الحالة</th>
              <th className="px-4 py-3 text-center font-semibold">روابط مكتشفة</th>
              <th className="px-4 py-3 text-center font-semibold">السجلات المستوردة</th>
              <th className="px-4 py-3 text-end font-semibold">إجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                  لا توجد سجلات مطابقة لمعايير التصفية.
                </td>
              </tr>
            ) : (
              filtered.slice(0, limit).map((ent) => {
                const st = STATUS_META[ent.core.status] || STATUS_META.active;
                const linkCount = autoLinkCounts.get(ent.core.id) || 0;
                return (
                  <tr key={ent.core.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => onSelectEntity(ent.core.id)}
                        className="flex items-center gap-3 text-start group"
                      >
                        <Avatar core={ent.core} size="sm" showRing={false} />
                        <div>
                          <div className="font-bold text-[#0f1f3d] group-hover:text-[#9a732f] transition-colors">
                            {ent.core.name}
                          </div>
                          <div className="text-xs text-slate-500">{ent.core.roleLabel}</div>
                        </div>
                      </button>
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-xs text-slate-700" dir="ltr">
                      {ent.identifiers.nationalId || ent.identifiers.code || '—'}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-xs text-slate-700" dir="ltr">
                      {ent.identifiers.phones[0] || '—'}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`text-xs font-semibold ${st.textClass}`}>{st.label}</span>
                    </td>
                    <td className="px-4 py-3 text-center tabular-nums text-xs">
                      {linkCount > 0 ? (
                        <button
                          type="button"
                          onClick={() => onSelectEntity(ent.core.id)}
                          className="inline-flex items-center gap-1 font-bold text-[#8c6724] hover:underline"
                          title="عرض الروابط المكتشفة في وضع التركيز"
                        >
                          <Sparkles size={12} />
                          {linkCount}
                        </button>
                      ) : (
                        <span className="text-slate-400">0</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center tabular-nums text-xs text-slate-600">
                      {ent.dynamicRecords.length}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => onSelectEntity(ent.core.id)}
                          title="فتح وضع التركيز" aria-label="فتح وضع التركيز"
                          className="p-1.5 text-slate-500 hover:text-[#0f1f3d] hover:bg-slate-100 rounded-md"
                        >
                          <Eye size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditEntity(ent)}
                          title="تعديل" aria-label="تعديل"
                          className="p-1.5 text-slate-500 hover:text-[#0f1f3d] hover:bg-slate-100 rounded-md"
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteEntity(ent)}
                          title="حذف" aria-label="حذف"
                          className="p-1.5 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded-md"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        {filtered.length > limit && (
          <button
            type="button"
            onClick={() => setLimit((n) => n + PAGE_SIZE)}
            className="w-full py-3 border-t border-slate-200 text-xs font-semibold text-[#9a732f] hover:bg-slate-50"
          >
            عرض المزيد (يظهر {limit} من {filtered.length})
          </button>
        )}
      </div>
    </div>
  );
}
