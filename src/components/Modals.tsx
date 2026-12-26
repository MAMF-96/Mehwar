import { useState, ChangeEvent } from 'react';
import { X, Upload, Link2, Plus, Trash2 } from 'lucide-react';
import {
  Entity,
  EntityStatus,
  EntityType,
  CaseFile,
  CasePriority,
  CaseStatus,
  RelationEdge,
  RelationStrength,
  WorkspacePreset,
} from '../types/schema';
import { STATUS_META } from '../data/presets';
import { generateId } from '../utils/text';
import { readPhoto } from '../utils/photo';
import { Dialog } from './Dialog';

/* ---------- Entity Form Modal ---------- */
interface EntityModalProps {
  entity?: Entity | null;
  preset: WorkspacePreset;
  onSave: (entity: Entity) => void;
  onClose: () => void;
}

export function EntityModal({ entity, preset, onSave, onClose }: EntityModalProps) {
  const [name, setName] = useState(entity?.core.name || '');
  const [nameEn, setNameEn] = useState(entity?.core.nameEn || '');
  const [type, setType] = useState<EntityType>(entity?.core.type || 'person');
  const [status, setStatus] = useState<EntityStatus>(entity?.core.status || 'active');
  const [roleLabel, setRoleLabel] = useState(entity?.core.roleLabel || '');
  const [preferredLang, setPreferredLang] = useState<'auto' | 'ar' | 'en'>(entity?.core.preferredLang || 'auto');
  const [photo, setPhoto] = useState(entity?.core.photo || '');
  const [nationalId, setNationalId] = useState(entity?.identifiers.nationalId || '');
  const [passport, setPassport] = useState(entity?.identifiers.passport || '');
  const [phonesText, setPhonesText] = useState((entity?.identifiers.phones || []).join(', '));
  const [email, setEmail] = useState(entity?.identifiers.email || '');
  const [address, setAddress] = useState(entity?.identifiers.address || '');
  const [birthDate, setBirthDate] = useState(entity?.identifiers.birthDate || '');
  const [motherName, setMotherName] = useState(entity?.identifiers.motherName || '');
  const [code, setCode] = useState(entity?.identifiers.code || '');
  const [notes, setNotes] = useState(entity?.notes || '');
  const [attachmentsText, setAttachmentsText] = useState((entity?.attachments || []).join('\n'));
  const [isKeySlide, setIsKeySlide] = useState(Boolean(entity?.isKeySlide));
  const [slideSummary, setSlideSummary] = useState(entity?.slideSummary || '');
  const [generation, setGeneration] = useState<number>(entity?.generation ?? 1);
  const [modeFields, setModeFields] = useState<Record<string, string>>(entity?.modeFields || {});

  const [photoError, setPhotoError] = useState(false);

  const handlePhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setPhoto(await readPhoto(file));
      setPhotoError(false);
    } catch {
      setPhotoError(true);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const phones = phonesText
      .split(/[,،\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const attachments = attachmentsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    const saved: Entity = {
      domain: entity?.domain || 'default',
      core: {
        id: entity?.core.id || generateId('ent'),
        name: name.trim(),
        nameEn: nameEn.trim() || undefined,
        type,
        status,
        roleLabel: roleLabel.trim() || preset.labels.mainEntity,
        preferredLang,
        photo: photo || undefined,
        createdAt: entity?.core.createdAt || new Date().toISOString(),
      },
      identifiers: {
        ...entity?.identifiers,
        nationalId: nationalId.trim() || undefined,
        passport: passport.trim() || undefined,
        phones,
        email: email.trim() || undefined,
        address: address.trim() || undefined,
        birthDate: birthDate.trim() || undefined,
        motherName: motherName.trim() || undefined,
        code: code.trim() || undefined,
      },
      modeFields,
      dynamicRecords: entity?.dynamicRecords || [],
      notes: notes.trim(),
      attachments,
      pinnedPos: entity?.pinnedPos,
      generation,
      managerId: entity?.managerId,
      isKeySlide,
      slideSummary: slideSummary.trim() || undefined,
    };
    onSave(saved);
  };

  return (
    <Dialog label={entity ? `تعديل بيانات: ${entity.core.name}` : `إضافة ${preset.labels.mainEntity} جديد`} onClose={onClose}>
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-h-[90vh] flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50/70">
          <h3 className="text-base font-bold text-[#0f1f3d]">
            {entity ? `تعديل بيانات: ${entity.core.name}` : `إضافة ${preset.labels.mainEntity} جديد`}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-200/70"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block sm:col-span-2">
              <span className="text-xs font-semibold text-slate-700 block mb-1">الاسم الكامل *</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثال: أحمد محمود عبدالحميد"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:border-[#b48a3e]"
              />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">الاسم بالإنجليزية (اختياري)</span>
              <input
                type="text"
                dir="ltr"
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
                placeholder="Full Name in English"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:border-[#b48a3e]"
              />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">الصفة / الدور</span>
              <input
                type="text"
                value={roleLabel}
                onChange={(e) => setRoleLabel(e.target.value)}
                placeholder="مثال: موكل رئيسي / شاهد / شريك"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:border-[#b48a3e]"
              />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">نوع الكيان</span>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as EntityType)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="person">شخص</option>
                <option value="company">شركة / منظمة</option>
                <option value="location">موقع / عقار</option>
                <option value="asset">أصل / ممتلكات</option>
                <option value="vehicle">مركبة</option>
                <option value="account">حساب مالي / رقمي</option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">الحالة</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as EntityStatus)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {(Object.keys(STATUS_META) as EntityStatus[]).map((k) => (
                  <option key={k} value={k}>
                    {STATUS_META[k].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">لغة العرض التفضيلية (وضع التركيز)</span>
              <select
                value={preferredLang}
                onChange={(e) => setPreferredLang(e.target.value as 'auto' | 'ar' | 'en')}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="auto">كشف تلقائي حسب النص</option>
                <option value="ar">عربي (RTL — الصورة يساراً)</option>
                <option value="en">English (LTR — الصورة يميناً)</option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">مستوى الجيل في الشجرة</span>
              <select
                value={generation}
                onChange={(e) => setGeneration(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value={0}>الجيل الأول (الأصول / الآباء)</option>
                <option value={1}>الجيل الثاني (الرئيسي / الإخوة)</option>
                <option value={2}>الجيل الثالث (الأبناء / الشهود)</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 p-3 bg-slate-50 rounded-lg border border-slate-200">
            <label className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-[#0f1f3d] bg-white border border-slate-300 rounded-lg cursor-pointer hover:bg-slate-50">
              <Upload size={14} />
              رفع صورة (Base64)
              <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
            </label>
            {photoError && (
              <span role="alert" className="text-xs text-rose-700">تعذّرت قراءة الصورة. استخدم ملف JPG أو PNG.</span>
            )}
            {photo && (
              <button
                type="button"
                onClick={() => setPhoto('')}
                className="text-xs text-rose-700 hover:underline flex items-center gap-1"
              >
                <Trash2 size={13} /> إزالة الصورة
              </button>
            )}
            <span className="text-xs text-slate-500">
              {photo ? 'تم إرفاق صورة شخصية' : 'سيتم استخدام رمز الأحرف تلقائياً'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">الرقم القومي / الكود</span>
              <input
                type="text"
                dir="ltr"
                value={nationalId}
                onChange={(e) => setNationalId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">رقم جواز السفر (اختياري)</span>
              <input
                type="text"
                dir="ltr"
                value={passport}
                onChange={(e) => setPassport(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">أرقام الهاتف (افصل بفاصلة)</span>
              <input
                type="text"
                dir="ltr"
                value={phonesText}
                onChange={(e) => setPhonesText(e.target.value)}
                placeholder="0100..., 0122..."
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">اسم الأم</span>
              <input
                type="text"
                value={motherName}
                onChange={(e) => setMotherName(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">تاريخ الميلاد</span>
              <input
                type="date"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">البريد الإلكتروني</span>
              <input
                type="email"
                dir="ltr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">رمز مرجعي داخلي</span>
              <input
                type="text"
                dir="ltr"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="MNS-009"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="text-xs font-semibold text-slate-700 block mb-1">العنوان</span>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </label>
          </div>

          {/* Mode-Specific Fields */}
          <div className="pt-2 border-t border-slate-100">
            <h4 className="text-xs font-bold text-[#0f1f3d] mb-3">حقول {preset.name}</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {preset.customFields.map((field) => (
                <label key={field.key} className="block">
                  <span className="text-xs text-slate-600 flex items-center justify-between mb-1">
                    <span>{field.label}</span>
                    <span className={`text-[10px] font-semibold ${field.isPrimary === false ? 'text-slate-400' : 'text-[#9a732f]'}`}>
                      {field.isPrimary === false ? 'فرعي' : 'رئيسي'}
                    </span>
                  </span>
                  {field.key === 'employmentStatus' ? (
                    <select
                      value={modeFields[field.key] || 'على رأس العمل'}
                      onChange={(e) =>
                        setModeFields((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                    >
                      <option value="على رأس العمل">على رأس العمل</option>
                      <option value="فترة اختبار">فترة اختبار</option>
                      <option value="إجازة طويلة">إجازة طويلة</option>
                      <option value="مرشح قيد المقابلة">مرشح قيد المقابلة</option>
                      <option value="مستقيل">مستقيل</option>
                      <option value="مرفوض">مرفوض</option>
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={modeFields[field.key] || ''}
                      onChange={(e) =>
                        setModeFields((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                      placeholder={field.placeholder}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
                    />
                  )}
                </label>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-3">
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">ملاحظات تفصيلية</span>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full p-3 rounded-lg border border-slate-300 text-sm"
              />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">
                مسارات الملفات والمرفقات المحلية (سطر لكل ملف)
              </span>
              <textarea
                rows={2}
                dir="ltr"
                value={attachmentsText}
                onChange={(e) => setAttachmentsText(e.target.value)}
                placeholder="C:\Cases\Document.pdf"
                className="w-full p-2.5 rounded-lg border border-slate-300 text-xs font-mono"
              />
            </label>
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 bg-slate-50 rounded-lg p-3 border border-slate-200">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 shrink-0 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isKeySlide}
                  onChange={(e) => setIsKeySlide(e.target.checked)}
                />
                تضمين في العرض التقديمي (Prezi)
              </label>
              {isKeySlide && (
                <input
                  type="text"
                  value={slideSummary}
                  onChange={(e) => setSlideSummary(e.target.value)}
                  placeholder="وصف مختصر يظهر أسفل الشريحة أثناء العرض"
                  className="flex-1 h-8 px-2.5 rounded-md border border-slate-300 text-xs bg-white"
                />
              )}
            </div>
          </div>
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50/70 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200/70 rounded-lg"
          >
            إلغاء
          </button>
          <button
            type="submit"
            className="px-5 py-2 text-sm font-semibold text-white bg-[#0f1f3d] rounded-lg hover:bg-[#172d54]"
          >
            {entity ? 'حفظ التعديلات' : 'إضافة الكيان'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/* ---------- Add Relation Edge Modal ---------- */
interface RelationModalProps {
  entities: Entity[];
  cases: CaseFile[];
  preset: WorkspacePreset;
  initialSourceId?: string;
  onSave: (edge: RelationEdge) => void;
  onClose: () => void;
}

export function RelationModal({
  entities,
  cases,
  preset,
  initialSourceId,
  onSave,
  onClose,
}: RelationModalProps) {
  const [sourceId, setSourceId] = useState(initialSourceId || entities[0]?.core.id || '');
  const [targetId, setTargetId] = useState(
    entities.find((e) => e.core.id !== (initialSourceId || entities[0]?.core.id))?.core.id || ''
  );
  const [label, setLabel] = useState(preset.relationSuggestions[0] || 'مرتبط بـ');
  const [strength, setStrength] = useState<RelationStrength>('confirmed');
  const [caseId, setCaseId] = useState<string>('');
  const [notes, setNotes] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceId || !targetId || sourceId === targetId || !label.trim()) return;
    onSave({
      domain: 'default',
      id: generateId('rel'),
      sourceId,
      targetId,
      label: label.trim(),
      strength,
      caseId: caseId || undefined,
      notes: notes.trim() || undefined,
    });
  };

  return (
    <Dialog label="إضافة صلة قرابة / رابط جديد" onClose={onClose} size="max-w-lg">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full overflow-hidden"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50/70">
          <div className="flex items-center gap-2">
            <Link2 size={17} className="text-[#9a732f]" />
            <h3 className="text-base font-bold text-[#0f1f3d]">إضافة صلة قرابة / رابط جديد</h3>
          </div>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70">
            <X size={18} />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <label className="block">
            <span className="text-xs font-semibold text-slate-700 block mb-1">من الكيان</span>
            <select
              value={sourceId}
              onChange={(e) => {
                const next = e.target.value;
                setSourceId(next);
                if (next === targetId) {
                  setTargetId(entities.find((ent) => ent.core.id !== next)?.core.id || '');
                }
              }}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
            >
              {entities.map((ent) => (
                <option key={ent.core.id} value={ent.core.id}>
                  {ent.core.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-semibold text-slate-700 block mb-1">إلى الكيان</span>
            <select
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
            >
              {entities
                .filter((ent) => ent.core.id !== sourceId)
                .map((ent) => (
                  <option key={ent.core.id} value={ent.core.id}>
                    {ent.core.name}
                  </option>
                ))}
            </select>
          </label>

          <div>
            <span className="text-xs font-semibold text-slate-700 block mb-1">نوع العلاقة</span>
            <input
              type="text"
              required
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm mb-2"
            />
            <div className="flex flex-wrap gap-1.5">
              {preset.relationSuggestions.slice(0, 8).map((sug) => (
                <button
                  key={sug}
                  type="button"
                  onClick={() => setLabel(sug)}
                  className={`px-2.5 py-1 text-xs rounded-md border transition-colors ${
                    label === sug
                      ? 'bg-[#0f1f3d] text-white border-[#0f1f3d]'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {sug}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">قوة الرابط</span>
              <select
                value={strength}
                onChange={(e) => setStrength(e.target.value as RelationStrength)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="confirmed">مؤكدة (خط متصل)</option>
                <option value="suspected">محتملة / مشبوهة (خط متقطع)</option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">ربط بملف (اختياري)</span>
              <select
                value={caseId}
                onChange={(e) => setCaseId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="">عام</option>
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.referenceNumber}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block">
            <span className="text-xs font-semibold text-slate-700 block mb-1">ملاحظة</span>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
            />
          </label>
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50/70 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200/70 rounded-lg"
          >
            إلغاء
          </button>
          <button
            type="submit"
            disabled={sourceId === targetId}
            className="px-5 py-2 text-sm font-semibold text-white bg-[#0f1f3d] rounded-lg hover:bg-[#172d54] disabled:opacity-40"
          >
            حفظ الرابط
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/* ---------- Case Form Modal ---------- */
interface CaseModalProps {
  caseFile?: CaseFile | null;
  entities: Entity[];
  preset: WorkspacePreset;
  onSave: (caseFile: CaseFile) => void;
  onClose: () => void;
}

export function CaseModal({ caseFile, entities, preset, onSave, onClose }: CaseModalProps) {
  const [referenceNumber, setReferenceNumber] = useState(caseFile?.referenceNumber || '');
  const [title, setTitle] = useState(caseFile?.title || '');
  const [category, setCategory] = useState(caseFile?.category || preset.defaultCategories[0]);
  const [status, setStatus] = useState<CaseStatus>(caseFile?.status || 'active');
  const [priority, setPriority] = useState<CasePriority>(caseFile?.priority || 'medium');
  const [courtOrAgency, setCourtOrAgency] = useState(caseFile?.courtOrAgency || '');
  const [nextDate, setNextDate] = useState(caseFile?.nextDate || '');
  const [nextDateLabel, setNextDateLabel] = useState(caseFile?.nextDateLabel || preset.labels.nextDate);
  const [summary, setSummary] = useState(caseFile?.summary || '');
  const [outcome, setOutcome] = useState(caseFile?.outcome || '');
  const [entityIds, setEntityIds] = useState<string[]>(caseFile?.entityIds || []);

  const toggleEntity = (id: string) => {
    setEntityIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !referenceNumber.trim()) return;
    onSave({
      domain: caseFile?.domain || 'default',
      id: caseFile?.id || generateId('case'),
      referenceNumber: referenceNumber.trim(),
      title: title.trim(),
      category: category.trim() || preset.defaultCategories[0],
      status,
      priority,
      createdAt: caseFile?.createdAt || new Date().toISOString(),
      courtOrAgency: courtOrAgency.trim() || undefined,
      nextDate: nextDate || undefined,
      nextDateLabel: nextDateLabel.trim() || undefined,
      summary: summary.trim(),
      outcome: outcome.trim() || undefined,
      entityIds,
      modeFields: caseFile?.modeFields || {},
      timeline: caseFile?.timeline || [
        {
          id: generateId('tl'),
          date: new Date().toISOString().slice(0, 10),
          title: `فتح ${preset.labels.caseSingular} جديد`,
          type: 'document',
          details: 'تم إنشاء السجل وإدراجه في لوحة المتابعة.',
        },
      ],
      attachments: caseFile?.attachments || [],
    });
  };

  return (
    <Dialog label={caseFile ? `تعديل ${preset.labels.caseSingular}` : `إضافة ${preset.labels.caseSingular} جديد`} onClose={onClose}>
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-h-[90vh] flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50/70">
          <div className="flex items-center gap-2">
            <Plus size={17} className="text-[#9a732f]" />
            <h3 className="text-base font-bold text-[#0f1f3d]">
              {caseFile ? `تعديل ${preset.labels.caseSingular}` : `إضافة ${preset.labels.caseSingular} جديد`}
            </h3>
          </div>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70">
            <X size={18} />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">الرقم المرجعي *</span>
              <input
                type="text"
                required
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
                placeholder="2026/1045 م.ك"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm tabular-nums"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="text-xs font-semibold text-slate-700 block mb-1">العنوان *</span>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">التصنيف</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {preset.defaultCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">الحالة</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as CaseStatus)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="active">جارية</option>
                <option value="pending">قيد المراجعة</option>
                <option value="closed">منتهية / مغلقة</option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">الأولوية</span>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as CasePriority)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="high">عاجل</option>
                <option value="medium">متوسط</option>
                <option value="low">اعتيادي</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">الجهة / المحكمة</span>
              <input
                type="text"
                value={courtOrAgency}
                onChange={(e) => setCourtOrAgency(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">{preset.labels.nextDate}</span>
              <input
                type="date"
                value={nextDate}
                onChange={(e) => setNextDate(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm tabular-nums"
              />
            </label>
          </div>

          <label className="block">
            <span className="text-xs font-semibold text-slate-700 block mb-1">وصف الموعد القادم</span>
            <input
              type="text"
              value={nextDateLabel}
              onChange={(e) => setNextDateLabel(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
            />
          </label>

          <label className="block">
            <span className="text-xs font-semibold text-slate-700 block mb-1">ملخص الملف</span>
            <textarea
              rows={3}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              className="w-full p-3 rounded-lg border border-slate-300 text-sm"
            />
          </label>

          {status === 'closed' && (
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1">النتيجة / القرار النهائي</span>
              <input
                type="text"
                value={outcome}
                onChange={(e) => setOutcome(e.target.value)}
                placeholder="مثال: صدر الحكم لصالح الموكل / تم التصالح"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </label>
          )}

          <div>
            <span className="text-xs font-semibold text-slate-700 block mb-2">
              الأطراف والكيانات المرتبطة ({entityIds.length})
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto p-2 border border-slate-200 rounded-lg bg-slate-50/50">
              {entities.map((ent) => (
                <label key={ent.core.id} className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer py-1">
                  <input
                    type="checkbox"
                    checked={entityIds.includes(ent.core.id)}
                    onChange={() => toggleEntity(ent.core.id)}
                  />
                  <span className="truncate">{ent.core.name}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50/70 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm text-slate-700 hover:bg-slate-200/70 rounded-lg">
            إلغاء
          </button>
          <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-[#0f1f3d] rounded-lg hover:bg-[#172d54]">
            حفظ {preset.labels.caseSingular}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
