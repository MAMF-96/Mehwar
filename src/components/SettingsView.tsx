import { useState, ChangeEvent, FormEvent } from 'react';
import { Download, Upload, RotateCcw, Sliders, KeyRound, FilePlus } from 'lucide-react';
import { AppState, WorkspacePreset } from '../types/schema';
import { passwordProblem } from '../utils/auth';
import { normalizeState } from '../utils/migrate';
import { VaultSession } from '../utils/session';
import { parseBackup, unlockVault, VaultRecord, WrongPasswordError } from '../utils/vault';
import { ConfirmDialog, Dialog } from './Dialog';

interface SettingsViewProps {
  state: AppState;
  session: VaultSession;
  demoState: AppState;
  emptyState: AppState;
  onUpdateCustomPreset: (preset: WorkspacePreset) => void;
  onReplaceState: (next: AppState, action: string, details: string) => void;
  onExported: (details: string) => void;
  onAudit: (action: string, details: string) => void;
  onOpenSetupWizard: () => void;
}

interface Replacement {
  next: AppState;
  action: string;
  label: string;
}

const describe = (s: AppState) =>
  `${s.entities.length} كيان، ${s.cases.length} ملف، ${s.archivedSnapshots.length} لقطة أرشيف`;

const splitTags = (text: string) =>
  text
    .split(/[,،]+/)
    .map((s) => s.trim())
    .filter(Boolean);

