import { useCallback, useId, useState } from 'react';
import { Search, X } from 'lucide-react';
import { Entity } from '../types/schema';
import { PeopleIndex } from '../utils/peopleIndex';
import { isLargeId } from '../utils/largeStore';
import { useAsync } from '../utils/useAsync';
import { useLargePeople } from '../utils/useLargePeople';

const MAX_OPTIONS = 12;

const describe = (e: Entity) =>
  [e.core.name, e.identifiers.nationalId || e.identifiers.code || e.identifiers.phones[0]].filter(Boolean).join(' — ');

interface EntityPickerProps {
  label: string;
  index: PeopleIndex;
  /** Shown as the current choice. Leave out when each choice is added to a list. */
  value?: string;
  onChange: (id: string) => void;
  /** Keeps the label for screen readers only */
  hideLabel?: boolean;
}

/** Finds one person by any of their data. A plain select cannot list a million people. */
export function EntityPicker({ label, index, value, onChange, hideLabel = false }: EntityPickerProps) {
  const listId = useId();
  const large = useLargePeople();
  const [query, setQuery] = useState<string | null>(null);
  const selected = value ? index.get(value) : undefined;
  const open = query !== null;

  const { value: found, done } = useAsync(
    useCallback(
      async (signal: AbortSignal) => {
        if (query === null) return [];
        if (!query.trim()) return index.entities.slice(0, MAX_OPTIONS);
        const own = await index.search(query, { max: MAX_OPTIONS, signal });
        if (own.length === MAX_OPTIONS) return own;
        const more = await large.search(query, MAX_OPTIONS, signal);
        return [...own, ...more.filter((e) => !index.get(e.core.id))].slice(0, MAX_OPTIONS);
      },
      [index, query, large]
    )
  );

  const choose = async (id: string) => {
    if (isLargeId(id) && !index.get(id)) await large.bring(id);
    onChange(id);
    setQuery(null);
  };

  return (
    <div
      className="relative"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setQuery(null);
      }}
    >
      <label className="block">
        <span className={hideLabel ? 'sr-only' : 'text-xs font-semibold text-slate-700 block mb-1'}>{label}</span>
        <span className="relative flex items-center">
          <Search size={14} className="absolute start-3 text-slate-400 pointer-events-none" />
          <input
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            autoComplete="off"
            value={query ?? (selected ? describe(selected) : '')}
            placeholder="ابحث بالاسم أو الرقم أو الهاتف..."
            onFocus={() => setQuery('')}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && open) {
                // Closes the list, not the dialog around it.
                e.preventDefault();
                e.stopPropagation();
                setQuery(null);
              } else if (e.key === 'Enter' && open) {
                e.preventDefault();
                if (done && found?.[0]) void choose(found[0].core.id);
              }
            }}
            className="w-full h-10 ps-9 pe-9 rounded-lg border border-slate-300 text-sm bg-white text-slate-900"
          />
          {selected && !open && value && (
            <button type="button" onClick={() => void choose('')} aria-label={`مسح: ${label}`} className="absolute end-2 p-1 text-slate-400">
              <X size={14} />
            </button>
          )}
        </span>
      </label>
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          className="absolute z-40 mt-1 w-full max-h-60 overflow-y-auto bg-white border border-slate-300 rounded-lg shadow-lg"
        >
          {!done && <li className="px-3 py-2 text-xs text-slate-500">جارٍ البحث...</li>}
          {done && found?.length === 0 && <li className="px-3 py-2 text-xs text-slate-500">لا توجد نتائج</li>}
          {found?.map((e) => (
            <li key={e.core.id} role="option" aria-selected={e.core.id === value}>
              <button
                type="button"
                onClick={() => void choose(e.core.id)}
                className="w-full px-3 py-2 text-start text-sm text-slate-900 hover:bg-slate-100 focus:bg-slate-100"
              >
                {describe(e)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
