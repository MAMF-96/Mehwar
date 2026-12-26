import { useState, useMemo } from 'react';
import { X, Calculator } from 'lucide-react';
import { calculateInheritance } from '../utils/inheritance';

interface InheritanceModalProps {
  personName?: string;
  onClose: () => void;
}

export function InheritanceModal({ personName, onClose }: InheritanceModalProps) {
  const [estateValue, setEstateValue] = useState<string>('1000000');
  const [deceasedGender, setDeceasedGender] = useState<'male' | 'female'>('male');
  const [hasSpouse, setHasSpouse] = useState(true);
  const [hasFather, setHasFather] = useState(false);
  const [hasMother, setHasMother] = useState(true);
  const [sons, setSons] = useState<number>(2);
  const [daughters, setDaughters] = useState<number>(1);
  const [brothers, setBrothers] = useState<number>(0);

  const calculation = useMemo(
    () =>
      calculateInheritance({
        estate: Number(estateValue),
        deceasedGender,
        hasSpouse,
        hasFather,
        hasMother,
        sons,
        daughters,
        brothers,
      }),
    [estateValue, deceasedGender, hasSpouse, hasFather, hasMother, sons, daughters, brothers]
  );

  const fmtMoney = (n: number) =>
    new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 0 }).format(Math.round(n));

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <Calculator size={18} className="text-[#9a732f]" />
            <div>
              <h3 className="text-base font-bold text-[#0f1f3d]">حاسبة المواريث الشرعية</h3>
              {personName && <p className="text-xs text-slate-500">تركة: {personName}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1.5">قيمة صافي التركة (جنيه مصري)</span>
              <input
                type="number"
                min={0}
                value={estateValue}
                onChange={(e) => setEstateValue(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums focus:border-[#b48a3e]"
              />
            </label>
            <div>
              <span className="text-xs font-semibold text-slate-700 block mb-1.5">جنس المتوفى</span>
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setDeceasedGender('male')}
                  className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    deceasedGender === 'male' ? 'bg-white text-[#0f1f3d] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  ذكر
                </button>
                <button
                  type="button"
                  onClick={() => setDeceasedGender('female')}
                  className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    deceasedGender === 'female' ? 'bg-white text-[#0f1f3d] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  أنثى
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 border-t border-b border-slate-100 py-4">
            <label className="flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={hasSpouse}
                onChange={(e) => setHasSpouse(e.target.checked)}
                className="rounded border-slate-300 text-[#0f1f3d]"
              />
              {deceasedGender === 'male' ? 'زوجة على قيد الحياة' : 'زوج على قيد الحياة'}
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={hasMother}
                onChange={(e) => setHasMother(e.target.checked)}
                className="rounded border-slate-300 text-[#0f1f3d]"
              />
              الأم
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={hasFather}
                onChange={(e) => setHasFather(e.target.checked)}
                className="rounded border-slate-300 text-[#0f1f3d]"
              />
              الأب
            </label>

            <label className="block">
              <span className="text-xs text-slate-600 block mb-1">عدد الأبناء (ذكور)</span>
              <input
                type="number"
                min={0}
                max={20}
                value={sons}
                onChange={(e) => setSons(Math.max(0, Math.floor(Number(e.target.value)) || 0))}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-sm tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-xs text-slate-600 block mb-1">عدد البنات (إناث)</span>
              <input
                type="number"
                min={0}
                max={20}
                value={daughters}
                onChange={(e) => setDaughters(Math.max(0, Math.floor(Number(e.target.value)) || 0))}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-sm tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-xs text-slate-600 block mb-1">إخوة أشقاء (ذكور)</span>
              <input
                type="number"
                min={0}
                max={20}
                value={brothers}
                onChange={(e) => setBrothers(Math.max(0, Math.floor(Number(e.target.value)) || 0))}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-sm tabular-nums"
              />
            </label>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 text-start font-semibold">الوارث</th>
                  <th className="py-2.5 text-start font-semibold">السند الشرعي</th>
                  <th className="py-2.5 text-end font-semibold">النسبة</th>
                  <th className="py-2.5 text-end font-semibold">القيمة التقديرية</th>
                  <th className="py-2.5 text-end font-semibold">نصيب الفرد</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {calculation.rows.map((row) => (
                  <tr key={row.heir}>
                    <td className="py-2.5 font-semibold text-slate-900">{row.heir}</td>
                    <td className="py-2.5 text-xs text-slate-600">{row.basis}</td>
                    <td className="py-2.5 text-end tabular-nums font-medium text-[#0f1f3d]">
                      {row.percent.toFixed(2)}%
                    </td>
                    <td className="py-2.5 text-end tabular-nums font-semibold text-slate-900">
                      {fmtMoney(row.amount)} ج.م
                    </td>
                    <td className="py-2.5 text-end tabular-nums text-slate-600">
                      {fmtMoney(row.amount / row.count)} ج.م
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
            {calculation.note}
          </p>
          <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5">
            لا تشمل الحاسبة: الأخوات، الإخوة لأب أو لأم، الأجداد والجدات، الأحفاد، الوصية الواجبة، والديون والوصايا. عند وجود أي منها يُرجع إلى مختص. نصيب الزوجة هو نصيب جميع الزوجات معاً.
          </p>
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50/70 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-semibold text-white bg-[#0f1f3d] rounded-lg hover:bg-[#172d54] transition-colors"
          >
            إغلاق الحاسبة
          </button>
        </div>
      </div>
    </div>
  );
}
