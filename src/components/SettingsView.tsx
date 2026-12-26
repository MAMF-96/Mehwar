import { useState, ChangeEvent } from 'react';
import { Download, Upload, RotateCcw, Sliders, KeyRound } from 'lucide-react';
import { AppState, WorkspacePreset } from '../types/schema';
import { verifyAdminPassword, hashPasswordSync } from '../utils/auth';

interface SettingsViewProps {
  state: AppState;
  onUpdateCustomPreset: (preset: WorkspacePreset) => void;
  onRestoreState: (next: AppState) => void;
  onResetSampleData: () => void;
  onChangeAdminPassword: (newHash: string) => void;
  onOpenSetupWizard: () => void;
}

export function SettingsView({
  state,
  onUpdateCustomPreset,
  onRestoreState,
  onResetSampleData,
  onChangeAdminPassword,
  onOpenSetupWizard,
}: SettingsViewProps) {
  const [draft, setDraft] = useState<WorkspacePreset>(state.customPreset);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  // Admin password change state
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [pwdSuccess, setPwdSuccess] = useState<string | null>(null);

  const handlePasswordChange = (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError(null);
    setPwdSuccess(null);
    if (!verifyAdminPassword(currentPwd, state.adminPasswordHash)) {
      setPwdError('كلمة المرور الحالية غير صحيحة.');
      return;
    }
    if (newPwd.trim().length < 4) {
      setPwdError('يجب أن تكون كلمة المرور الجديدة 4 أحرف أو أرقام على الأقل.');
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdError('تأكيد كلمة المرور الجديدة غير متطابق.');
      return;
    }
    onChangeAdminPassword(hashPasswordSync(newPwd));
    setCurrentPwd('');
    setNewPwd('');
    setConfirmPwd('');
    setPwdSuccess('تم تحديث كلمة مرور المدير بنجاح.');
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mihwar-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage('تم تصدير النسخة الاحتياطية بنجاح (JSON).');
  };

  const handleImport = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as AppState;
        if (parsed && Array.isArray(parsed.entities) && Array.isArray(parsed.cases)) {
          onRestoreState(parsed);
          setStatusMessage('تم استعادة النسخة الاحتياطية بنجاح.');
        } else {
          setStatusMessage('ملف النسخة الاحتياطية غير صالح.');
        }
      } catch {
        setStatusMessage('تعذّر قراءة ملف JSON.');
      }
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleSaveCustom = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateCustomPreset(draft);
    setStatusMessage('تم حفظ إعدادات الوضع المخصص.');
  };

  return (
    <div className="space-y-8 max-w-4xl">
      <div className="pb-5 border-b border-slate-200">
        <h1 className="text-2xl font-bold text-[#0f1f3d]">الإعدادات والنسخ الاحتياطي</h1>
        <p className="text-sm text-slate-600 mt-1">
          جميع البيانات محفوظة محلياً دون اتصال عبر IndexedDB مع نسخة احتياطية فورية في localStorage.
        </p>
      </div>

      {statusMessage && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-900">
          {statusMessage}
        </div>
      )}

      {/* Admin Password Protection */}
      <form onSubmit={handlePasswordChange} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound size={17} className="text-[#9a732f]" />
          <h2 className="text-base font-bold text-[#0f1f3d]">أمان حساب المدير وتغيير كلمة المرور</h2>
        </div>
        <p className="text-xs text-slate-600">
          تُستخدم كلمة المرور لفتح لوحة التحكم الكاملة والأرشيف ومراجعة الموافقات. يمكنك قفل البرنامج فوراً بالاختصار <span className="font-mono font-semibold text-[#0f1f3d]">Ctrl + L</span>.
        </p>

        {pwdError && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs font-semibold text-rose-800">
            {pwdError}
          </div>
        )}
        {pwdSuccess && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-semibold text-emerald-800">
            {pwdSuccess}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="block">
            <span className="text-xs font-semibold text-slate-700 block mb-1">كلمة المرور الحالية</span>
            <input
              type="password"
              value={currentPwd}
              onChange={(e) => setCurrentPwd(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-slate-700 block mb-1">كلمة المرور الجديدة</span>
            <input
              type="password"
              value={newPwd}
              onChange={(e) => setNewPwd(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-slate-700 block mb-1">تأكيد كلمة المرور الجديدة</span>
            <input
              type="password"
              value={confirmPwd}
              onChange={(e) => setConfirmPwd(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
            />
          </label>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="px-5 py-2 text-xs font-bold text-white bg-[#0f1f3d] hover:bg-[#172d54] rounded-lg"
          >
            تحديث كلمة المرور
          </button>
        </div>
      </form>

      {/* Backup & Restore */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="text-base font-bold text-[#0f1f3d]">النسخ الاحتياطي واستعادة البيانات</h2>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExport}
            className="flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#0f1f3d] hover:bg-[#172d54] rounded-lg"
          >
            <Download size={15} />
            تصدير نسخة احتياطية (JSON)
          </button>

          <label className="flex items-center gap-2 px-4 py-2 text-sm font-semibold text-[#0f1f3d] bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer">
            <Upload size={15} />
            استيراد / استعادة نسخة
            <input type="file" accept=".json" onChange={handleImport} className="hidden" />
          </label>

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="flex items-center gap-2 px-4 py-2 text-sm font-semibold text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded-lg"
            >
              <RotateCcw size={15} />
              إعادة البيانات التجريبية
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onResetSampleData();
                  setConfirmReset(false);
                  setStatusMessage('تمت استعادة البيانات المصرية التجريبية الافتراضية.');
                }}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-rose-700 rounded-lg"
              >
                تأكيد إعادة الضبط
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-3 py-2 text-xs text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                إلغاء
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Custom Mode Field Customizer */}
      <form onSubmit={handleSaveCustom} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sliders size={17} className="text-[#9a732f]" />
            <h2 className="text-base font-bold text-[#0f1f3d]">تخصيص «الوضع المخصص» بحرية</h2>
          </div>
          <button
            type="button"
            onClick={onOpenSetupWizard}
            className="px-3 py-1.5 rounded-lg border border-[#b48a3e] text-[#9a732f] hover:bg-amber-50 text-xs font-bold"
          >
            معالج اختيار البيانات الرئيسية والفرعية
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="block">
            <span className="text-xs font-semibold text-slate-700 block mb-1">مسمى القضايا / الملفات</span>
            <input
              type="text"
              value={draft.labels.cases}
              onChange={(e) => setDraft({ ...draft, labels: { ...draft.labels, cases: e.target.value } })}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-slate-700 block mb-1">مسمى الكيان الرئيسي</span>
            <input
              type="text"
              value={draft.labels.mainEntity}
              onChange={(e) =>
                setDraft({ ...draft, labels: { ...draft.labels, mainEntity: e.target.value } })
              }
              className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-slate-700 block mb-1">مسمى الخريطة</span>
            <input
              type="text"
              value={draft.labels.map}
              onChange={(e) => setDraft({ ...draft, labels: { ...draft.labels, map: e.target.value } })}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
          {draft.customFields.map((field, idx) => (
            <label key={field.key} className="block">
              <span className="text-xs text-slate-600 block mb-1">تسمية الحقل المخصص {idx + 1}</span>
              <input
                type="text"
                value={field.label}
                onChange={(e) => {
                  const nextFields = [...draft.customFields];
                  nextFields[idx] = { ...field, label: e.target.value };
                  setDraft({ ...draft, customFields: nextFields });
                }}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </label>
          ))}
        </div>

        <label className="block">
          <span className="text-xs font-semibold text-slate-700 block mb-1">
            وسوم العلاقات المقترحة (افصل بفاصلة)
          </span>
          <input
            type="text"
            value={draft.relationSuggestions.join('، ')}
            onChange={(e) =>
              setDraft({
                ...draft,
                relationSuggestions: e.target.value
                  .split(/[,،]+/)
                  .map((s) => s.trim())
                  .filter(Boolean),
              })
            }
            className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
          />
        </label>

        <div className="flex justify-end">
          <button
            type="submit"
            className="px-5 py-2 text-sm font-semibold text-white bg-[#0f1f3d] hover:bg-[#172d54] rounded-lg"
          >
            حفظ تخصيص الوضع
          </button>
        </div>
      </form>
    </div>
  );
}
