'use client';

import { useEffect, useMemo, useState, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import Quiz from '@/components/Quiz';
import AppLoader from '@/components/AppLoader';
import { getCurrentStudent, StudentSubjectWithCatalog } from '@/lib/student-data';

type PracticeMode = 'subject' | 'mixed' | 'quick';

const modeCards: Array<{ id: PracticeMode; eyebrow: string; title: string; description: string; action: string }> = [
  { id: 'subject', eyebrow: 'FOCUSED', title: 'Subject Practice', description: 'Work on one subject and target the topics that need the most attention.', action: 'Choose a subject' },
  { id: 'mixed', eyebrow: 'ADAPTIVE', title: 'Mixed Practice', description: 'Practise across your enrolled subjects without being locked to one subject.', action: 'Start mixed practice' },
  { id: 'quick', eyebrow: '5 QUESTIONS', title: 'Quick Practice', description: 'A short revision session for when you have a few minutes to spare.', action: 'Choose a subject' },
];

function PracticeHub({ subjects }: { subjects: StudentSubjectWithCatalog[] }) {
  const [selectedMode, setSelectedMode] = useState<PracticeMode>('subject');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(null);
  const effectiveSubject = selectedSubjectId ? subjects.find((subject) => subject.id === selectedSubjectId) ?? null : null;
  const startPractice = () => {
    if (selectedMode === 'mixed') { window.location.assign('/quiz?mode=mixed'); return; }
    if (!effectiveSubject?.subject_id) return;
    const mode = selectedMode === 'quick' ? '&mode=quick' : '';
    window.location.assign(`/quiz?subjectId=${encodeURIComponent(effectiveSubject.subject_id)}${mode}`);
  };
  return (
    <section aria-labelledby="practice-heading">
      <header className="practice-hero">
        <span className="practice-kicker">FUNDZA V2 · PRACTICE</span>
        <h1 id="practice-heading">Practise with purpose.</h1>
        <p>Choose how you want to practise. Your subjects come directly from your learner profile, so Practice no longer inherits a random subject from Study.</p>
        <div className="practice-stat-row" aria-label="Practice summary">
          <div className="practice-stat"><strong>{subjects.length}</strong> subjects</div>
          <div className="practice-stat"><strong>3</strong> practice modes</div>
          <div className="practice-stat"><strong>5</strong> quick questions</div>
        </div>
      </header>
      <div className="practice-section">
        <div className="practice-section-heading"><div><h2>Choose a practice mode</h2><p>Start broad, focus on one subject, or fit in a quick revision session.</p></div></div>
        <div className="practice-mode-grid" role="group" aria-label="Practice mode">
          {modeCards.map((mode) => { const active = selectedMode === mode.id; return <button key={mode.id} type="button" onClick={() => setSelectedMode(mode.id)} className={`practice-mode${active ? ' active' : ''}`} aria-pressed={active}><span className="practice-mode-badge">{mode.eyebrow}</span><h3>{mode.title}</h3><p>{mode.description}</p><span className="practice-mode-action">{mode.action} →</span></button>; })}
        </div>
      </div>
      {selectedMode !== 'mixed' ? (
        <div className="practice-section" id="subjects">
          <div className="practice-context" role="status"><strong>{selectedMode === 'quick' ? 'Quick Practice' : 'Subject Practice'}</strong><span>{subjects.length} enrolled subjects available</span></div>
          <div className="practice-section-heading"><div><h2>Choose a subject</h2><p>Select exactly where you want your practice session to focus.</p></div></div>
          <div className="practice-subject-grid" role="list" aria-label="Your practice subjects">
            {subjects.map((subject) => { const name = subject.subjects_catalog?.name || 'Subject'; const current = Number(subject.current_percentage || 0); const target = Number(subject.target_percentage || 0); const gap = Math.max(0, target - current); const active = selectedSubjectId === subject.id; return <button key={subject.id} type="button" onClick={() => setSelectedSubjectId(subject.id)} className={`practice-subject-card${active ? ' active' : ''}`} aria-pressed={active}><span className="practice-subject-name">{name}</span><span><span className="practice-subject-meta"><span>{current}% current</span><span>{target}% target</span></span><span className="practice-progress" aria-hidden="true"><span style={{ width: `${Math.min(100, current)}%` }} /></span><span className="practice-subject-meta"><span>{gap ? `${gap} point gap` : 'Target met'}</span><span style={{ textTransform:'capitalize' }}>{subject.priority || 'normal'}</span></span></span></button>; })}
          </div>
          <div className="practice-footer"><p>{effectiveSubject ? `Ready to practise ${effectiveSubject.subjects_catalog?.name || 'this subject'}.` : 'Select a subject to continue.'}</p><button type="button" className="practice-primary" onClick={startPractice} disabled={!effectiveSubject}>{selectedMode === 'quick' ? 'Start Quick Practice' : 'Start Subject Practice'}</button></div>
        </div>
      ) : (
        <div className="practice-section practice-mixed"><div className="practice-context"><strong>Mixed Practice</strong><span>Across all {subjects.length} enrolled subjects</span></div><h2 style={{ marginBottom:'.35rem' }}>Keep your recall flexible.</h2><p style={{ color:'var(--fd-text-muted)', fontSize:'.86rem', marginBottom:'1rem' }}>Mixed Practice deliberately removes the single-subject constraint. Use it for revision across the subjects in your learner profile.</p><button type="button" className="practice-primary" onClick={startPractice}>Start Mixed Practice</button></div>
      )}
    </section>
  );
}

function QuizWrapper() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedSubjectId = searchParams.get('subjectId');
  const requestedSubjectCode = searchParams.get('subject');
  const requestedTopic = searchParams.get('topic');
  const mode = searchParams.get('mode');
  const [subjects, setSubjects] = useState<StudentSubjectWithCatalog[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => { getCurrentStudent().then(({ session, student, subjects: savedSubjects }) => { if (!session) { router.push('/login'); return; } if (!student) { router.push('/setup'); return; } setSubjects(savedSubjects); setLoading(false); }).catch(error => { console.error(error); setLoading(false); }); }, [router]);
  const selected = useMemo(() => {
    if (requestedSubjectId) return subjects.find((subject) => subject.subject_id === requestedSubjectId) ?? null;
    if (requestedSubjectCode) return subjects.find((subject) => subject.subjects_catalog?.code === requestedSubjectCode) ?? null;
    return null;
  }, [requestedSubjectId, requestedSubjectCode, subjects]);
  if (loading) return <AppLoader message="Loading your practice subjects..." />;
  if (!subjects.length) return <div className="card"><h2>No subjects saved</h2><p>Add your school subjects before starting practice.</p><Link href="/profile/edit" className="btn">Set Up Profile</Link></div>;
  const showHub = !requestedSubjectId && !requestedSubjectCode && !requestedTopic && mode !== 'mixed';
  if (showHub) return <PracticeHub subjects={subjects} />;
  const mixed = mode === 'mixed' && !requestedSubjectId && !requestedSubjectCode && !requestedTopic;
  const subjectName = selected?.subjects_catalog?.name || (mixed ? 'Mixed Practice' : 'Practice');
  const selectedId = selected?.subject_id;
  if ((requestedSubjectId || requestedSubjectCode) && !selected) return <div className="card" role="alert"><h2>Subject not found</h2><p>That subject is not currently saved in your learner profile.</p><Link href="/quiz" className="btn">Back to Practice</Link></div>;
  return <><div className="card" style={{ marginBottom: '1rem' }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}><div><p style={{ color: 'var(--fd-text-muted)', fontSize: '.75rem', textTransform: 'uppercase', marginBottom: '.25rem' }}>Practice session</p><h1 style={{ margin: 0 }}>{subjectName}</h1></div><Link href="/quiz" className="btn btn-secondary">Change practice</Link></div>{!mixed && selected && <div style={{ display: 'flex', gap: '.5rem', overflowX: 'auto', marginTop: '1rem', paddingBottom: '.25rem' }} aria-label="Switch practice subject">{subjects.map((subject) => { const active = subject.id === selected.id; return <Link key={subject.id} href={`/quiz?subjectId=${encodeURIComponent(subject.subject_id)}`} className={active ? 'btn' : 'btn btn-secondary'} aria-current={active ? 'page' : undefined} style={{ flex: '0 0 auto' }}>{subject.subjects_catalog?.name}</Link>; })}</div>}</div><Quiz topicId={requestedTopic} subjectId={selectedId} subjectName={subjectName} mode={mode === 'quick' ? 'quick' : mixed ? 'mixed' : 'subject'} /></>;
}

export default function QuizPage() {
  return <main className="container"><Suspense fallback={<div className="card">Loading practice...</div>}><QuizWrapper /></Suspense></main>;
}
