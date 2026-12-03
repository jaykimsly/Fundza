'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import AppIcon from '@/components/AppIcon';
import AppLoader from '@/components/AppLoader';
import { Avatar, ProgressBar, StatTile } from '@/components/ui';
import type { ExamDates } from '@/lib/exam-dates';
import { dayKey, practisedToday, type QuizAttempt } from '@/lib/quest';
import { loadAllAttempts, questStatsFrom } from '@/lib/quest-data';
import { nscSummary } from '@/lib/student-data';
import { loadEnrolmentYears, type EnrolmentYear } from '@/lib/enrolment-history';
import { useToday } from '@/lib/use-today';
import { FestiveCard } from '@/components/FestivePlan';
import { readFestivePrefs } from '@/lib/festive-plan';
import ReportBanner from '@/components/ReportBanner';
import RolloverDialog from '@/components/RolloverDialog';
import { SCHOOL_HOLIDAYS, calendarStatus, formatDay, formatShortDay, matricStage, schoolYear, yearEndExamsDone, ownPapersDone, papersLeft as hasPapersLeft } from '@/lib/school-calendar';
import { festiveBreak, gradeInSchoolYear, type ReportPrompt } from '@/lib/school-progress';

type StudentProfile = {
  id: string;
  full_name: string | null;
  grade: number | null;
  unlisted_school_name: string | null;
  schools: { name: string } | null;
  grades: { grade_number: number } | null;
  created_at: string | null;
};

type StudentSubject = {
  id: string;
  current_percentage: number | null;
  target_percentage: number | null;
  priority: string | null;
  subjects_catalog: { name: string; code: string; category: string | null; is_compulsory: boolean | null } | null;
};

const DAILY_QUESTION_GOAL = 20;

