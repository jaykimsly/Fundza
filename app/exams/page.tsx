import { FundzaBadge, FundzaCard } from '@/components/Phase14Primitives';
import ExamSchedule from '@/components/ExamSchedule';
import ExamsBrowser from '@/components/ExamsBrowser';

const DBE_SOURCES = [
  { title: '2025 November NSC papers', detail: 'Official Grade 12 question papers and memoranda for the November NSC sitting.', href: 'https://www.education.gov.za/Curriculum/NationalSeniorCertificate%28NSC%29Examinations/2025NovemberExamPapers.aspx' },
  { title: '2025 May/June NSC & SC papers', detail: 'Official May/June papers and memoranda.', href: 'https://www.education.gov.za/Curriculum/NationalSeniorCertificate%28NSC%29Examinations/2025MayJuneExamPapers.aspx' },
  { title: 'DBE past-paper archive', detail: 'Older Grade 12 NSC papers for timed practice.', href: 'https://www.education.gov.za/Curriculum/NationalSeniorCertificate%28NSC%29Examinations/NSCPastExaminationpapers.aspx' },
];

/** Exams tab: assessment dates, the learner's papers, and past papers. Nothing here repeats marks (Progress) or practice (Practice). */
export default function ExamsPage() {
  return (
    <main className="fd-learning-page">
      <header className="fd-page-hero">
        <div className="fd-page-hero-copy">
          <p className="fd-kicker">EXAMS</p>
          <h1 className="fd-page-title">Know what&apos;s coming. Prepare with real papers.</h1>
          <p className="fd-page-subtitle">Your upcoming tests and exams, your exam timetable, and official past papers for your subjects.</p>
        </div>
        <FundzaBadge tone="brand">NSC · Past papers</FundzaBadge>
      </header>

      <div className="fd-learning-stack">
        <ExamSchedule />
        <ExamsBrowser />
        <FundzaCard className="fd-panel">
          <p className="fd-kicker">OFFICIAL SOURCES</p>
          <h2>Department of Basic Education papers</h2>
          <p>Fundza keeps the source with every paper. For the full archive, go straight to the DBE.</p>
          <div className="fd-source-list">
            {DBE_SOURCES.map((source) => (
              <a key={source.title} className="fd-source" href={source.href} target="_blank" rel="noreferrer">
                <strong>{source.title} ↗</strong>
                <span>{source.detail}</span>
              </a>
            ))}
          </div>
        </FundzaCard>
      </div>
    </main>
  );
}
