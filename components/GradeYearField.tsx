'use client';

import { SelectField } from '@/components/ui';
import { formatShortDay, type gradeYearChoice } from '@/lib/school-calendar';

export type GradeYear = '' | 'current' | 'next';

/**
 * From Term 4 until the next school year starts, "Grade N" can mean the grade being finished or the
 * one starting next year. Asked at setup and when the grade changes in the profile; no default.
 */
export default function GradeYearField({ id, choice, value, onChange }: {
  id: string;
  choice: NonNullable<ReturnType<typeof gradeYearChoice>>;
  value: GradeYear;
  onChange: (value: GradeYear) => void;
}) {
  return (
    <SelectField id={id} label="Which school year is this grade for?" required value={value} onChange={(e) => onChange(e.target.value as GradeYear)}>
      <option value="">Select a year</option>
      <option value="current">{choice.current.year}: the grade I&apos;m finishing now</option>
      <option value="next">{choice.next.year}: the grade I start on {formatShortDay(choice.next.learners_start)}</option>
    </SelectField>
  );
}
