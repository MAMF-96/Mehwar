import { FormEvent, useState } from 'react';
import { AlertTriangle, KeyRound } from 'lucide-react';
import { passwordProblem } from '../utils/auth';

interface SetupVaultProps {
  /** Data of an earlier, unencrypted version was found on this device */
  hasLegacyData: boolean;
  needsOldPassword: boolean;
  onCreate: (setup: { password: string; oldPassword: string; withDemoData: boolean }) => Promise<string | null>;
}

const INPUT = 'w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:border-[#b48a3e]';

export function SetupVault({ hasLegacyData, needsOldPassword, onCreate }: SetupVaultProps) {
  const [oldPassword, setOldPassword] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [withDemoData, setWithDemoData] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = passwordProblem(password, confirmation);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(await onCreate({ password, oldPassword, withDemoData }));
    setBusy(false);
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[#f8fafc] flex items-center justify-center p-4">
      <form onSubmit={handleSubmit} className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-sm p-6 space-y-4">
        <div>
          <div className="text-2xl font-bold text-[#0f1f3d]">مِحور</div>
          <h1 className="text-base font-bold text-[#0f1f3d] mt-3 flex items-center gap-2">
            <KeyRound size={17} className="text-[#9a732f]" />
            إنشاء كلمة مرور المدير
          </h1>
          <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
            {hasLegacyData
              ? 'عُثر على بياناتك من إصدار سابق غير مشفّر. ستُشفّر بكلمة المرور الجديدة ثم تُحذف النسخة غير المشفرة من هذا المتصفح.'
              : 'تُشفّر كل البيانات بهذه الكلمة وتبقى على هذا الجهاز فقط.'}
          </p>
        </div>

        {needsOldPassword && (
          <label className="block">
            <span className="text-xs font-semibold text-slate-700 block mb-1">كلمة مرور المدير الحالية</span>
            <input type="password" required autoComplete="off" value={oldPassword} onChange={(e) => setOldPassword(e.target.value)} className={INPUT} />
          </label>
        )}
        <label className="block">
          <span className="text-xs font-semibold text-slate-700 block mb-1">كلمة المرور الجديدة</span>
          <input type="password" required autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={INPUT} />
        </label>
        <label className="block">
          <span className="text-xs font-semibold text-slate-700 block mb-1">تأكيد كلمة المرور</span>
          <input type="password" required autoComplete="new-password" value={confirmation} onChange={(e) => setConfirmation(e.target.value)} className={INPUT} />
        </label>

        {!hasLegacyData && (
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={withDemoData} onChange={(e) => setWithDemoData(e.target.checked)} />
            البدء ببيانات تجريبية للتعرف على البرنامج
          </label>
        )}

        <div className="flex gap-2 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
          <AlertTriangle size={15} className="shrink-0 mt-0.5" />
          لا توجد طريقة لاستعادة كلمة المرور. إذا فُقدت، فُقدت البيانات والنسخ الاحتياطية معها. احفظها في مكان آمن.
        </div>

        {error && (
          <p role="alert" className="text-xs font-semibold text-rose-700">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="w-full h-10 rounded-lg bg-[#0f1f3d] hover:bg-[#172d54] text-white text-sm font-bold disabled:opacity-50"
        >
          {busy ? 'جارٍ التشفير...' : 'إنشاء وفتح البرنامج'}
        </button>
      </form>
    </div>
  );
}