export function SettingsView({
  state,
  session,
  demoState,
  emptyState,
  onUpdateCustomPreset,
  onReplaceState,
  onExported,
  onAudit,
  onOpenSetupWizard,
}: SettingsViewProps) {
  const [draft, setDraft] = useState<WorkspacePreset>(state.customPreset);
  const [tagsText, setTagsText] = useState(state.customPreset.relationSuggestions.join('، '));
  const [status, setStatus] = useState<{ text: string; failed?: boolean } | null>(null);
  const [replacement, setReplacement] = useState<Replacement | null>(null);
  const [lockedBackup, setLockedBackup] = useState<VaultRecord | null>(null);
  const [backupPwd, setBackupPwd] = useState('');
  const [backupError, setBackupError] = useState<string | null>(null);

  // Admin password change state
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [pwdSuccess, setPwdSuccess] = useState<string | null>(null);
  const [pwdBusy, setPwdBusy] = useState(false);

  const showPreset = (preset: WorkspacePreset) => {
    setDraft(preset);
    setTagsText(preset.relationSuggestions.join('، '));
  };

  const handlePasswordChange = async (e: FormEvent) => {
    e.preventDefault();
    setPwdSuccess(null);
    const problem = passwordProblem(newPwd, confirmPwd);
    setPwdError(problem);
    if (problem) return;
    setPwdBusy(true);
    try {
      await session.changePassword(currentPwd, newPwd);
      onAudit('تغيير كلمة مرور المدير', 'تم تحديث كلمة المرور بنجاح.');
      setCurrentPwd('');
      setNewPwd('');
      setConfirmPwd('');
      setPwdSuccess('تم تحديث كلمة المرور. النسخ الاحتياطية السابقة ما زالت تُفتح بالكلمة القديمة.');
    } catch (err) {
      setPwdError(
        err instanceof WrongPasswordError ? 'كلمة المرور الحالية غير صحيحة.' : `لم تتغير كلمة المرور: ${String(err)}`
      );
    } finally {
      setPwdBusy(false);
    }
  };

  const handleExport = async () => {
    try {
      const blob = new Blob([await session.exportBackup(state)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mihwar-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      onExported(describe(state));
      setStatus({ text: 'تم تصدير نسخة مشفرة. تُفتح بكلمة مرور المدير الحالية.' });
    } catch (err) {
      setStatus({ text: `تعذّر تصدير النسخة: ${String(err)}`, failed: true });
    }
  };

  const askToRestore = (raw: unknown) =>
    setReplacement({
      next: normalizeState(raw),
      action: 'استعادة نسخة احتياطية',
      label: 'استعادة النسخة',
    });

  const handleImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStatus(null);
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const encrypted = parseBackup(parsed);
      if (encrypted) {
        setBackupPwd('');
        setBackupError(null);
        setLockedBackup(encrypted);
      } else {
        askToRestore(parsed);
      }
    } catch (err) {
      setStatus({ text: `ملف النسخة الاحتياطية غير صالح: ${err instanceof Error ? err.message : ''}`, failed: true });
    }
  };

  const handleUnlockBackup = async (e: FormEvent) => {
    e.preventDefault();
    if (!lockedBackup) return;
    try {
      askToRestore((await unlockVault(lockedBackup, backupPwd)).state);
      setLockedBackup(null);
    } catch (err) {
      setBackupError(err instanceof WrongPasswordError ? 'كلمة المرور غير صحيحة.' : `الملف تالف: ${String(err)}`);
    }
  };

  const handleSaveCustom = (e: FormEvent) => {
    e.preventDefault();
    const saved = { ...draft, relationSuggestions: splitTags(tagsText) };
    onUpdateCustomPreset(saved);
    showPreset(saved);
    setStatus({ text: 'تم حفظ إعدادات الوضع المخصص.' });
  };

  return (
    <div className="space-y-8 max-w-4xl">
      <div className="pb-5 border-b border-slate-200">
        <h1 className="text-2xl font-bold text-[#0f1f3d]">الإعدادات والنسخ الاحتياطي</h1>
        <p className="text-sm text-slate-600 mt-1">
          البيانات مشفّرة ومحفوظة في هذا المتصفح على هذا الجهاز فقط. مسح بيانات المتصفح يحذفها، فاحتفظ بنسخة احتياطية حديثة.
        </p>
      </div>

      {status && (
        <div
          role="status"
          className={`p-3.5 border rounded-xl text-sm ${
            status.failed
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          {status.text}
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
          <div role="alert" className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs font-semibold text-rose-800">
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
            disabled={pwdBusy}
            className="disabled:opacity-60 px-5 py-2 text-xs font-bold text-white bg-[#0f1f3d] hover:bg-[#172d54] rounded-lg"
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
            onClick={() => void handleExport()}
            className="flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#0f1f3d] hover:bg-[#172d54] rounded-lg"
          >
            <Download size={15} />
            تصدير نسخة احتياطية مشفرة
          </button>

          <label className="flex items-center gap-2 px-4 py-2 text-sm font-semibold text-[#0f1f3d] bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer">
            <Upload size={15} />
            استيراد / استعادة نسخة
            <input type="file" accept=".json" onChange={handleImport} className="hidden" />
          </label>

          <button
            type="button"
            onClick={() => setReplacement({ next: demoState, action: 'تحميل البيانات التجريبية', label: 'تحميل البيانات التجريبية' })}
            className="flex items-center gap-2 px-4 py-2 text-sm font-semibold text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded-lg"
          >
            <RotateCcw size={15} />
            إعادة البيانات التجريبية
          </button>
          <button
            type="button"
            onClick={() => setReplacement({ next: emptyState, action: 'مسح كل البيانات', label: 'مسح كل البيانات' })}
            className="flex items-center gap-2 px-4 py-2 text-sm font-semibold text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded-lg"
          >
            <FilePlus size={15} />
            بدء قاعدة فارغة
          </button>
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
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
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

      {lockedBackup && (
        <Dialog label="كلمة مرور النسخة الاحتياطية" onClose={() => setLockedBackup(null)} size="max-w-md">
          <form onSubmit={handleUnlockBackup} className="bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-4">
            <label className="block">
              <span className="text-sm font-bold text-[#0f1f3d] block mb-1">كلمة مرور النسخة الاحتياطية</span>
              <span className="text-xs text-slate-600 block mb-2">كلمة مرور المدير وقت تصدير هذه النسخة.</span>
              <input
                type="password"
                required
                autoFocus
                autoComplete="off"
                value={backupPwd}
                onChange={(e) => setBackupPwd(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </label>
            {backupError && (
              <p role="alert" className="text-xs font-semibold text-rose-700">
                {backupError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLockedBackup(null)}
                className="px-4 py-2 text-sm text-slate-700 hover:bg-slate-200/70 rounded-lg"
              >
                إلغاء
              </button>
              <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-[#0f1f3d] rounded-lg">
                فتح النسخة
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {replacement && (
        <ConfirmDialog
          title={`${replacement.label}؟`}
          message={`سيُستبدل كل ما هو موجود الآن (${describe(state)}) بـ (${describe(replacement.next)}). لا يمكن التراجع إلا من نسخة احتياطية.`}
          confirmLabel={replacement.label}
          onConfirm={() => {
            onReplaceState(replacement.next, replacement.action, describe(replacement.next));
            showPreset(replacement.next.customPreset);
            setStatus({ text: `تم: ${replacement.label} (${describe(replacement.next)}).` });
            setReplacement(null);
          }}
          onClose={() => setReplacement(null)}
        />
      )}
    </div>
  );
}
