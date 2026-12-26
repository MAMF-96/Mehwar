import { useState, ChangeEvent, FormEvent } from 'react';
import {
  Upload,
  Plus,
  Trash2,
  CheckCircle2,
  FileEdit,
  LogOut,
  Copy,
  Check,
  X,
  Lock,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { Entity, EntityType, ModificationRequest, PendingEntry, WorkspacePreset } from '../types/schema';
import { generateId } from '../utils/text';
import { readPhoto } from '../utils/photo';
import { Dialog } from './Dialog';

interface ExtraField {
  id: string;
  key: string;
  value: string;
}

interface DataEntryViewProps {
  preset: WorkspacePreset;
  /** Reference number the next new entry gets */
  nextReference: string;
  onSubmitEntry: (entry: PendingEntry) => Promise<void>;
  onSubmitModRequest: (request: ModificationRequest) => Promise<void>;
  onExit: () => void;
}

const MOD_FIELD_OPTIONS = [
  { key: 'phone', label: 'رقم الهاتف' },
  { key: 'name', label: 'الاسم الكامل' },
  { key: 'nationalId', label: 'الرقم القومي' },
  { key: 'motherName', label: 'اسم الأم' },
  { key: 'address', label: 'العنوان' },
  { key: 'email', label: 'البريد الإلكتروني' },
  { key: 'notes', label: 'الملاحظات' },
];

export function DataEntryView({
  preset,
  nextReference,
  onSubmitEntry,
  onSubmitModRequest,
  onExit,
}: DataEntryViewProps) {
  const primaryIds = new Set(preset.primaryIdentifiers || ['phones', 'nationalId']);
  const primaryCustomFields = preset.customFields.filter((f) => f.isPrimary !== false);
  const secondaryCustomFields = preset.customFields.filter((f) => f.isPrimary === false);

  const [showSecondary, setShowSecondary] = useState(false);

  // Core Form Fields (completely isolated — never pre-populated from DB)
  const [submittedBy, setSubmittedBy] = useState('');
  const [name, setName] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [type, setType] = useState<EntityType>('person');
  const [roleLabel, setRoleLabel] = useState('');
  const [photo, setPhoto] = useState('');
  const [phonesText, setPhonesText] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [passport, setPassport] = useState('');
  const [email, setEmail] = useState('');
  const [motherName, setMotherName] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [notes, setNotes] = useState('');
  const [attachmentsText, setAttachmentsText] = useState('');
  const [modeFields, setModeFields] = useState<Record<string, string>>({});
  const [extraFields, setExtraFields] = useState<ExtraField[]>([]);

  // Confirmation banner state
  const [lastRefId, setLastRefId] = useState<string | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Modification request modal state
  const [modOpen, setModOpen] = useState(false);
  const [modRefId, setModRefId] = useState('');
  const [modFieldKey, setModFieldKey] = useState('phone');
  const [modNewValue, setModNewValue] = useState('');
  const [modReason, setModReason] = useState('');
  const [modError, setModError] = useState<string | null>(null);
  const [modSuccess, setModSuccess] = useState<string | null>(null);

  const handlePhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setPhoto(await readPhoto(file));
    } catch {
      setFormError('تعذّرت قراءة الصورة. استخدم ملف JPG أو PNG.');
    }
  };

  const resetForm = () => {
    setName('');
    setNameEn('');
    setType('person');
    setRoleLabel('');
    setPhoto('');
    setPhonesText('');
    setNationalId('');
    setPassport('');
    setEmail('');
    setMotherName('');
    setBirthDate('');
    setAddress('');
    setCode('');
    setNotes('');
    setAttachmentsText('');
    setModeFields({});
    setExtraFields([]);
    setFormError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFormError('يرجى إدخال الاسم الكامل قبل الحفظ.');
      return;
    }

    const phones = phonesText
      .split(/[,،\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const attachments = attachmentsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    const cleanedExtra: Record<string, string> = {};
    for (const f of extraFields) {
      if (f.key.trim() && f.value.trim()) {
        cleanedExtra[f.key.trim()] = f.value.trim();
      }
    }

    const entity: Entity = {
      domain: 'default',
      core: {
        id: generateId('ent-pend'),
        name: name.trim(),
        nameEn: nameEn.trim() || undefined,
        type,
        photo: photo || undefined,
        status: 'active',
        roleLabel: roleLabel.trim() || preset.labels.mainEntity,
        preferredLang: 'auto',
        createdAt: new Date().toISOString(),
      },
      identifiers: {
        nationalId: nationalId.trim() || undefined,
        passport: passport.trim() || undefined,
        phones,
        email: email.trim() || undefined,
        address: address.trim() || undefined,
        birthDate: birthDate || undefined,
        motherName: motherName.trim() || undefined,
        code: code.trim() || nextReference,
      },
      modeFields: Object.fromEntries(
        Object.entries(modeFields).filter(([, v]) => v && v.trim())
      ),
      dynamicRecords:
        Object.keys(cleanedExtra).length > 0
          ? [
              {
                id: generateId('dyn-entry'),
                sourceName: 'حقول إضافية — نموذج الإدخال',
                importedAt: new Date().toISOString(),
                fields: cleanedExtra,
              },
            ]
          : [],
      notes: notes.trim(),
      attachments,
      generation: 2,
    };

    setBusy(true);
    try {
      await onSubmitEntry({
        id: generateId('pend'),
        referenceId: nextReference,
        domain: 'default',
        workspaceMode: 'custom',
        submittedAt: new Date().toISOString(),
        submittedBy: submittedBy.trim() || 'موظف إدخال البيانات',
        status: 'pending',
        entity,
      });
    } catch (err) {
      setFormError(`لم يُحفظ السجل: ${err instanceof Error ? err.message : String(err)}`);
      return;
    } finally {
      setBusy(false);
    }

    resetForm();
    setLastRefId(nextReference);
    setCopiedRef(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCopyRef = () => {
    if (!lastRefId) return;
    navigator.clipboard?.writeText(lastRefId).catch(() => {});
    setCopiedRef(true);
    setTimeout(() => setCopiedRef(false), 2000);
  };

  const handleModSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!modRefId.trim() || !modNewValue.trim() || !modReason.trim()) {
      setModError('يرجى إدخال الرقم المرجعي والقيمة الجديدة المطلوبة وسبب التعديل.');
      return;
    }
    const meta = MOD_FIELD_OPTIONS.find((o) => o.key === modFieldKey) || MOD_FIELD_OPTIONS[0];
    setBusy(true);
    try {
      await onSubmitModRequest({
        id: generateId('mod'),
        referenceId: modRefId.trim(),
        domain: 'default',
        fieldKey: meta.key,
        fieldLabel: meta.label,
        // Staff cannot see the stored value; it is filled in when the admin unlocks.
        originalValue: '',
        requestedValue: modNewValue.trim(),
        reason: modReason.trim(),
        submittedAt: new Date().toISOString(),
        submittedBy: submittedBy.trim() || 'موظف إدخال البيانات',
        status: 'pending',
      });
    } catch (err) {
      setModError(`لم يُرسل الطلب: ${err instanceof Error ? err.message : String(err)}`);
      return;
    } finally {
      setBusy(false);
    }
    setModOpen(false);
    setModSuccess(`تم إرسال طلب تعديل للسجل (${modRefId.trim()}) بنجاح إلى المدير للمراجعة.`);
    setModRefId('');
    setModNewValue('');
    setModReason('');
    setModError(null);
  };

  const renderIdentifierInput = (key: string) => {
    switch (key) {
      case 'phones':
        return (
          <label key={key} className="block">
            <span className="text-xs font-semibold text-slate-700 block mb-1">أرقام الهاتف (افصل بفاصلة)</span>
            <input
              type="text"
              dir="ltr"
              value={phonesText}
              onChange={(e) => setPhonesText(e.target.value)}
              placeholder="01000000000, 01200000000"
              className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
            />
          </label>
        );
      case 'nationalId':
        return (
          <label key={key} className="block">
            <span className="text-xs font-semibold text-slate-700 block mb-1">الرقم القومي / الهوية</span>
            <input
              type="text"
              dir="ltr"
              value={nationalId}
              onChange={(e) => setNationalId(e.target.value)}
              placeholder="14 رقم"
              className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
            />
          </label>
        );
      case 'passport':
        return (
          <label key={key} className="block">
            <span className="text-xs font-semibold text-slate-700 block mb-1">رقم جواز السفر</span>
            <input
              type="text"
              dir="ltr"
              value={passport}
              onChange={(e) => setPassport(e.target.value)}
              placeholder="A12345678"
              className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
            />
          </label>
        );
      case 'email':
        return (
          <label key={key} className="block">
            <span className="text-xs font-semibold text-slate-700 block mb-1">البريد الإلكتروني</span>
            <input
              type="email"
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
            />
          </label>
        );
      case 'motherName':
        return (
          <label key={key} className="block">
            <span className="text-xs font-semibold text-slate-700 block mb-1">اسم الأم</span>
            <input
              type="text"
              value={motherName}
              onChange={(e) => setMotherName(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
            />
          </label>
        );
      case 'birthDate':
        return (
          <label key={key} className="block">
            <span className="text-xs font-semibold text-slate-700 block mb-1">تاريخ الميلاد</span>
            <input
              type="date"
              value={birthDate}
              onChange={(e) => setBirthDate(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
            />
          </label>
        );
      case 'address':
        return (
          <label key={key} className="block">
            <span className="text-xs font-semibold text-slate-700 block mb-1">العنوان التفصيلي</span>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
            />
          </label>
        );
      case 'code':
        return (
          <label key={key} className="block">
            <span className="text-xs font-semibold text-slate-700 block mb-1">الكود المرجعي</span>
            <input
              type="text"
              dir="ltr"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm font-mono"
            />
          </label>
        );
      default:
        return null;
    }
  };

  const ALL_ID_KEYS = ['phones', 'nationalId', 'passport', 'email', 'address', 'motherName', 'birthDate', 'code'];
  const primaryIdKeys = ALL_ID_KEYS.filter((k) => primaryIds.has(k));
  const secondaryIdKeys = ALL_ID_KEYS.filter((k) => !primaryIds.has(k));

  return (
    <div dir="rtl" className="min-h-screen bg-[#f8fafc] flex flex-col">
      {/* Minimal Isolated Top Bar — NO Sidebar, NO Search, NO Map, NO Archive */}
      <header className="sticky top-0 z-20 bg-[#0f1f3d] text-white border-b border-white/10">
        <div className="max-w-4xl mx-auto px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-lg font-bold leading-tight">مِحور — {preset.name}</div>
            <div className="text-[11px] text-[#c8a256] flex items-center gap-1">
              <Lock size={11} />
              <span>واجهة إدخال معزولة — لا يمكن عرض أو تعديل السجلات السابقة</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setModOpen(true);
                setModError(null);
              }}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#b48a3e] hover:bg-[#9a732f] text-white text-xs font-bold transition-colors"
            >
              <FileEdit size={14} />
              طلب تعديل سجل سابق
            </button>
            <button
              type="button"
              onClick={onExit}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors"
            >
              <LogOut size={14} />
              شاشة الدخول
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 py-6 space-y-5">
        {lastRefId && (
          <div
            role="status"
            className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-start gap-3">
              <CheckCircle2 size={22} className="text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-bold text-emerald-950">
                  تم الحفظ بنجاح — الحالة: محفوظ - لا يمكن التعديل
                </div>
                <p className="text-xs text-emerald-800 mt-0.5">
                  تم إرسال السجل إلى قائمة مراجعة المدير. احتفظ بالرقم المرجعي التالي لطلب أي تعديل لاحقاً.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-bold text-emerald-900 bg-white border border-emerald-200 px-3 py-1.5 rounded-lg tabular-nums">
                {lastRefId}
              </span>
              <button
                type="button"
                onClick={handleCopyRef}
                className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 bg-white border border-emerald-200 hover:bg-emerald-100 rounded-lg"
              >
                {copiedRef ? <Check size={13} /> : <Copy size={13} />}
                {copiedRef ? 'نُسخ' : 'نسخ'}
              </button>
            </div>
          </div>
        )}

        {modSuccess && (
          <div
            role="status"
            className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 flex items-center justify-between gap-3 text-xs text-amber-950 font-medium"
          >
            <span>{modSuccess}</span>
            <button
              type="button"
              onClick={() => setModSuccess(null)}
              className="text-amber-700 hover:text-amber-900"
              aria-label="إغلاق"
            >
              <X size={15} />
            </button>
          </div>
        )}

        {/* Submission Form — Primary Data first, Secondary Data collapsible */}
        <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <div>
              <h1 className="text-lg font-bold text-[#0f1f3d]">
                تسجيل {preset.labels.mainEntity} جديد
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                أدخل البيانات الرئيسية أولاً. باقي الحقول منظّمة في قسم البيانات الفرعية بالأسفل.
              </p>
            </div>
            <label className="w-full sm:w-56 block">
              <span className="text-[11px] font-semibold text-slate-600 block mb-1">اسم مُدخِل البيانات (اختياري)</span>
              <input
                type="text"
                value={submittedBy}
                onChange={(e) => setSubmittedBy(e.target.value)}
                placeholder="مثال: أحمد — الاستقبال"
                className="w-full h-9 px-3 rounded-lg border border-slate-300 text-xs"
              />
            </label>
          </div>

          {formError && (
            <div role="alert" className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs font-semibold text-rose-800">
              {formError}
            </div>
          )}

          {/* PRIMARY DATA SECTION */}
          <div className="space-y-4">
            <h2 className="text-xs font-bold text-[#9a732f]">البيانات الرئيسية</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="block sm:col-span-2">
                  <span className="text-xs font-semibold text-slate-700 block mb-1">الاسم الكامل *</span>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder={`أدخل اسم ${preset.labels.mainEntity}`}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-[#0f1f3d]"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-slate-700 block mb-1">الصفة / الدور المختصر</span>
                  <input
                    type="text"
                    value={roleLabel}
                    onChange={(e) => setRoleLabel(e.target.value)}
                    placeholder={preset.labels.mainEntity}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-slate-700 block mb-1">نوع الكيان</span>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as EntityType)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    <option value="person">فرد / شخص</option>
                    <option value="company">شركة / مؤسسة</option>
                    <option value="location">موقع / عقار</option>
                    <option value="asset">أصل / ممتلكات</option>
                    <option value="vehicle">مركبة</option>
                    <option value="account">حساب مالي / رقمي</option>
                  </select>
                </label>

                {primaryIdKeys.map((k) => renderIdentifierInput(k))}
                {primaryCustomFields.map((field) => (
                  <label key={field.key} className="block">
                    <span className="text-xs font-semibold text-slate-700 block mb-1">{field.label}</span>
                    <input
                      type="text"
                      value={modeFields[field.key] || ''}
                      onChange={(e) =>
                        setModeFields((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                      placeholder={field.placeholder}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
                    />
                  </label>
                ))}
              </div>

              {/* Photo Upload */}
              <div className="flex flex-col items-center justify-center border border-dashed border-slate-300 rounded-xl p-4 bg-slate-50/70">
                {photo ? (
                  <div className="relative w-28 h-28 rounded-xl overflow-hidden border border-slate-200">
                    <img src={photo} alt="معاينة الصورة" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setPhoto('')}
                      aria-label="إزالة الصورة"
                      className="absolute top-1 left-1 p-1 bg-slate-900/75 text-white rounded-md hover:bg-rose-700"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ) : (
                  <div className="text-center">
                    <Upload size={22} className="mx-auto text-slate-400 mb-2" />
                    <p className="text-[11px] text-slate-500">صورة شخصية / شعار (اختياري)</p>
                  </div>
                )}
                <label className="mt-3 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-[#0f1f3d] cursor-pointer">
                  اختيار صورة
                  <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                </label>
              </div>
            </div>
          </div>

          {/* SECONDARY DATA COLLAPSIBLE SECTION */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowSecondary((prev) => !prev)}
              className="w-full px-4 py-3 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-xs font-bold text-[#0f1f3d] transition-colors"
            >
              <span>البيانات الفرعية والتفصيلية (اختياري)</span>
              {showSecondary ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>

            {showSecondary && (
              <div className="p-4 space-y-4 bg-white border-t border-slate-200">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  <label className="block">
                    <span className="text-xs font-semibold text-slate-700 block mb-1">الاسم بالإنجليزية</span>
                    <input
                      type="text"
                      dir="ltr"
                      value={nameEn}
                      onChange={(e) => setNameEn(e.target.value)}
                      placeholder="Full English Name"
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
                    />
                  </label>
                  {secondaryIdKeys.map((k) => renderIdentifierInput(k))}
                  {secondaryCustomFields.map((field) => (
                    <label key={field.key} className="block">
                      <span className="text-xs font-semibold text-slate-700 block mb-1">{field.label}</span>
                      <input
                        type="text"
                        value={modeFields[field.key] || ''}
                        onChange={(e) =>
                          setModeFields((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        placeholder={field.placeholder}
                        className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
                      />
                    </label>
                  ))}
                </div>

                {/* Extra Dynamic Key-Value Fields */}
                <div className="pt-3 border-t border-slate-100 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#0f1f3d]">حقول إضافية حرة</span>
                    <button
                      type="button"
                      onClick={() =>
                        setExtraFields((prev) => [
                          ...prev,
                          { id: generateId('xf'), key: '', value: '' },
                        ])
                      }
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-[#0f1f3d]"
                    >
                      <Plus size={13} />
                      إضافة حقل إضافي
                    </button>
                  </div>
                  {extraFields.map((xf) => (
                    <div key={xf.id} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={xf.key}
                        onChange={(e) =>
                          setExtraFields((prev) =>
                            prev.map((item) =>
                              item.id === xf.id ? { ...item, key: e.target.value } : item
                            )
                          )
                        }
                        placeholder="اسم الحقل"
                        className="w-2/5 h-9 px-3 rounded-lg border border-slate-300 text-xs"
                      />
                      <input
                        type="text"
                        value={xf.value}
                        onChange={(e) =>
                          setExtraFields((prev) =>
                            prev.map((item) =>
                              item.id === xf.id ? { ...item, value: e.target.value } : item
                            )
                          )
                        }
                        placeholder="القيمة"
                        className="flex-1 h-9 px-3 rounded-lg border border-slate-300 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setExtraFields((prev) => prev.filter((item) => item.id !== xf.id))
                        }
                        aria-label="حذف الحقل"
                        className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="block">
                    <span className="text-xs font-semibold text-slate-700 block mb-1">ملاحظات</span>
                    <textarea
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="أي ملاحظات أولية مرفقة بالسجل..."
                      className="w-full p-3 rounded-lg border border-slate-300 text-sm resize-none"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-semibold text-slate-700 block mb-1">
                      روابط / مسارات المرفقات (سطر لكل مرفق)
                    </span>
                    <textarea
                      rows={3}
                      dir="ltr"
                      value={attachmentsText}
                      onChange={(e) => setAttachmentsText(e.target.value)}
                      placeholder="C:\Intake\document_01.pdf"
                      className="w-full p-3 rounded-lg border border-slate-300 text-xs font-mono resize-none"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-end gap-3">
            <button
              type="button"
              onClick={resetForm}
              className="px-4 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              تفريغ النموذج
            </button>
            <button
              type="submit"
              disabled={busy}
              className="disabled:opacity-60 px-6 py-2.5 rounded-xl bg-[#0f1f3d] hover:bg-[#172d54] text-white text-sm font-bold transition-colors"
            >
              حفظ وإرسال للمراجعة
            </button>
          </div>
        </form>
      </main>

      {/* Modification Request Modal */}
      {modOpen && (
        <Dialog label="طلب تعديل سجل سابق" onClose={() => setModOpen(false)} size="max-w-lg">
          <form
            onSubmit={handleModSubmit}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-base font-bold text-[#0f1f3d]">طلب تعديل سجل سابق</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  لا يُعدَّل السجل الأصلي مباشرة — يُرسل الطلب إلى المدير للاعتماد أو الرفض.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700"
                aria-label="إغلاق"
              >
                <X size={18} />
              </button>
            </div>

            {modError && (
              <div role="alert" className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 font-semibold">
                {modError}
              </div>
            )}

            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">
                الرقم المرجعي للسجل (مثل #1040 أو REF-003 أو الرقم القومي) *
              </span>
              <input
                type="text"
                dir="ltr"
                value={modRefId}
                onChange={(e) => setModRefId(e.target.value)}
                placeholder="REF-003 / #1042"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
              />
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">الحقل المطلوب تعديله *</span>
              <select
                value={modFieldKey}
                onChange={(e) => setModFieldKey(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {MOD_FIELD_OPTIONS.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">القيمة الجديدة المطلوبة *</span>
              <input
                type="text"
                value={modNewValue}
                onChange={(e) => setModNewValue(e.target.value)}
                placeholder="اكتب القيمة الصحيحة المطلوبة"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">سبب التعديل *</span>
              <textarea
                rows={3}
                value={modReason}
                onChange={(e) => setModReason(e.target.value)}
                placeholder="وضح سبب طلب التعديل..."
                className="w-full p-3 rounded-lg border border-slate-300 text-sm resize-none"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={busy}
                className="disabled:opacity-60 px-5 py-2 rounded-lg bg-[#0f1f3d] hover:bg-[#172d54] text-white text-xs font-bold"
              >
                إرسال الطلب للمدير
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
