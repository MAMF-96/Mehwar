import { PendingEntry, ModificationRequest, AuditLogEntry } from '../types/schema';

export const SEED_PENDING_ENTRIES: PendingEntry[] = [
  {
    id: 'pend-1',
    referenceId: '#1040',
    domain: 'default',
    workspaceMode: 'custom',
    submittedAt: '2026-12-26T04:15:00Z',
    submittedBy: 'موظف إدخال البيانات',
    status: 'pending',
    entity: {
      domain: 'default',
      core: {
        id: 'ent-pend-1',
        name: 'أ. محمود سلامة الجوهري',
        type: 'person',
        status: 'active',
        roleLabel: 'شاهد واقعة التوثيق',
        preferredLang: 'ar',
        createdAt: '2026-12-26T04:15:00Z',
      },
      identifiers: {
        nationalId: '28102050103348',
        phones: ['01064411223'],
        address: '12 شارع النزهة، مصر الجديدة، القاهرة',
        birthDate: '1981-02-05',
        motherName: 'سميرة عبدالعزيز حسن',
        code: '#1040',
      },
      modeFields: {
        legalRole: 'شاهد محتمل',
        courtCircle: 'محكمة شمال القاهرة — الدائرة 12',
      },
      dynamicRecords: [],
      notes: 'أُدخل عبر واجهة إدخال البيانات المعزولة — حضر واقعة تسليم صورة التوكيل في مكتب التوثيق.',
      attachments: ['C:\\Intake\\إفادة_أولية_1040.pdf'],
      generation: 2,
    },
  },
];

export const SEED_MOD_REQUESTS: ModificationRequest[] = [
  {
    id: 'mod-1',
    referenceId: 'MNS-003',
    targetEntityId: 'ent-tariq',
    targetEntityName: 'المستشار طارق عبدالرحمن المنصوري',
    domain: 'default',
    fieldKey: 'phone',
    fieldLabel: 'رقم الهاتف',
    originalValue: '01224568901',
    requestedValue: '01224568999',
    reason: 'قام الموكل بإبلاغ مكتب الاستقبال بتغيير الرقم الشخصي المعتمد للتواصل.',
    submittedAt: '2026-12-26T04:40:00Z',
    submittedBy: 'موظف إدخال البيانات',
    status: 'pending',
  },
];

export const SEED_AUDIT_LOG: AuditLogEntry[] = [
  {
    id: 'aud-1',
    timestamp: '2026-12-26T03:00:00Z',
    actor: 'المدير (Admin)',
    action: 'تفعيل نظام الصلاحيات',
    details: 'تم تأمين قاعدة البيانات وحصر صلاحيات التعديل والأرشفة في حساب المدير فقط.',
  },
];
