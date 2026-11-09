'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import AppIcon from '@/components/AppIcon';
import AppLoader from '@/components/AppLoader';
import { Avatar, Badge, Button, EmptyState, Panel, ProgressBar, ProgressRing, StatTile } from '@/components/ui';
import { formatRange } from '@/lib/school-calendar';
import type { ExamDates } from '@/lib/exam-dates';
import { dayKey, practisedToday, type QuizAttempt } from '@/lib/quest';
import { questStatsFrom } from '@/lib/quest-data';

type StudentProfile = {
  id: string;
  full_name: string | null;
  grade: number | null;
  unlisted_school_name: string | null;
  schools: { name: string } | null;
  grades: { grade_number: number } | null;
};

type StudentSubject = {
  id: string;
  current_percentage: number | null;
  target_percentage: number | null;
  priority: string | null;
  subjects_catalog: { name: string; code: string; category: string | null; is_compulsory: boolean | null } | null;
};

const DAILY_QUESTION_GOAL = 20;
const SUBJECT_COLOURS = ['#6c4ef2', '#ff8a3d', '#16a37a', '#3b82f6', '#e5486b', '#c9a227', '#0ea5a4', '#a855f7'];

function nscLevel(percentage: number) {
  if (percentage >= 80) return 7;
  if (percentage >= 70) return 6;
  if (percentage >= 60) return 5;
  if (percentage >= 50) return 4;
  if (percentage >= 40) return 3;
  if (percentage >= 30) return 2;
  return 1;
}

function subjectColour(code: string) {
  let hash = 0;
  for (const ch of code) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return SUBJECT_COLOURS[hash % SUBJECT_COLOURS.length];
}

function initials(name: string) {
  return name.split(/\s+/).filter((w) => /^[A-Z]/.test(w)).slice(0, 2).map((w) => w[0]).join('') || name.slice(0, 2).toUpperCase();
}

