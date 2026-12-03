'use client';

import { useState, useEffect } from 'react';
import DocumentUploader, { type AskedReport } from '@/components/DocumentUploader';
import AnalysisResults from '@/components/AnalysisResults';
import { PageHeader } from '@/components/ui';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { formatDay, matricStage, type MatricStage } from '@/lib/school-calendar';
import { loadEnrolmentYears } from '@/lib/enrolment-history';
import type { ReportPrompt } from '@/lib/school-progress';

export default function UploadPage() {
  const [studentId, setStudentId] = useState(() => typeof window === 'undefined' ? '' : localStorage.getItem('fundza_student_id') || '');
  const [analysis, setAnalysis] = useState(null);
  const [extractedSubjects, setExtractedSubjects] = useState<any[]>([]);
  const router = useRouter();

  const [matric, setMatric] = useState<MatricStage | null>(null);
  const [asked, setAsked] = useState<(AskedReport & { label: string }) | null>(null);

  // Grades 10-11: default to the report Fundza is asking for (Term 3 now, or last year's Term 4).
  useEffect(() => {
    void fetch('/api/report-prompt', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((d) => {
      const p = d?.prompt as ReportPrompt | null | undefined;
      if (p) setAsked({ term: `Term ${p.term}`, academicYear: p.academicYear, grade: p.grade, label: `Grade ${p.grade} Term ${p.term} report (${p.academicYear})` });
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!studentId) router.push('/setup');
  }, [router, studentId]);

  useEffect(() => {
    if (!studentId) return;
    void Promise.all([
      supabase.from('students').select('grade, created_at, grades(grade_number)').eq('id', studentId).maybeSingle(),
      loadEnrolmentYears(supabase, studentId),
    ]).then(([{ data }, enrolments]) => {
      if (!data) return;
      const grades = data.grades as { grade_number?: number } | { grade_number?: number }[] | null;
      const grade = (Array.isArray(grades) ? grades[0]?.grade_number : grades?.grade_number) ?? data.grade;
      setMatric(matricStage(grade, { joinedAt: data.created_at, enrolments }));
    });
  }, [studentId]);

  return (
    <main className="fd-shell-content">
      <PageHeader
        eyebrow="Review"
        title={matric ? 'Add your NSC results' : 'Add your latest marks'}
        description={matric?.stage === 'results_pending'
          ? `Your NSC results come out on ${formatDay(matric.released)}. Add them here once you have your statement of results. You can still add a trial or school report now.`
          : matric
            ? 'Upload or photograph your statement of results, or paste the marks. Fundza reads them, you confirm them, and your APS updates.'
            : asked
              ? `Fundza is asking for your ${asked.label}. Upload it, take a photo, or paste the results.`
              : 'Upload a report or marked test, take a photo, or paste the results. Fundza reads the marks, you confirm them, and your plan updates.'}
      />

      {studentId && (
        <DocumentUploader
          studentId={studentId}
          matric={matric}
          asked={asked}
          onAnalysisComplete={(analysisData, subjects) => {
            setAnalysis(analysisData);
            if (subjects) setExtractedSubjects(subjects);
          }}
        />
      )}

      <AnalysisResults analysis={analysis} studentId={studentId} />
    </main>
  );
}