export default function Dashboard() {
  const router = useRouter();
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [subjects, setSubjects] = useState<StudentSubject[]>([]);
  const [attempts, setAttempts] = useState<QuizAttempt[]>([]);
  const [avatarUrl, setAvatarUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [examDates, setExamDates] = useState<ExamDates | null>(null);
  // The rollover, report banner and festive card switch on once migration 20261203130000 is applied.
  const [schoolYearReady, setSchoolYearReady] = useState(false);
  const [reportAsk, setReportAsk] = useState<ReportPrompt | null>(null);
  const [enrolments, setEnrolments] = useState<EnrolmentYear[] | null>(null);
  // The plan's "repeating" switch lives in this browser (decision 0040); the card follows it.
  const [festiveRepeating, setFestiveRepeating] = useState(false);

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
      setFestiveRepeating(readFestivePrefs(student.id).repeating);

      const [{ data: subjectRows }, attemptRows, { data: media }, enrolmentYears] = await Promise.all([
        supabase.from('student_subjects').select('id, current_percentage, target_percentage, priority, subjects_catalog(name, code, category, is_compulsory)').eq('student_id', student.id),
        loadAllAttempts(student.id),
        supabase.from('student_profile_media').select('avatar_path').eq('student_id', student.id).maybeSingle(),
        loadEnrolmentYears(supabase, student.id),
      ]);
      setEnrolments(enrolmentYears);
      setSubjects((subjectRows as unknown as StudentSubject[]) || []);
      setAttempts(attemptRows);
      if (media?.avatar_path) {
        const { data } = await supabase.storage.from('student-identity').createSignedUrl(media.avatar_path, 3600);
        if (data?.signedUrl) setAvatarUrl(data.signedUrl);
      }
      setLoading(false);
    };
    void load();
  }, [router]);

  // Moves on at midnight, so a page left open overnight shows the new day's missions and streak.
  const today = useToday();
  const day = dayKey(today);

  // Term week, exam papers and the report prompt are the server's view of the day: read them again
  // when the day changes (closing day switches the report asked for; 13 Jan starts Term 1).
  useEffect(() => {
    // Exam windows and papers for this learner's grade, province and district.
    void fetch('/api/exam-dates', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((d) => d && setExamDates(d)).catch(() => {});
    void fetch('/api/report-prompt', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((d) => {
      setSchoolYearReady(d?.enabled === true);
      setReportAsk(d?.prompt ?? null);
    }).catch(() => {});
  }, [day]);
  const { days, xp, level, streak, questionsToday } = useMemo(() => questStatsFrom(attempts, today), [attempts, today]);

  const marked = subjects.filter((s) => Number(s.current_percentage || 0) > 0);
  const unmarked = subjects.filter((s) => Number(s.current_percentage || 0) === 0);
  // Life Orientation is school-assessed only, so it never drives the daily mission.
  const focus = [...marked].filter((s) => s.subjects_catalog?.code !== 'LIFE_ORI').sort((a, b) => (Number(b.target_percentage || 0) - Number(b.current_percentage || 0)) - (Number(a.target_percentage || 0) - Number(a.current_percentage || 0)))[0];
  const focusName = focus?.subjects_catalog?.name;
  const focusCode = focus?.subjects_catalog?.code || '';

  const grade: number | undefined = profile?.grades?.grade_number ?? profile?.grade ?? undefined;
  const bosses = (examDates?.windows || []).slice(0, 4);
  const term = examDates?.term ?? null;
  const myPapers = (examDates?.papers || []).filter((p) => p.mine);
  // Papers are upcoming only, so exam mode ends after the learner's last paper even while Term 4 runs on.
  const papersLeft = hasPapersLeft(examDates);
  // A matric who has finished writing waits for results; no term work or exam prep applies.
  // AppShell uses the same ownPapersDone, so the app bar agrees (B7).
  const matric = matricStage(grade, { today, joinedAt: profile?.created_at, enrolments, papersDone: ownPapersDone(examDates) });
  const examMode = !matric && term?.phase === 'final_exams' && papersLeft;
  const termLabel = term?.phase === 'final_exams' && !papersLeft ? 'NSC exams finished' : term?.label;
  // Holidays and finished year-end exams are not a normal teaching week.
  const calendar = calendarStatus(grade, today);
  // Grades 10-11 after year-end exams or in the year-end break: the "Get ready for Grade N+1" plan.
  // The grade being finished this school year: none for a learner who signed up for next year's grade.
  const festiveGrade = gradeInSchoolYear(enrolments, schoolYear(today)?.year, grade);
  const festive = festiveBreak({ grade: festiveGrade, examsDone: yearEndExamsDone(festiveGrade, today), today, holidays: SCHOOL_HOLIDAYS });
  const nextPaper = myPapers[0];
  const paperDate = (iso: string) => formatShortDay(iso, { weekday: true });

  const optionalPractice = {
    title: 'Optional: keep your skills sharp',
    sub: 'A practice quiz keeps your streak going',
    href: '/quiz',
    xp: 120,
    done: practisedToday(days, today),
  };
  // Matric done (decision 0050): results summary and next steps instead of Grade 12 teaching.
  const nsc = matric?.stage === 'matric_done' ? nscSummary(subjects) : null;
  const quests = nsc ? [
    nsc.rewrites.length ? {
      title: `Register for supplementary exams: ${nsc.rewrites.join(', ')}`,
      sub: 'Rewrites are written in May/June',
      href: '/profile#rewrites',
      xp: 0,
      done: false,
    } : {
      title: nsc.marked ? 'Check your APS against your university choices' : 'Add your NSC results',
      sub: nsc.marked ? 'Progress works it out from your results' : 'From your statement of results',
      href: nsc.marked ? '/progress' : '/upload',
      xp: 0,
      done: false,
    },
    {
      title: 'Plan your tertiary applications',
      sub: 'Use your APS to choose universities and colleges',
      href: '/progress',
      xp: 0,
      done: false,
    },
    optionalPractice,
  ] : matric ? (matric.stage === 'results_pending' ? [
    {
      title: 'Check your APS against your university choices',
      sub: 'Progress works it out from your latest marks',
      href: '/progress',
      xp: 0,
      done: false,
    },
    {
      title: 'Know your options if a result disappoints',
      sub: `Re-marks until ${formatDay(matric.remarkClose)} · rewrites in May/June`,
      href: '/profile#rewrites',
      xp: 0,
      done: false,
    },
    optionalPractice,
  ] : [
    {
      title: 'Add your NSC results',
      sub: 'From your statement of results',
      href: '/upload',
      xp: 80,
      done: false,
    },
    {
      title: 'Re-mark or rewrite?',
      sub: `Re-mark applications close on ${formatDay(matric.remarkClose)} · rewrites in May/June`,
      href: '/profile#rewrites',
      xp: 0,
      done: false,
    },
    optionalPractice,
  ]) : examMode ? [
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
  const headline = matric
    ? matric.stage === 'matric_done'
      ? `Matric ${matric.examYear} done. Here are your results and what comes next.`
      : `NSC ${matric.examYear} finished. ${matric.stage === 'results_pending' ? 'Here\u2019s what to do while you wait.' : 'Your results are out.'}`
    : `${calendar ? `${calendar.sentence}. ` : term ? `Term ${term.term}, week ${term.week} · ${termLabel}. ` : ''}Here's your mission for today.`;
  const missionHeading = nsc ? 'Your NSC results and next steps.'
    : matric ? (matric.stage === 'results_pending' ? `You've finished writing. Results come out on ${formatDay(matric.released)}.` : 'Your NSC results are out.')
    : examMode ? (bosses[0]?.status === 'live' ? `Final exams: ${bosses[0].days} days to go. Stay sharp.` : 'Exam season. Stay sharp.')
    : focusName ? `Close the gap in ${focusName}.` : 'Start your first study streak.';
  const missionText = nsc
    ? nsc.marked
      ? `${nsc.marked} subject${nsc.marked === 1 ? '' : 's'} on record, APS ${nsc.aps}. ${nsc.rewrites.length ? `${nsc.rewrites.join(' and ')} ${nsc.rewrites.length === 1 ? 'is' : 'are'} below the pass mark: you can rewrite in the supplementary exams.` : 'No subject is below the pass mark.'}`
      : 'Add your NSC results to see your APS and whether a subject needs a rewrite.'
    : matric ? (matric.stage === 'results_pending' ? `${matric.daysToResults} day${matric.daysToResults === 1 ? '' : 's'} to go${matric.verified ? '' : ' (date not yet confirmed by the DBE)'}. While you wait, check your APS and know your options.` : `Add them to see your final APS, and decide on re-marks before ${formatDay(matric.remarkClose)}.`)
    : 'Finish all three quests to earn your XP and keep your streak alive.';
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
          <p>{headline}</p>
        </div>
      </header>

      {profile && schoolYearReady && <RolloverDialog student={{ id: profile.id, grade: grade ?? null, created_at: profile.created_at }} onDone={() => window.location.reload()} />}

      <div className="fd-home-grid">
        <div className="fd-home-main">
          {schoolYearReady && reportAsk && <ReportBanner key={`${reportAsk.academicYear}-t${reportAsk.term}`} initialPrompt={reportAsk} />}
          {schoolYearReady && festive && festiveGrade && <FestiveCard grade={festiveGrade} breakEnd={festive.end_date} repeating={festiveRepeating} />}
          <section className="fd-mission" aria-labelledby="mission-title">
            <div className="fd-mission-top">
              <span className="fd-mission-tag"><AppIcon name="target" size={14} /> Today&apos;s mission</span>
              <span className="fd-mission-tag"><AppIcon name="bolt" size={14} /> {quests.reduce((s, q) => s + q.xp, 0)} XP available</span>
            </div>
            <h2 id="mission-title">{missionHeading}</h2>
            <p>{missionText}</p>
            <div className="fd-mquest-list">
              {quests.map((q) => (
                <Link key={q.title} href={q.href} className={`fd-mquest${q.done ? ' is-done' : ''}`}>
                  <span className="fd-mquest-check" aria-hidden="true"><AppIcon name={q.done ? 'check' : 'arrow'} size={16} /></span>
                  <span><span className="fd-mquest-title">{q.title}</span><span className="fd-mquest-sub">{q.sub}</span></span>
                  {q.xp > 0 && <span className="fd-mquest-xp">+{q.xp} XP</span>}
                </Link>
              ))}
            </div>
            <div className="fd-mission-progress">
              <span>{questsDone}/3 done</span>
              <div className="fd-bar" aria-hidden="true"><span style={{ width: `${(questsDone / 3) * 100}%` }} /></div>
            </div>
          </section>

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

        </aside>
      </div>
    </div>
  );
}
