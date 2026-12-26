import { useState, FormEvent } from 'react';
import { WrongPasswordError } from '../utils/vault';
import { FilePlus2, Lock, ShieldCheck, ArrowLeft, Eye, EyeOff } from 'lucide-react';

interface EntryGateProps {
  onEnterDataEntry: () => void;
  /** Rejects with WrongPasswordError when the password is wrong */
  onAdminLogin: (password: string) => Promise<void>;
}

export function EntryGate({ onEnterDataEntry, onAdminLogin }: EntryGateProps) {
  const [showAdminForm, setShowAdminForm] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setError('يرجى إدخال كلمة مرور المدير.');
      return;
    }
    setBusy(true);
    try {
      await onAdminLogin(password);
    } catch (err) {
      setBusy(false);
      if (err instanceof WrongPasswordError) {
        setError('كلمة المرور غير صحيحة. حاول مرة أخرى.');
        setPassword('');
      } else {
        setError(`تعذّر فتح البيانات: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  };

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-[#f8fafc] flex flex-col justify-between px-4 py-8"
    >
      {/* Top minimal brand bar */}
      <div className="max-w-4xl w-full mx-auto flex items-center justify-between">
        <div>
          <div className="text-2xl font-bold text-[#0f1f3d] tracking-tight">مِحور</div>
          <div className="text-xs text-[#9a732f] font-medium">منصة إدارة البيانات وشبكات العلاقات</div>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-slate-500">
          <ShieldCheck size={15} className="text-[#9a732f]" />
          <span>بيانات مشفّرة على هذا الجهاز فقط</span>
        </div>
      </div>

      {/* Main Centered Two-Path Access Card */}
      <main className="w-full max-w-2xl mx-auto my-auto py-8">
        <div className="text-center mb-8">
          <h1 className="text-2xl sm:text-3xl font-bold text-[#0f1f3d]">
            اختر مسار الدخول
          </h1>
          <p className="text-sm text-slate-600 mt-2">
            قاعدة البيانات والخريطة والأرشيف متاحة فقط لحساب المدير. موظفو الإدخال يستخدمون نموذجاً معزولاً دون الاطلاع على السجلات السابقة.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Option 1: Isolated Data Entry */}
          <button
            type="button"
            onClick={onEnterDataEntry}
            className="group text-start bg-white border border-slate-200 hover:border-[#b48a3e] rounded-2xl p-6 transition-all shadow-sm hover:shadow-md flex flex-col justify-between min-h-[210px]"
          >
            <div>
              <div className="w-11 h-11 rounded-xl bg-slate-100 group-hover:bg-[#b48a3e]/12 flex items-center justify-center mb-4 transition-colors">
                <FilePlus2 size={22} className="text-[#0f1f3d] group-hover:text-[#9a732f]" />
              </div>
              <h2 className="text-lg font-bold text-[#0f1f3d]">واجهة إدخال البيانات</h2>
              <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                إضافة سجل جديد أو تقديم طلب تعديل برقم مرجعي. لا تتطلب كلمة مرور ولا تعرض أي بيانات سابقة أو خرائط أو بحث.
              </p>
            </div>
            <div className="mt-5 flex items-center gap-1.5 text-xs font-bold text-[#9a732f]">
              <span>الدخول مباشرة للنموذج</span>
              <ArrowLeft size={14} className="transition-transform group-hover:-translate-x-1" />
            </div>
          </button>

          {/* Option 2: Admin Login */}
          <div className="bg-[#0f1f3d] text-white border border-[#0f1f3d] rounded-2xl p-6 shadow-md flex flex-col justify-between min-h-[210px]">
            <div>
              <div className="w-11 h-11 rounded-xl bg-white/10 flex items-center justify-center mb-4">
                <Lock size={21} className="text-[#c8a256]" />
              </div>
              <h2 className="text-lg font-bold text-white">دخول المدير</h2>
              <p className="text-xs text-slate-300 mt-2 leading-relaxed">
                صلاحية كاملة للوحة التحكم، الخريطة، البحث العميق، الأرشيف، ومراجعة الموافقات وطلبات التعديل.
              </p>
            </div>

            {!showAdminForm ? (
              <button
                type="button"
                onClick={() => {
                  setShowAdminForm(true);
                  setError(null);
                }}
                className="mt-5 w-full py-2.5 px-4 rounded-xl bg-[#b48a3e] hover:bg-[#9a732f] text-white text-sm font-bold transition-colors"
              >
                فتح لوحة المدير
              </button>
            ) : (
              <form onSubmit={handleSubmit} className="mt-5 space-y-2.5">
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="كلمة مرور المدير"
                    aria-label="كلمة مرور المدير"
                    autoComplete="current-password"
                    autoFocus
                    className="w-full h-10 ps-3 pe-9 rounded-lg bg-white/10 border border-white/20 text-white placeholder:text-slate-400 text-sm focus:outline-none focus:border-[#c8a256]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-300 hover:text-white"
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>

                {error && <p role="alert" className="text-xs text-rose-300 font-medium">{error}</p>}

                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="disabled:opacity-60 flex-1 h-9 rounded-lg bg-[#b48a3e] hover:bg-[#9a732f] text-white text-xs font-bold transition-colors"
                  >
                    {busy ? 'جارٍ فك التشفير...' : 'تأكيد الدخول'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAdminForm(false);
                      setPassword('');
                      setError(null);
                    }}
                    className="h-9 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 text-xs transition-colors"
                  >
                    إلغاء
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </main>

      <footer className="max-w-4xl w-full mx-auto text-center text-[11px] text-slate-500">
        واجهة محمية — لا تظهر أي سجلات أو علاقات قبل مصادقة المدير
      </footer>
    </div>
  );
}
