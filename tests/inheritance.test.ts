import { expect, test } from 'bun:test';
import { calculateInheritance, InheritanceInput } from '../src/utils/inheritance';

const shares = (input: Partial<InheritanceInput>) =>
  calculateInheritance({
    estate: 2400,
    deceasedGender: 'male',
    hasSpouse: false,
    hasFather: false,
    hasMother: false,
    sons: 0,
    daughters: 0,
    brothers: 0,
    ...input,
  }).rows.map((r) => Math.round(r.amount));

const wife = { hasSpouse: true };
const husband = { hasSpouse: true, deceasedGender: 'female' } as const;
const parents = { hasMother: true, hasFather: true };

test.each([
  ['wife, mother, father (Umariyya)', { ...wife, ...parents }, [600, 600, 1200]],
  ['husband, mother, father (Umariyya)', { ...husband, ...parents }, [1200, 400, 800]],
  ['wife, parents, two brothers', { ...wife, ...parents, brothers: 2 }, [600, 400, 1400]],
  ['wife, one daughter (radd)', { ...wife, daughters: 1 }, [300, 2100]],
  ['husband, mother (radd)', { ...husband, hasMother: true }, [1200, 1200]],
  ['mother, one daughter (radd)', { hasMother: true, daughters: 1 }, [600, 1800]],
  ['husband, parents, two daughters (awl)', { ...husband, ...parents, daughters: 2 }, [480, 320, 320, 1280]],
  ['wife, mother, two sons, one daughter', { ...wife, hasMother: true, sons: 2, daughters: 1 }, [300, 400, 1360, 340]],
  ['father, one daughter', { hasFather: true, daughters: 1 }, [1200, 1200]],
  ['mother, one brother', { hasMother: true, brothers: 1 }, [800, 1600]],
  ['wife only', wife, [2400]],
  ['nobody', {}, []],
])('%s', (_name, input, expected) => {
  expect(shares(input)).toEqual(expected);
});
