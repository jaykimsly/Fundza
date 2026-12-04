'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import AppLoader from '@/components/AppLoader';
import { FestivePlanView } from '@/components/FestivePlan';
import { EmptyState, PageHeader } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { loadFestivePlan, readFestivePrefs, writeFestivePrefs, type FestivePlan } from '@/lib/festive-plan';
import { SCHOOL_HOLIDAYS, schoolYear, yearEndExamsDone } from '@/lib/school-calendar';
import { festiveBreak, gradeInSchoolYear } from '@/lib/school-progress';
import { loadEnrolmentYears } from '@/lib/enrolment-history';

export default function GetReadyPage() {
  const router = useRouter();
  const [student, setStudent] = useState<{ id: string; grade: number | null } | null>(null);
  const [prefs, setPrefs] = useState({ repeating: false, includePublicHolidays: false });
  const [plan, setPlan] = useState<FestivePlan | null>(null);
  const [error, setError] = useState('');
  // The plan reads enrolments and report years from migration 20261203130000; off until it is applied.
  const [enabled, setEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    const load = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { router.push('/login'); return; }
      const { data } = await supabase.from('students').select('id, grade, grades(grade_number)').eq('auth_user_id', session.user.id).maybeSingle();
      if (!data) { router.push('/setup'); return; }
      const grades = data.grades as unknown as { grade_number: number } | null;
      const ready = await fetch('/api/report-prompt', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      setEnabled(ready?.enabled === true);
      setPrefs(readFestivePrefs(data.id));
      // The grade being finished this school year (none for a learner who signed up for next year's grade).
      const enrolments = await loadEnrolmentYears(supabase, data.id);
      setStudent({ id: data.id, grade: gradeInSchoolYear(enrolments, schoolYear()?.year, grades?.grade_number ?? data.grade ?? null) });
    };
    void load();
  }, [router]);

  const grade = student?.grade;
  const today = new Date();
  const holiday = festiveBreak({ grade, examsDone: yearEndExamsDone(grade, today), today, holidays: SCHOOL_HOLIDAYS });

  const eligible = !!student && enabled === true && !!holiday && (student.grade === 10 || student.grade === 11);
  const holidayId = holiday?.id;

  useEffect(() => {
    if (!student || !enabled || !holiday || (student.grade !== 10 && student.grade !== 11)) return;
    let alive = true;
    loadFestivePlan(supabase, { studentId: student.id, grade: student.grade, holiday, ...prefs })
      .then((p) => { if (alive) { setPlan(p); setError(''); } })
      .catch((e) => { console.error('Festive plan failed', e); if (alive) setError('We could not build your plan. Refresh to try again.'); });
    return () => { alive = false; };
    // The break is derived from the grade and today's date; its id stands in for the object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [student, enabled, prefs, holidayId]);

  const loading = !student || enabled === null || (eligible && !plan && !error);

  const update = (next: typeof prefs) => { setPrefs(next); if (student) writeFestivePrefs(student.id, next); };

  if (loading) return <AppLoader message="Building your holiday plan..." />;
  return (
    <div className="fd-shell-content">
      <PageHeader
        eyebrow="Holiday plan"
        title={grade === 10 || grade === 11 ? `Get ready for Grade ${prefs.repeating ? grade : grade + 1}` : 'Get ready for next year'}
        description="Short sessions over the school holidays, built from the curriculum and your own report and practice results."
      />
      {error && <p className="fd-year-banner-error" role="alert">{error}</p>}
      {plan
        ? <FestivePlanView plan={plan} onRepeating={(repeating) => update({ ...prefs, repeating })} onPublicHolidays={(includePublicHolidays) => update({ ...prefs, includePublicHolidays })} />
        : !error && <EmptyState title="Your holiday plan opens after year-end exams">Grades 10 and 11 get a plan for next year once their year-end exams are done.</EmptyState>}
    </div>
  );
}
