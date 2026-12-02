'use client';

import { useState, useEffect } from 'react';
import DocumentUploader from '@/components/DocumentUploader';
import AnalysisResults from '@/components/AnalysisResults';
import { PageHeader } from '@/components/ui';
import { useRouter } from 'next/navigation';

export default function UploadPage() {
  const [studentId, setStudentId] = useState(() => typeof window === 'undefined' ? '' : localStorage.getItem('fundza_student_id') || '');
  const [analysis, setAnalysis] = useState(null);
  const [extractedSubjects, setExtractedSubjects] = useState<any[]>([]);
  const router = useRouter();

  useEffect(() => {
    if (!studentId) router.push('/setup');
  }, [router, studentId]);

  return (
    <main className="fd-shell-content">
      <PageHeader
        eyebrow="Review"
        title="Add your latest marks"
        description="Upload a report or marked test, take a photo, or paste the results. Fundza reads the marks, you confirm them, and your plan updates."
      />

      {studentId && (
        <DocumentUploader
          studentId={studentId}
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