function monthGrid(today: Date) {
  const first = new Date(today.getFullYear(), today.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7; // Monday first
  const start = new Date(first);
  start.setDate(first.getDate() - offset);
  return Array.from({ length: 35 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
}

export default function Dashboard() {
  const router = useRouter();
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [subjects, setSubjects] = useState<StudentSubject[]>([]);
  const [attempts, setAttempts] = useState<QuizAttempt[]>([]);
  const [avatarUrl, setAvatarUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [examDates, setExamDates] = useState<ExamDates | null>(null);

  useEffect(() => {
    const load = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { router.push('/login'); return; }

      const { data: student, error } = await supabase
        .from('students')
        .select('*, schools(name), grades(grade_number)')
        .eq('auth_user_id', session.user.id)
        .maybeSingle();
      if (error) { console.error('Failed to load student profile:', error); setLoading(false); return; }
      if (!student) { router.push('/setup'); return; }

      localStorage.setItem('fundza_student_id', student.id);
      localStorage.setItem('fundza_student', JSON.stringify(student));
      setProfile(student);

      const [{ data: subjectRows }, { data: attemptRows }, { data: media }] = await Promise.all([
        supabase.from('student_subjects').select('id, current_percentage, target_percentage, priority, subjects_catalog(name, code, category, is_compulsory)').eq('student_id', student.id),
        supabase.from('quiz_attempts').select('score, total_questions, completed_at').eq('student_id', student.id).order('completed_at', { ascending: false }).limit(500),
        supabase.from('student_profile_media').select('avatar_path').eq('student_id', student.id).maybeSingle(),
      ]);
      setSubjects((subjectRows as unknown as StudentSubject[]) || []);
      // Exam windows and papers for this learner's grade, province and district.
      void fetch('/api/exam-dates', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((d) => d && setExamDates(d)).catch(() => {});
      setAttempts((attemptRows as QuizAttempt[]) || []);
      if (media?.avatar_path) {
        const { data } = await supabase.storage.from('student-identity').createSignedUrl(media.avatar_path, 3600);
        if (data?.signedUrl) setAvatarUrl(data.signedUrl);
      }
      setLoading(false);
    };
    void load();
  }, [router]);

  const today = useMemo(() => new Date(), []);
  const { days, xp, level, streak, questionsToday } = useMemo(() => questStatsFrom(attempts, today), [attempts, today]);

  const marked = subjects.filter((s) => Number(s.current_percentage || 0) > 0);
  const unmarked = subjects.filter((s) => Number(s.current_percentage || 0) === 0);
  // Life Orientation is school-assessed only, so it never drives the daily mission.
  const focus = [...marked].filter((s) => s.subjects_catalog?.code !== 'LIFE_ORI').sort((a, b) => (Number(b.target_percentage || 0) - Number(b.current_percentage || 0)) - (Number(a.target_percentage || 0) - Number(a.current_percentage || 0)))[0];
  const focusName = focus?.subjects_catalog?.name;
  const focusCode = focus?.subjects_catalog?.code || '';

  const apsSubjects = subjects.filter((s) => s.subjects_catalog?.code !== 'LIFE_ORI');
  const apsReady = apsSubjects.length > 0 && apsSubjects.every((s) => Number(s.current_percentage || 0) > 0);
  // APS: best six subjects, Life Orientation excluded.
  const aps = apsSubjects.map((s) => nscLevel(Number(s.current_percentage || 0))).sort((a, b) => b - a).slice(0, 6).reduce((sum, l) => sum + l, 0);
  const average = marked.length ? Math.round(marked.reduce((sum, s) => sum + Number(s.current_percentage || 0), 0) / marked.length) : 0;

  const grade: number | undefined = profile?.grades?.grade_number ?? profile?.grade ?? undefined;
  const bosses = (examDates?.windows || []).slice(0, 4);
  const term = examDates?.term ?? null;
  const examMode = term?.phase === 'final_exams';
  const myPapers = (examDates?.papers || []).filter((p) => p.mine);
  const nextPaper = myPapers[0];
  const paperDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short' });

  const quests = examMode ? [
    {
      title: nextPaper ? `Revise for ${nextPaper.subject_name} ${nextPaper.paper}` : 'Revise your next exam subject',
      sub: nextPaper ? `${paperDate(nextPaper.exam_date)} at ${nextPaper.start_time.slice(0, 5)}` : 'Check your exam timetable',
      href: '/exams',
      xp: 150,
      done: false,
    },
    {
      title: `Answer ${DAILY_QUESTION_GOAL} questions today`,
      sub: `${Math.min(questionsToday, DAILY_QUESTION_GOAL)} of ${DAILY_QUESTION_GOAL} answered`,
      href: '/quiz',
      xp: 200,
      done: questionsToday >= DAILY_QUESTION_GOAL,
    },
    {
      title: 'Do one timed past-paper section',
      sub: 'Practise under exam conditions',
      href: '/exams',
      xp: 120,
      done: practisedToday(days, today),
    },
  ] : [
    {
      title: focusName ? `Practise ${focusName}` : 'Complete a practice quiz',
      sub: focusName ? 'Your biggest gap to target right now' : 'Any subject, any topic',
      href: focusCode ? `/quiz?subject=${encodeURIComponent(focusCode)}` : '/quiz',
      xp: 120,
      done: practisedToday(days, today),
    },
    {
      title: `Answer ${DAILY_QUESTION_GOAL} questions today`,
      sub: `${Math.min(questionsToday, DAILY_QUESTION_GOAL)} of ${DAILY_QUESTION_GOAL} answered`,
      href: '/quiz',
      xp: 200,
      done: questionsToday >= DAILY_QUESTION_GOAL,
    },
    {
      title: unmarked.length ? 'Add your latest marks' : 'Upload your newest test or report',
      sub: unmarked.length ? `${unmarked.length} subject${unmarked.length === 1 ? ' has' : 's have'} no mark yet` : 'Keeps your plan matched to school',
      href: '/upload',
      xp: 80,
      done: unmarked.length === 0 && subjects.length > 0,
    },
  ];
  const questsDone = quests.filter((q) => q.done).length;
  const firstName = profile?.full_name?.split(' ')?.[0] || 'learner';
  const schoolName = profile?.schools?.name || profile?.unlisted_school_name;

  if (loading) return <AppLoader message="Loading your study space..." />;

  return (
    <div className="fd-shell-content fd-home">
      <header className="fd-page-head">
        <div>
          <p className="fd-section-label">Grade {grade ?? '–'}{schoolName ? ` · ${schoolName}` : ''}</p>
          <h1>Welcome back, {firstName}</h1>
          <p>{term ? `Term ${term.term}, week ${term.week} · ${term.label}. ` : ''}Here&apos;s your mission for today.</p>
        </div>
      </header>

      <div className="fd-home-grid">
        <div className="fd-home-main">
          <section className="fd-mission" aria-labelledby="mission-title">
            <div className="fd-mission-top">
              <span className="fd-mission-tag"><AppIcon name="target" size={14} /> Today&apos;s mission</span>
              <span className="fd-mission-tag"><AppIcon name="bolt" size={14} /> {quests.reduce((s, q) => s + q.xp, 0)} XP available</span>
            </div>
            <h2 id="mission-title">{examMode ? (bosses[0]?.status === 'live' ? `Final exams: ${bosses[0].days} days to go. Stay sharp.` : 'Exam season. Stay sharp.') : focusName ? `Close the gap in ${focusName}.` : 'Start your first study streak.'}</h2>
            <p>Finish all three quests to earn your XP and keep your streak alive.</p>
            <div className="fd-mquest-list">
              {quests.map((q) => (
                <Link key={q.title} href={q.href} className={`fd-mquest${q.done ? ' is-done' : ''}`}>
                  <span className="fd-mquest-check" aria-hidden="true"><AppIcon name={q.done ? 'check' : 'arrow'} size={16} /></span>
                  <span><span className="fd-mquest-title">{q.title}</span><span className="fd-mquest-sub">{q.sub}</span></span>
                  <span className="fd-mquest-xp">+{q.xp} XP</span>
                </Link>
              ))}
            </div>
            <div className="fd-mission-progress">
              <span>{questsDone}/3 done</span>
              <div className="fd-bar" aria-hidden="true"><span style={{ width: `${(questsDone / 3) * 100}%` }} /></div>
            </div>
          </section>

          {examMode && (
            <Panel eyebrow="Exam timetable" title="Your next papers" action={<Button href="/exams" variant="ghost" size="sm">All exams</Button>}>
              {myPapers.length ? (
                <div className="fd-boss-list">
                  {myPapers.slice(0, 6).map((p) => (
                    <div key={p.id} className="fd-boss is-later">
                      <span className="fd-boss-icon" aria-hidden="true"><AppIcon name="exam" size={18} /></span>
                      <span><span className="fd-boss-name">{p.subject_name} · {p.paper}</span><span className="fd-boss-date">{paperDate(p.exam_date)} · {p.start_time.slice(0, 5)} · {p.duration_minutes} min</span></span>
                      <span className="fd-boss-count">{Math.max(0, Math.ceil((new Date(`${p.exam_date}T00:00:00`).getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86_400_000))}<small>days</small></span>
                    </div>
                  ))}
                </div>
              ) : <EmptyState icon="calendar" title="No papers listed yet">Your remaining exam papers will show here once the timetable is loaded.</EmptyState>}
            </Panel>
          )}

          <Panel eyebrow="Your subjects" title="Where you stand" action={<Button href="/progress" variant="ghost" size="sm">All progress <AppIcon name="arrow" size={14} /></Button>}>
            {subjects.length ? (
              <div className="fd-mastery-grid">
                {subjects.map((s) => {
                  const name = s.subjects_catalog?.name || 'Subject';
                  const code = s.subjects_catalog?.code || name;
                  const current = Number(s.current_percentage || 0);
                  const target = Number(s.target_percentage || 0);
                  const hasMark = current > 0;
                  const gap = Math.max(0, target - current);
                  return (
                    <Link key={s.id} href={`/quiz?subject=${encodeURIComponent(code)}`} className="fd-mastery">
                      <div className="fd-mastery-top">
                        <span className="fd-mastery-icon" style={{ background: subjectColour(code) }}>{initials(name)}</span>
                        {hasMark
                          ? <Badge tone={gap >= 15 ? 'danger' : gap > 0 ? 'warning' : 'success'}>{gap > 0 ? `${gap} to target` : 'On target'}</Badge>
                          : <Badge tone="neutral">No mark yet</Badge>}
                      </div>
                      <span className="fd-mastery-name">{name}</span>
                      {hasMark ? (
                        <>
                          <ProgressBar value={current} target={target} tone={gap >= 15 ? 'danger' : 'brand'} label={`${name}: ${current}% of target ${target}%`} />
                          <span className="fd-mastery-values"><span>Now <strong>{current}%</strong> · Level {nscLevel(current)}</span><span>Target <strong>{target}%</strong></span></span>
                        </>
                      ) : <span className="fd-mastery-empty">Add a test or report mark to track this subject.</span>}
                    </Link>
                  );
                })}
              </div>
            ) : (
              <EmptyState icon="book" title="No subjects yet" action={<Button href="/profile/edit">Add subjects</Button>}>Add your subjects and Fundza will turn your marks into a study plan.</EmptyState>
            )}
          </Panel>
        </div>

        <aside className="fd-home-side">
          <section className="fd-card fd-player" aria-label="Your progress">
            <div className="fd-player-head">
              <Avatar name={profile?.full_name} src={avatarUrl} size={60} />
              <div>
                <p className="fd-player-name">{profile?.full_name}</p>
                <span className="fd-level-pill"><AppIcon name="trophy" size={13} /> Level {level.level}</span>
              </div>
            </div>
            <div className="fd-xp">
              <div className="fd-xp-row"><span>{level.intoLevel} / {level.levelSize} XP</span><span>{level.toNext} XP to level {level.level + 1}</span></div>
              <ProgressBar value={(level.intoLevel / level.levelSize) * 100} tone="xp" label="XP towards next level" />
            </div>
            <div className="fd-stat-grid" style={{ marginTop: '1rem' }}>
              <StatTile label="Streak" value={<><AppIcon name="flame" size={16} /> {streak}</>} tone="streak" detail={streak === 1 ? 'day' : 'days'} />
              <StatTile label="Total XP" value={xp} tone="xp" />
              <StatTile label="Today" value={questionsToday} detail="questions" />
            </div>
          </section>

          <Panel eyebrow="Boss battles" title="What's coming" action={<Button href="/exams" variant="ghost" size="sm">Exams</Button>}>
            {bosses.length ? (
              <div className="fd-boss-list">
                {bosses.map((b, i) => (
                  <div key={b.id} className={`fd-boss${b.status === 'live' ? ' is-live' : i > 0 ? ' is-later' : ''}`}>
                    <span className="fd-boss-icon" aria-hidden="true"><AppIcon name="sword" size={18} /></span>
                    <span><span className="fd-boss-name">{b.name}</span><span className="fd-boss-date">{formatRange(b.start_date, b.end_date)}{b.verified ? '' : ' · provisional'}</span></span>
                    <span className="fd-boss-count">{b.days}<small>{b.status === 'live' ? 'days left' : 'days to go'}</small></span>
                  </div>
                ))}
              </div>
            ) : <EmptyState icon="calendar" title="No assessments scheduled">New dates appear here once the calendar is published.</EmptyState>}
          </Panel>

          <Panel eyebrow={term ? `Term ${term.term}` : 'School holidays'} title={today.toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' })}>
            <div className="fd-cal" role="grid" aria-label="Days you practised this month">
              {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={`${d}${i}`} className="fd-cal-head">{d}</span>)}
              {monthGrid(today).map((d) => {
                const key = dayKey(d);
                const classes = ['fd-cal-day', d.getMonth() !== today.getMonth() ? 'is-muted' : '', days.has(key) ? 'is-practised' : '', key === dayKey(today) ? 'is-today' : ''].filter(Boolean).join(' ');
                return <span key={key} className={classes}>{d.getDate()}</span>;
              })}
            </div>
            <div className="fd-cal-legend"><span><i /> Practised</span><span>{days.size} day{days.size === 1 ? '' : 's'} so far</span></div>
          </Panel>

          <Panel eyebrow="Admission points" title={apsReady ? `APS ${aps}` : 'APS not ready yet'}>
            <div className="fd-aps">
              <ProgressRing value={apsReady ? (aps / 42) * 100 : 0} size={84} center={apsReady ? aps : '–'} label={apsReady ? `APS ${aps} of 42` : 'APS not calculated yet'} />
              <div>
                <h3>{apsReady ? `Average ${average}%` : `${unmarked.length} subject${unmarked.length === 1 ? '' : 's'} missing marks`}</h3>
                <p>{apsReady ? 'Calculated from your six best-counted subjects (Life Orientation excluded). Each university programme sets its own minimum.' : 'Add a mark for every subject to see your APS.'}</p>
              </div>
            </div>
          </Panel>
        </aside>
      </div>
    </div>
  );
}
