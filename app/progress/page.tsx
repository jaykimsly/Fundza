'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import AppLoader from '@/components/AppLoader';
import { FundzaBadge, FundzaButton, FundzaCard, Metric, ProgressRing } from '@/components/Phase14Primitives';
import { calculateAps, getCurrentStudent, getLevel, StudentSubjectWithCatalog } from '@/lib/student-data';
import { dayKey, monthGrid, monthPractice, practiceDays, practiceDaysLastWeek, weekPractice, type QuizAttempt } from '@/lib/quest';
import { supabase } from '@/lib/supabase';
import { loadAllAttempts } from '@/lib/quest-data';
import { saDay, saMidnight } from '@/lib/sa-date';
import { useToday } from '@/lib/use-today';

interface ProgressRow { topic_id: string | null; attempts: number | null; correct_answers: number | null; percentage: number | null; mastery_level: string | null; last_attempted: string | null; best_percentage: number | null; average_percentage: number | null; }

function gapLabel(current: number, target: number) {
  if (!current) return { text: 'No mark yet', tone: 'warning' as const };
  const gap = target - current;
  if (gap <= 0) return { text: 'On target', tone: 'success' as const };
  return { text: `${gap} pts to target`, tone: gap >= 15 ? 'danger' as const : 'warning' as const };
}

