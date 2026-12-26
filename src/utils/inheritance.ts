/** Islamic shares as applied by Egyptian Law 77/1943, for the close heirs the form asks about. */

export interface InheritanceInput {
  estate: number;
  deceasedGender: 'male' | 'female';
  hasSpouse: boolean;
  hasFather: boolean;
  hasMother: boolean;
  sons: number;
  daughters: number;
  /** Full brothers */
  brothers: number;
}

export interface ShareRow {
  heir: string;
  count: number;
  basis: string;
  percent: number;
  amount: number;
}

interface Share {
  heir: string;
  count: number;
  basis: string;
  weight: number;
}

export function calculateInheritance(input: InheritanceInput): { rows: ShareRow[]; note: string } {
  const { deceasedGender, hasSpouse, hasFather, hasMother, sons, daughters, brothers } = input;
  const estate = Math.max(0, input.estate || 0);
  const hasChildren = sons > 0 || daughters > 0;
  let note = 'توزيع شرعي استرشادي وفق أحكام الفقه المعمول بها في القانون المصري.';

  let spouse: Share | null = null;
  if (hasSpouse) {
    spouse =
      deceasedGender === 'male'
        ? {
            heir: 'الزوجة',
            count: 1,
            basis: hasChildren ? 'الثُمن لوجود فرع وارث' : 'الرُبع لعدم وجود فرع وارث',
            weight: hasChildren ? 1 / 8 : 1 / 4,
          }
        : {
            heir: 'الزوج',
            count: 1,
            basis: hasChildren ? 'الرُبع لوجود فرع وارث' : 'النصف لعدم وجود فرع وارث',
            weight: hasChildren ? 1 / 4 : 1 / 2,
          };
  }
  const spouseWeight = spouse?.weight ?? 0;

  const blood: Share[] = [];
  if (hasMother) {
    if (hasChildren || brothers >= 2) {
      blood.push({ heir: 'الأم', count: 1, basis: 'السُدس لوجود فرع وارث أو تعدد إخوة', weight: 1 / 6 });
    } else if (hasFather && hasSpouse) {
      blood.push({
        heir: 'الأم',
        count: 1,
        basis: 'ثُلث الباقي بعد نصيب الزوجية (المسألة العُمرية)',
        weight: (1 - spouseWeight) / 3,
      });
    } else {
      blood.push({ heir: 'الأم', count: 1, basis: 'الثُلث', weight: 1 / 3 });
    }
  }
  if (hasFather && hasChildren) {
    blood.push({ heir: 'الأب', count: 1, basis: 'السُدس فرضاً لوجود فرع وارث', weight: 1 / 6 });
  }
  if (sons === 0 && daughters > 0) {
    blood.push({
      heir: daughters === 1 ? 'الابنة' : `البنات (${daughters})`,
      count: daughters,
      basis: daughters === 1 ? 'النصف فرضاً' : 'الثلثان فرضاً',
      weight: daughters === 1 ? 1 / 2 : 2 / 3,
    });
  }

  const fixed = spouseWeight + blood.reduce((sum, s) => sum + s.weight, 0);
  const rest = 1 - fixed;
  const epsilon = 1e-9;

  if (rest > epsilon) {
    if (sons > 0) {
      const units = sons * 2 + daughters;
      blood.push({
        heir: sons === 1 ? 'الابن' : `الأبناء (${sons})`,
        count: sons,
        basis: 'تعصيباً (للذكر مثل حظ الأنثيين)',
        weight: (rest * sons * 2) / units,
      });
      if (daughters > 0) {
        blood.push({
          heir: daughters === 1 ? 'الابنة' : `البنات (${daughters})`,
          count: daughters,
          basis: 'تعصيباً بالغير مع الأبناء',
          weight: (rest * daughters) / units,
        });
      }
    } else if (hasFather) {
      const father = blood.find((s) => s.heir === 'الأب');
      if (father) {
        father.weight += rest;
        father.basis = 'السُدس فرضاً والباقي تعصيباً';
      } else {
        blood.push({ heir: 'الأب', count: 1, basis: 'الباقي تعصيباً لعدم وجود فرع وارث', weight: rest });
      }
    } else if (brothers > 0) {
      blood.push({
        heir: brothers === 1 ? 'الأخ الشقيق' : `الإخوة الأشقاء (${brothers})`,
        count: brothers,
        basis: 'الباقي تعصيباً',
        weight: rest,
      });
    } else if (blood.length > 0) {
      // Radd (art. 30): the surplus returns to the blood heirs, never to a spouse beside them.
      const scale = (1 - spouseWeight) / (fixed - spouseWeight);
      blood.forEach((s) => (s.weight *= scale));
      note = 'حالة ردّ: رُدّ الفائض على أصحاب الفروض بنسبة فروضهم دون الزوج أو الزوجة (مادة 30 من القانون 77 لسنة 1943).';
    } else if (spouse) {
      spouse.weight = 1;
      note = 'يُردّ الباقي على الزوج أو الزوجة فقط إذا لم يوجد أي قريب وارث آخر، بمن فيهم ذوو الأرحام.';
    }
  } else if (rest < -epsilon) {
    if (spouse) spouse.weight /= fixed;
    blood.forEach((s) => (s.weight /= fixed));
    note = 'حالة عَول: تم تخفيض الأنصبة نسبياً لتجاوز مجموع الفروض الواحد الصحيح.';
  }

  const rows = [...(spouse ? [spouse] : []), ...blood].map((s) => ({
    heir: s.heir,
    count: s.count,
    basis: s.basis,
    percent: s.weight * 100,
    amount: s.weight * estate,
  }));
  return { rows, note };
}
