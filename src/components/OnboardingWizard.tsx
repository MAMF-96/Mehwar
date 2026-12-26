import { useState, FormEvent } from 'react';
import { Plus, Trash2, CheckCircle2, Sliders, Star, Layers } from 'lucide-react';
import { WorkspacePreset, WorkspaceCustomField } from '../types/schema';
import { CORE_IDENTIFIER_OPTIONS } from '../data/presets';
import { generateId } from '../utils/text';

interface OnboardingWizardProps {
  initialPreset: WorkspacePreset;
  onComplete: (configuredPreset: WorkspacePreset) => void;
  onCancel?: () => void;
}

export function OnboardingWizard({
  initialPreset,
  onComplete,
  onCancel,
}: OnboardingWizardProps) {
  const [name, setName] = useState(initialPreset.name);
  const [labels, setLabels] = useState(initialPreset.labels);
  const [primaryIdentifiers, setPrimaryIdentifiers] = useState<string[]>(
    initialPreset.primaryIdentifiers || ['phones', 'nationalId']
  );
  const [customFields, setCustomFields] = useState<WorkspaceCustomField[]>(
    initialPreset.customFields.map((f) => ({
      ...f,
      isPrimary: f.isPrimary ?? true,
    }))
  );
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldPrimary, setNewFieldPrimary] = useState(true);

  const toggleCorePrimary = (key: string) => {
    setPrimaryIdentifiers((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const toggleCustomPrimary = (key: string) => {
    setCustomFields((prev) =>
      prev.map((f) => (f.key === key ? { ...f, isPrimary: !f.isPrimary } : f))
    );
  };

  const handleAddField = () => {
    const trimmed = newFieldLabel.trim();
    if (!trimmed) return;
    setCustomFields((prev) => [
      ...prev,
      {
        key: generateId('field'),
        label: trimmed,
        placeholder: `أدخل ${trimmed}`,
        isPrimary: newFieldPrimary,
      },
    ]);
    setNewFieldLabel('');
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onComplete({
      ...initialPreset,
      id: 'custom',
      name: name.trim() || 'مساحة العمل المخصصة',
      shortName: 'مخصص',
      labels,
      primaryIdentifiers,
      customFields: customFields.filter((f) => f.label.trim()),
    });
  };

  const primaryCount =
    primaryIdentifiers.length + customFields.filter((f) => f.isPrimary).length;
  const secondaryCount =
    CORE_IDENTIFIER_OPTIONS.length -
    primaryIdentifiers.length +
    customFields.filter((f) => !f.isPrimary).length;

  return (
    <div dir="rtl" className="min-h-screen bg-[#f8fafc] py-8 px-4 flex flex-col">
      <div className="max-w-4xl w-full mx-auto space-y-6">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold text-[#9a732f] mb-1">
              <Sliders size={14} />
              <span>إعداد التشغيل الأول — الوضع المخصص</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#0f1f3d]">
              حدد بياناتك الرئيسية والفرعية
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              البيانات التي تختارها كـ <strong>«رئيسية»</strong> تظهر أولاً في كل بطاقة ونموذج إدخال، وباقي الحقول تُعرض تلقائياً بشكل <strong>«فرعي»</strong> منظم.
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs font-bold tabular-nums">
            <span className="flex items-center gap-1.5 text-[#9a732f]">
              <Star size={13} />
              {primaryCount} رئيسي
            </span>
            <span className="text-slate-300">|</span>
            <span className="flex items-center gap-1.5 text-slate-600">
              <Layers size={13} />
              {secondaryCount} فرعي
            </span>
          </div>
        </header>

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* 1. Workspace Labels */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <h2 className="text-base font-bold text-[#0f1f3d]">1. مسميات نظامك</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <label className="block sm:col-span-2 lg:col-span-1">
                <span className="text-xs font-semibold text-slate-700 block mb-1">اسم مساحة العمل</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-slate-700 block mb-1">مسمى الملفات / القضايا</span>
                <input
                  type="text"
                  value={labels.cases}
                  onChange={(e) => setLabels({ ...labels, cases: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-slate-700 block mb-1">مسمى الكيان الرئيسي</span>
                <input
                  type="text"
                  value={labels.mainEntity}
                  onChange={(e) => setLabels({ ...labels, mainEntity: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-slate-700 block mb-1">مسمى الخريطة</span>
                <input
                  type="text"
                  value={labels.map}
                  onChange={(e) => setLabels({ ...labels, map: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-slate-700 block mb-1">مسمى قائمة الكيانات</span>
                <input
                  type="text"
                  value={labels.entities}
                  onChange={(e) => setLabels({ ...labels, entities: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-slate-700 block mb-1">مسمى الأرشيف</span>
                <input
                  type="text"
                  value={labels.archiveVault}
                  onChange={(e) => setLabels({ ...labels, archiveVault: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </label>
            </div>
          </section>

          {/* 2. Core Identifiers: Primary vs Secondary */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="text-base font-bold text-[#0f1f3d]">2. البيانات الأساسية (رئيسي / فرعي)</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                اختر أي الحقول الأساسية تظهر مباشرة في الواجهة الرئيسية وأيها يظهر في قسم البيانات الفرعية.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {CORE_IDENTIFIER_OPTIONS.map((opt) => {
                const isPrimary = primaryIdentifiers.includes(opt.key);
                return (
                  <div
                    key={opt.key}
                    className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border transition-colors ${
                      isPrimary
                        ? 'border-[#b48a3e] bg-amber-50/40'
                        : 'border-slate-200 bg-slate-50/60'
                    }`}
                  >
                    <span className="text-sm font-semibold text-[#0f1f3d]">{opt.label}</span>
                    <div className="flex items-center p-0.5 rounded-lg bg-white border border-slate-200 shrink-0">
                      <button
                        type="button"
                        onClick={() => !isPrimary && toggleCorePrimary(opt.key)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                          isPrimary
                            ? 'bg-[#0f1f3d] text-white'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        رئيسي
                      </button>
                      <button
                        type="button"
                        onClick={() => isPrimary && toggleCorePrimary(opt.key)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                          !isPrimary
                            ? 'bg-slate-600 text-white'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        فرعي
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 3. Custom Fields Manager */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="text-base font-bold text-[#0f1f3d]">3. الحقول المخصصة الإضافية</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                أضف أي حقول خاصة بطبيعة عملك (مثل: رقم التوكيل، المسمى الوظيفي، كود العملية، الإحداثيات...) وحدد موقعها كـ رئيسي أو فرعي.
              </p>
            </div>

            <div className="space-y-2.5">
              {customFields.map((field) => (
                <div
                  key={field.key}
                  className={`flex flex-wrap items-center gap-2.5 px-3 py-2.5 rounded-xl border ${
                    field.isPrimary
                      ? 'border-[#b48a3e] bg-amber-50/40'
                      : 'border-slate-200 bg-slate-50/60'
                  }`}
                >
                  <input
                    type="text"
                    value={field.label}
                    onChange={(e) =>
                      setCustomFields((prev) =>
                        prev.map((f) =>
                          f.key === field.key ? { ...f, label: e.target.value } : f
                        )
                      )
                    }
                    className="flex-1 min-w-[160px] h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm font-medium"
                  />
                  <div className="flex items-center p-0.5 rounded-lg bg-white border border-slate-200 shrink-0">
                    <button
                      type="button"
                      onClick={() => !field.isPrimary && toggleCustomPrimary(field.key)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                        field.isPrimary
                          ? 'bg-[#0f1f3d] text-white'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      رئيسي
                    </button>
                    <button
                      type="button"
                      onClick={() => field.isPrimary && toggleCustomPrimary(field.key)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                        !field.isPrimary
                          ? 'bg-slate-600 text-white'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      فرعي
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setCustomFields((prev) => prev.filter((f) => f.key !== field.key))
                    }
                    aria-label="حذف الحقل"
                    className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>

            {/* Add New Field Row */}
            <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
              <input
                type="text"
                value={newFieldLabel}
                onChange={(e) => setNewFieldLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddField();
                  }
                }}
                placeholder="اسم حقل جديد (مثال: رقم الملف / القسم / رقم المركبة)"
                className="flex-1 min-w-[200px] h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
              <select
                value={newFieldPrimary ? 'primary' : 'secondary'}
                onChange={(e) => setNewFieldPrimary(e.target.value === 'primary')}
                className="h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
              >
                <option value="primary">رئيسي</option>
                <option value="secondary">فرعي</option>
              </select>
              <button
                type="button"
                onClick={handleAddField}
                className="h-10 px-4 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#0f1f3d] text-xs font-bold flex items-center gap-1.5"
              >
                <Plus size={14} />
                إضافة حقل
              </button>
            </div>
          </section>

          {/* Footer CTA */}
          <div className="flex flex-wrap items-center justify-end gap-3 pb-6">
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="px-5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700"
              >
                إلغاء
              </button>
            )}
            <button
              type="submit"
              className="flex items-center gap-2 px-7 py-2.5 rounded-xl bg-[#0f1f3d] hover:bg-[#172d54] text-white text-sm font-bold shadow-md transition-colors"
            >
              <CheckCircle2 size={17} className="text-[#c8a256]" />
              حفظ الإعدادات وبدء العمل
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
