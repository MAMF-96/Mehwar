import { WorkspaceModeId, WorkspacePreset, EntityStatus } from '../types/schema';

export const CORE_IDENTIFIER_OPTIONS: Array<{
  key: string;
  label: string;
  labelEn: string;
}> = [
  { key: 'phones', label: 'أرقام الهاتف', labelEn: 'Phone Numbers' },
  { key: 'nationalId', label: 'الرقم القومي / الهوية', labelEn: 'National ID' },
  { key: 'passport', label: 'رقم جواز السفر', labelEn: 'Passport Number' },
  { key: 'email', label: 'البريد الإلكتروني', labelEn: 'Email' },
  { key: 'address', label: 'العنوان', labelEn: 'Address' },
  { key: 'motherName', label: 'اسم الأم', labelEn: 'Mother Name' },
  { key: 'birthDate', label: 'تاريخ الميلاد', labelEn: 'Date of Birth' },
  { key: 'code', label: 'الكود المرجعي', labelEn: 'Reference Code' },
];

export const DEFAULT_CUSTOM_PRESET: WorkspacePreset = {
  id: 'custom',
  name: 'مساحة العمل المخصصة',
  shortName: 'مخصص',
  description: 'تحديد البيانات الرئيسية والفرعية وتسمية الحقول والعلاقات بحرية تامة وفق طبيعة عملك.',
  primaryIdentifiers: ['phones', 'nationalId'],
  labels: {
    cases: 'الملفات والقضايا',
    caseSingular: 'ملف',
    mainEntity: 'الكيان الرئيسي',
    entities: 'قاعدة الكيانات',
    map: 'خريطة العلاقات',
    nextDate: 'الاستحقاق القادم',
    archiveAction: 'أرشفة الملف بالكامل',
    archiveVault: 'الأرشيف الكامل',
  },
  customFields: [
    { key: 'custom1', label: 'الصفة / الدور التفصيلي', placeholder: 'أدخل الصفة أو المسمى', isPrimary: true },
    { key: 'custom2', label: 'الجهة / القسم المرتبط', placeholder: 'أدخل الجهة أو القسم', isPrimary: true },
    { key: 'custom3', label: 'الرقم المرجعي / المستند', placeholder: 'مثال: رقم الملف أو التوكيل', isPrimary: false },
    { key: 'custom4', label: 'ملاحظة تصنيفية فرعية', placeholder: 'معلومة إضافية اختيارية', isPrimary: false },
  ],
  relationSuggestions: ['مرتبط بـ', 'تابع لـ', 'شريك', 'قريب', 'مسؤول', 'شاهد', 'مصدر', 'مرجع'],
  defaultCategories: ['رئيسي', 'متابعة', 'ميداني', 'إداري'],
};

export const WORKSPACE_PRESETS: Record<WorkspaceModeId, WorkspacePreset> = {
  custom: DEFAULT_CUSTOM_PRESET,
};

export const STATUS_META: Record<
  EntityStatus,
  { label: string; ringClass: string; textClass: string; dotColor: string }
> = {
  alive: {
    label: 'حي',
    ringClass: 'ring-emerald-700/70',
    textClass: 'text-emerald-800',
    dotColor: '#047857',
  },
  active: {
    label: 'نشط',
    ringClass: 'ring-[#0f1f3d]/75',
    textClass: 'text-[#0f1f3d]',
    dotColor: '#0f1f3d',
  },
  trusted: {
    label: 'موثوق',
    ringClass: 'ring-[#b48a3e]',
    textClass: 'text-[#8c6724]',
    dotColor: '#b48a3e',
  },
  suspect: {
    label: 'مشكوك فيه',
    ringClass: 'ring-amber-600',
    textClass: 'text-amber-800',
    dotColor: '#b45309',
  },
  deceased: {
    label: 'متوفى',
    ringClass: 'ring-slate-500',
    textClass: 'text-slate-600',
    dotColor: '#475569',
  },
  archived: {
    label: 'مؤرشف',
    ringClass: 'ring-slate-400',
    textClass: 'text-slate-500',
    dotColor: '#64748b',
  },
};

export const CASE_STATUS_LABELS: Record<string, { label: string; textClass: string }> = {
  active: { label: 'جارية', textClass: 'text-emerald-800' },
  pending: { label: 'قيد المراجعة', textClass: 'text-amber-800' },
  closed: { label: 'منتهية / مغلقة', textClass: 'text-slate-700' },
  archived: { label: 'مؤرشفة', textClass: 'text-slate-500' },
};

export const PRIORITY_LABELS: Record<string, { label: string; textClass: string }> = {
  high: { label: 'عاجل', textClass: 'text-rose-800' },
  medium: { label: 'متوسط', textClass: 'text-amber-800' },
  low: { label: 'اعتيادي', textClass: 'text-slate-600' },
};

export const EVENT_TYPE_LABELS: Record<string, string> = {
  session: 'جلسة',
  document: 'مستند',
  decision: 'قرار / حكم',
  meeting: 'اجتماع',
  evidence: 'دليل / تحريات',
};

export const ENTITY_TYPE_LABELS: Record<string, string> = {
  person: 'أشخاص',
  company: 'شركات وكيانات',
  location: 'مواقع',
  asset: 'أصول وممتلكات',
  vehicle: 'مركبات',
  account: 'حسابات مالية / رقمية',
};
