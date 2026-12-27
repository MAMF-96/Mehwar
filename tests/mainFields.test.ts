import { expect, test } from 'bun:test';
import { DEFAULT_CUSTOM_PRESET } from '../src/data/presets';
import { Entity } from '../src/types/schema';
import { mainFields } from '../src/utils/mainFields';

const people = Array.from({ length: 5_000 }, (_, i) => ({
  core: { id: `p${i}`, name: `شخص ${i}`, type: 'person', status: 'active', roleLabel: '', createdAt: '' },
  identifiers: { phones: [`0100${1_000_000 + i}`], address: ['أسوان', 'طنطا'][i % 2], email: i % 50 === 0 ? `a${i}@b.c` : '' },
  modeFields: { custom3: `م-${i}` },
  dynamicRecords: [
    { id: 'd', sourceName: 's', importedAt: '', fields: { الاسم: `شخص ${i}`, 'اسم الأب': `أب ${i}`, 'رقم العضوية': `ع${i}`, النوع: i % 2 ? 'ذكر' : 'أنثى', ملاحظات: `${i} `.repeat(40) } },
  ],
  notes: '',
  attachments: [],
})) as unknown as Entity[];

test('finds the main fields in the data', () => {
  const { preset, columns } = mainFields(people, DEFAULT_CUSTOM_PRESET);
  // Not the address, shared by half of the people, nor the email, which few have.
  expect(preset.primaryIdentifiers).toEqual(['phones']);
  expect(preset.customFields.filter((f) => f.isPrimary).map((f) => f.key)).toEqual(['custom3']);
  // Not the name, which is on top, nor long notes, nor the gender.
  expect(columns.sort()).toEqual(['اسم الأب', 'رقم العضوية']);
});

test('keeps the usual fields while there is no data', () => {
  expect(mainFields([], DEFAULT_CUSTOM_PRESET)).toEqual({ preset: DEFAULT_CUSTOM_PRESET, columns: [] });
});