/** Progress tab: the only place that shows marks against targets, APS and practice history. */
export default function ProgressPage() {
  const router = useRouter();
  const [subjects, setSubjects] = useState<StudentSubjectWithCatalog[]>([]);
  const [progress, setProgress] = useState<ProgressRow[]>([]);
  const [topicNames, setTopicNames] = useState<Record<string, string>>({});
  const [attempts, setAttempts] = useState<QuizAttempt[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function loadProgress() {
      try {
        const { session, student, subjects: savedSubjects } = await getCurrentStudent();
        if (!session) { router.push('/login'); return; }
        if (!student) { router.push('/setup'); return; }
        setSubjects(savedSubjects);
        const [{ data: progressRows }, attemptRows] = await Promise.all([
          supabase.from('student_progress').select('topic_id, attempts, correct_answers, percentage, mastery_level, last_attempted, best_percentage, average_percentage').eq('student_id', student.id).order('last_attempted', { ascending: false }),
          loadAllAttempts(student.id),
        ]);
        if (!active) return;
        const rows = (progressRows ?? []) as ProgressRow[];
        setProgress(rows);
        setAttempts(attemptRows);
        const topicIds = rows.map(row => row.topic_id).filter((id): id is string => Boolean(id));
        if (topicIds.length) {
          const { data: topicRows } = await supabase.from('topics').select('id, name').in('id', topicIds);
          if (active) setTopicNames(Object.fromEntries(((topicRows ?? []) as { id: string; name: string }[]).map(topic => [topic.id, topic.name])));
        }
      } catch (error) {
        console.error('Progress load error:', error);
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadProgress();
    return () => { active = false; };
  }, [router]);

  const today = useToday();
  const marked = subjects.filter(s => Number(s.current_percentage || 0) > 0);
  const apsSubjects = subjects.filter(s => s.subjects_catalog?.code !== 'LIFE_ORI');
  const apsReady = apsSubjects.length > 0 && apsSubjects.every(s => Number(s.current_percentage || 0) > 0);
  const currentAps = calculateAps(subjects);
  const average = marked.length ? Math.round(marked.reduce((sum, s) => sum + Number(s.current_percentage || 0), 0) / marked.length) : 0;
  const targetAverage = marked.length ? Math.round(marked.reduce((sum, s) => sum + Number(s.target_percentage || 0), 0) / marked.length) : 0;
  const onTarget = marked.filter(s => Number(s.current_percentage || 0) >= Number(s.target_percentage || 0)).length;
  const needsWork = progress.filter(row => Number(row.percentage || 0) < 60).slice(0, 5);
  const days = useMemo(() => practiceDays(attempts), [attempts]);
  // The calendar shows this month, so its counts are this month's; the week is Monday to Sunday (0050).
  const month = monthPractice(attempts, days, today);
  const week = weekPractice(attempts, today);
  const lastWeek = practiceDaysLastWeek(days, today);
  const questionsAnswered = attempts.reduce((sum, a) => sum + Number(a.total_questions || 0), 0);
  const accuracy = questionsAnswered ? Math.round((attempts.reduce((sum, a) => sum + Number(a.score || 0), 0) / questionsAnswered) * 100) : 0;

  if (loading) return <AppLoader message="Loading your progress..." />;

  return (
    <main className="fd-learning-page">
      <header className="fd-page-hero"><div className="fd-page-hero-copy"><p className="fd-kicker">PROGRESS</p><h1 className="fd-page-title">How you&apos;re doing.</h1><p className="fd-page-subtitle">Your marks against your targets, your admission points, and the practice you&apos;ve put in.</p></div><FundzaButton href="/upload" variant="secondary">Add a new mark</FundzaButton></header>

      <section className="fd-dark-hero"><p className="fd-kicker">SNAPSHOT</p><h2>{!marked.length ? 'Add your marks to see your progress.' : onTarget === marked.length ? 'Every marked subject is on target.' : `${onTarget} of ${marked.length} subjects on target.`}</h2><p>APS uses your best six subjects (Life Orientation excluded). Each university programme sets its own minimum.</p><div className="fd-metric-grid" style={{ marginTop: '1rem' }}><div className="fd-metric-tile"><Metric label="APS" value={apsReady ? currentAps : '–'} detail={apsReady ? 'of 42' : 'Needs a mark in every subject'} /></div><div className="fd-metric-tile"><Metric label="Average" value={marked.length ? `${average}%` : '–'} detail={marked.length ? `Target average ${targetAverage}%` : 'No marks yet'} /></div><div className="fd-metric-tile"><Metric label="On target" value={`${onTarget}/${marked.length || subjects.length}`} detail="subjects" /></div><div className="fd-metric-tile"><Metric label="Practice accuracy" value={questionsAnswered ? `${accuracy}%` : '–'} detail={`${questionsAnswered} questions answered`} /></div></div></section>

      <FundzaCard className="fd-panel"><div className="fd-panel-heading"><div><p className="fd-kicker">SUBJECTS</p><h2>Marks against targets</h2><p>Your latest mark compared with the target in your profile.</p></div>{marked.length ? <ProgressRing value={Math.round((onTarget / marked.length) * 100)} size={82} stroke={8} label={`${onTarget} of ${marked.length} subjects on target`} /> : null}</div><div className="fd-subject-progress-grid">{subjects.map(subject => { const current = Number(subject.current_percentage || 0); const target = Number(subject.target_percentage || 0); const status = gapLabel(current, target); const width = target ? Math.min(100, Math.round((current / target) * 100)) : current; return <article className="fd-subject-progress" key={subject.id}><div className="fd-subject-progress-top"><span className="fd-subject-progress-name">{subject.subjects_catalog?.name || 'Subject'}</span><span className="fd-subject-progress-value">{current ? `${current}%` : '–'} / {target}%</span></div><div className="fd-progress-track"><span style={{ width: `${width}%` }} /></div><div className="fd-status-row"><span>{current ? `Level ${getLevel(current)}` : 'Add a mark'}</span><FundzaBadge tone={status.tone}>{status.text}</FundzaBadge></div></article>; })}</div>{!subjects.length ? <div className="fd-empty-card" style={{ marginTop: '.8rem' }}><h3>No subjects saved yet</h3><p>Complete your profile so Fundza can track your progress.</p></div> : null}</FundzaCard>

      <section className="fd-topic-layout">
        <FundzaCard className="fd-panel fd-progress-weak-card"><div className="fd-panel-heading"><div><p className="fd-kicker">NEEDS WORK</p><h2>Topics to revisit</h2></div><FundzaBadge tone={needsWork.length ? 'danger' : 'success'}>{needsWork.length ? `${needsWork.length} to review` : 'None yet'}</FundzaBadge></div>{needsWork.length ? needsWork.map(row => <Link className="fd-weak-row" key={row.topic_id || `${row.last_attempted}-${row.percentage}`} href={row.topic_id ? `/quiz?topic=${encodeURIComponent(row.topic_id)}` : '/quiz'}><strong>{row.topic_id ? topicNames[row.topic_id] || 'Curriculum topic' : 'General practice'}</strong><span>{Number(row.percentage || 0)}%</span></Link>) : <div className="fd-empty-card"><h3>Nothing to flag yet</h3><p>As you practise, topics you score under 60% on will show here.</p></div>}</FundzaCard>

        <FundzaCard className="fd-panel"><div className="fd-panel-heading"><div><p className="fd-kicker">PRACTICE HISTORY</p><h2>{saMidnight(today).toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' })}</h2><p>This week: {week.days} of 7 days practised (last week {lastWeek}), {week.questions} question{week.questions === 1 ? '' : 's'}{week.accuracy === null ? '' : `, ${week.accuracy}% correct`} · This month: {month.days} day{month.days === 1 ? '' : 's'}, {month.quizzes} quiz{month.quizzes === 1 ? '' : 'zes'}</p></div></div>
          <div className="fd-cal" role="grid" aria-label="Days you practised this month">
            {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={`${d}${i}`} className="fd-cal-head">{d}</span>)}
            {monthGrid(today).map((d) => { const key = dayKey(d); const classes = ['fd-cal-day', !key.startsWith(saDay(today).slice(0, 8)) ? 'is-muted' : '', days.has(key) ? 'is-practised' : '', key === saDay(today) ? 'is-today' : ''].filter(Boolean).join(' '); return <span key={key} className={classes}>{d.getDate()}</span>; })}
          </div>
          <div className="fd-cal-legend"><span><i /> Practised</span></div>
        </FundzaCard>
      </section>
    </main>
  );
}
