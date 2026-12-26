import { EMPTY_STATE } from '../src/data/seed';
import { normalizeState } from '../src/utils/migrate';

const people = ['سعاد حسن', 'خالد إبراهيم', 'Nadine Farouk'].map((name, i) => ({
  domain: 'default',
  core: { id: `ent-${i}`, name, type: 'person', status: 'active', roleLabel: 'عضو', preferredLang: 'ar', createdAt: '2026-01-01T00:00:00Z' },
  identifiers: { phones: [`0100000000${i}`], nationalId: `2850101000000${i}` },
}));

/** A small filled workspace, only for tests. */
export const SAMPLE_STATE = normalizeState({
  ...EMPTY_STATE,
  entities: people,
  relations: [
    { domain: 'default', id: 'rel-1', sourceId: 'ent-0', targetId: 'ent-1', label: 'ابن', strength: 'confirmed' },
    { domain: 'default', id: 'rel-2', sourceId: 'ent-1', targetId: 'ent-2', label: 'زوج / زوجة', strength: 'suspected' },
  ],
  cases: [{ id: 'case-1', title: 'ملف أول', referenceNumber: '1', status: 'active', priority: 'low', entityIds: ['ent-0'] }],
});
