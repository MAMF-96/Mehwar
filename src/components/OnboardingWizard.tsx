import { useState, FormEvent } from 'react';
import { Plus, Trash2, CheckCircle2, Sliders } from 'lucide-react';
import { WorkspacePreset, WorkspaceCustomField } from '../types/schema';
import { generateId } from '../utils/text';

interface OnboardingWizardProps {
  initialPreset: WorkspacePreset;
  onComplete: (configuredPreset: WorkspacePreset) => void;
  onCancel: () => void;
}

export function OnboardingWizard({
  initialPreset,
  onComplete,
  onCancel,
}: OnboardingWizardProps) {
  const [name, setName] = useState(initialPreset.name);
  const [labels, setLabels] = useState(initialPreset.labels);
  const [customFields, setCustomFields] = useState<WorkspaceCustomField[]>(
    initialPreset.customFields
  );
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const handleAddField = () => {
    const trimmed = newFieldLabel.trim();
    if (!trimmed) return;
    setCustomFields((prev) => [
      ...prev,
      {
        key: generateId('field'),
        label: trimmed,
        placeholder: `أدخل ${trimmed}`,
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
      customFields: customFields.filter((f) => f.label.trim()),
    });
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[#f8fafc] py-8 px-4 flex flex-col">
      <div className="max-w-4xl w-full mx-auto space-y-6">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold text-[#9a732f] mb-1">
              <Sliders size={14} />
              <span>الإعدادات</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#0f1f3d]">
              المسميات والحقول الإضافية
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              سمِّ الأقسام كما تريد، وأضف حقولاً ليست في بياناتك المستوردة. يحدد البرنامج الحقول الرئيسية والفرعية من بياناتك.
            </p>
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
                <span className="text-xs font-semibold text-slate-700 block mb-1">مسمى الملفات</span>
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

          {/* 2. Custom Fields Manager */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="text-base font-bold text-[#0f1f3d]">2. الحقول الإضافية</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                أضف أي حقول خاصة بطبيعة عملك (مثل: رقم العضوية، القسم، التصنيف، الإحداثيات...).
              </p>
            </div>

            <div className="space-y-2.5">
              {customFields.map((field) => (
                <div
                  key={field.key}
                  className="flex flex-wrap items-center gap-2.5 px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50/60"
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
            <button
              type="button"
              onClick={onCancel}
              className="px-5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="flex items-center gap-2 px-7 py-2.5 rounded-xl bg-[#0f1f3d] hover:bg-[#172d54] text-white text-sm font-bold shadow-md transition-colors"
            >
              <CheckCircle2 size={17} className="text-[#c8a256]" />
              حفظ
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
