import { normalizeText } from './text';

export type FieldKind =
  | 'motherName'
  | 'nationalId'
  | 'passport'
  | 'phone'
  | 'email'
  | 'address'
  | 'birthDate'
  | 'code'
  | 'name';

// Order matters: "اسم الأم" must be read as the mother before "اسم" is read as the person.
const PATTERNS: Array<[FieldKind, RegExp]> = [
  ['motherName', /(^| )(اسم )?(الام|والدته|والدتها|الوالده)( |$)|mother/],
  ['nationalId', /قومي|هويه|national|^nid$|^ssn$|^id number$/],
  ['passport', /جواز|passport/],
  ['phone', /هاتف|موبايل|جوال|تليفون|محمول|phone|mobile|^tel$/],
  ['email', /بريد|ايميل|e ?mail/],
  ['birthDate', /ميلاد|birth|^dob$/],
  ['address', /عنوان|سكن|محافظه|مدينه|address|^city$/],
  ['code', /كود|مرجعي|^code$|^ref$/],
  ['name', /^(ال)?اسم( |$)|^(full |first |customer |client |person |owner |passenger |entity )?name$|^الشخص$|^الموكل$|^المالك$/],
];

const NOT_A_PERSON = /ملف|شركه|قسم|مستخدم|بنك|مدينه|شارع|الاب$|الزوج/;

const known = new Map<string, FieldKind | undefined>();

/** Remembered, because the same few headers come back in every row of a file. */
export function fieldKind(header: string): FieldKind | undefined {
  if (!known.has(header)) known.set(header, detectKind(header));
  return known.get(header);
}

function detectKind(header: string): FieldKind | undefined {
  const h = normalizeText(header).replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ');
  const kind = PATTERNS.find(([, re]) => re.test(h))?.[0];
  return kind === 'name' && NOT_A_PERSON.test(h) ? undefined : kind;
}

/** First non-empty value of each recognised column. */
export function pickFields(row: Record<string, string>): Partial<Record<FieldKind, string>> {
  const out: Partial<Record<FieldKind, string>> = {};
  for (const [header, value] of Object.entries(row)) {
    const kind = fieldKind(header);
    if (kind && !out[kind] && value.trim()) out[kind] = value.trim();
  }
  return out;
}
