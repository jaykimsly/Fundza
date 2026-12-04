/**
 * One learner using Fundza on a simulated clock. Every action and every reading goes through the
 * app's own code: route handlers (app/api/*), lib functions, and the inline logic of the home page,
 * AppShell, Progress, setup, the uploader and the rollover dialog (evaluated from their source, see
 * source.mjs). The database is the in-memory fake (fakes/db.mjs); nothing leaves this process.
 */
import { setNow, nowDate } from './clock.mjs';
import { evaluate, slice } from './source.mjs';
import { createDb, clientFor, activateDb } from '../fakes/db.mjs';
import { seedRows, gradeId, subjectId, SUBJECTS } from '../fakes/fixtures.mjs';

import {
  ACADEMIC_YEARS, PUBLIC_HOLIDAYS, SCHOOL_HOLIDAYS, calendarStatus, currentTerm, formatDay, formatShortDay, holidayOn,
  defaultUploadTerm, gradeYearChoice, isSchoolDay, ownPapersDone, papersLeft, matricStage, nextTerm, schoolYear, signUpSchoolYear, yearEndExamsDone,
} from '../../../lib/school-calendar.ts';
import { carryOverSubjects, rolloverErrorMessage, festiveBreak, festiveReportResult, gradeInSchoolYear, holidayStudyDays, isTerm4Label, rolloverPrompt, rolloverReportNote } from '../../../lib/school-progress.ts';
import { isMissingSchema } from '../../../lib/schema-guard.ts';
import * as questLib from '../../../lib/quest.ts';
const { dayKey, monthGrid, msUntilNextDay, practiceDays, practisedToday, xpFromAttempts, levelFromXp, currentStreak } = questLib;

// Modules that import '@/…' go through the hooks (harness/hooks.mjs).
const { questStatsFrom, loadAllAttempts } = await import('@/lib/quest-data');
const { loadReportPrompt } = await import('@/lib/report-prompt');
const { loadEnrolmentYears } = await import('@/lib/enrolment-history');
const { loadFestivePlan, readFestivePrefs, writeFestivePrefs } = await import('@/lib/festive-plan');
const alertsRoute = await import('@/app/api/alerts/route');
const promptRoute = await import('@/app/api/report-prompt/route');
const analyzeRoute = await import('@/app/api/analyze/route');
const examDatesRoute = await import('@/app/api/exam-dates/route');
const { NextRequest } = await import('next/server');
const { FestiveCard } = await import('@/components/FestivePlan');
const { createElement } = await import('react');
const { renderToStaticMarkup } = await import('react-dom/server');

/** The home page's festive card title, rendered from components/FestivePlan.tsx (repeating comes from the plan's switch). */
const festiveCardTitle = (grade, breakEnd, repeating) => /<h2[^>]*>(.*?)<\/h2>/.exec(renderToStaticMarkup(createElement(FestiveCard, { grade, breakEnd, repeating })))?.[1] ?? null;

// The browser's localStorage (festive switches) for a node process.
if (!globalThis.localStorage) {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { if (globalThis.localStorage.blocked) throw new Error('blocked'); store.set(k, String(v)); },
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
    blocked: false,
  };
}

const ISO = (d) => dayKey(d);
const DAILY_QUESTION_GOAL = 20;

/** Monday-first ISO week start of a date. */
export function weekStart(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

export class Learner {
  constructor(id, { missingSchema = false } = {}) {
    this.id = id;
    this.db = createDb(seedRows());
    this.db.missingSchema = missingSchema;
    this.userId = `user-${id}`;
    this.studentId = null;
    this.events = [];
    this.client = clientFor(this.db);
    this.homeMount = null;
  }

  activate() { activateDb(this.db); return this; }
  at(when) { this.activate(); return setNow(when); }
  note(type, detail = {}) { this.events.push({ at: nowDate().toISOString(), date: ISO(nowDate()), type, ...detail }); }

  get student() { return this.db.tables.students.find((s) => s.id === this.studentId) ?? null; }
  get grade() { return this.student?.grade ?? null; }

  subjectRows() {
    return this.db.tables.student_subjects.filter((r) => r.student_id === this.studentId)
      .map((r) => ({ ...r, subjects_catalog: this.db.tables.subjects_catalog.find((c) => c.id === r.subject_id) ?? null }));
  }

  subjectNames() { return this.subjectRows().map((r) => r.subjects_catalog?.name).filter(Boolean); }

  // ---- Actions ---------------------------------------------------------------------------------

  /** app/setup/page.tsx save: the profile, the subjects, then this school year's enrolment. */
  async signUp(when, { grade, subjects, marks = {}, province = 'Gauteng', name, gradeYear = 'current' }) {
    this.at(when);
    this.db.authUser = { id: this.userId, email: `${this.id.toLowerCase()}@example.test` };
    this.studentId = `student-${this.id}`;
    const gradeNumber = grade;
    this.db.tables.students.push({
      id: this.studentId, auth_user_id: this.userId, full_name: name || `Learner ${this.id}`, email: this.db.authUser.email,
      grade_id: gradeId(grade), grade, school_id: null, school_province: province, unlisted_school_name: null, created_at: new Date().toISOString(), profile_completed: true,
    });
    const subjectsToInsert = subjects.map((n) => {
      const code = SUBJECTS.find((s) => s.name === n).code;
      const current = marks[n] ?? 0;
      return { student_id: this.studentId, subject_id: subjectId(grade, code), current_percentage: current, target_percentage: 70, priority: current < 50 ? 'critical' : current < 60 ? 'high' : 'medium' };
    });
    await this.client.from('student_subjects').upsert(subjectsToInsert, { onConflict: 'student_id,subject_id' });
    // The enrolment write, evaluated from app/setup/page.tsx.
    // Setup asks "Which school year is this grade for?" from Term 4 to the next school year (gradeYearChoice).
    const yearChoice = gradeYearChoice();
    const { code } = slice('app/setup/page.tsx', 'const year = yearChoice', 'if (enrolError && !isMissingSchema(enrolError))', { suffix: '\n}' });
    const run = new (Object.getPrototypeOf(async () => {}).constructor)('supabase', 'yearChoice', 'gradeYear', 'signUpSchoolYear', 'gradeNumber', 'subjectsToInsert', 'isMissingSchema', code);
    await run(this.client, yearChoice, yearChoice ? gradeYear : '', signUpSchoolYear, gradeNumber, subjectsToInsert, isMissingSchema);
    this.note('sign-up', { grade, subjects, yearChoice: yearChoice ? `${yearChoice.current.year}/${yearChoice.next.year}: ${gradeYear}` : null, enrolments: this.db.tables.enrolments.map((e) => `${e.academic_year} Gr ${e.grade}`) });
  }

  /** A completed 10-question quiz (what the quiz flow writes to quiz_attempts and student_progress). */
  practise(when, score, total = 10) {
    this.at(when);
    this.db.tables.quiz_attempts.push({ id: `qa-${this.id}-${this.db.tables.quiz_attempts.length + 1}`, student_id: this.studentId, score, total_questions: total, completed_at: new Date().toISOString() });
    // Topic progress for the festive plan's "weakest topics": the quiz rotates through the subjects.
    const subjects = this.subjectRows();
    if (!subjects.length) return;
    const n = this.db.tables.quiz_attempts.length;
    const s = subjects[n % subjects.length];
    const term = currentTerm()?.term ?? 1;
    const topic = this.db.tables.topics.find((t) => t.subject_id === s.subject_id && t.term_number === term && t.topic_number === 1 + (n % 3));
    if (!topic) return;
    const row = this.db.tables.student_progress.find((r) => r.student_id === this.studentId && r.topic_id === topic.id);
    const pct = Math.round((score / total) * 100) - (n % 3) * 7;
    if (row) { row.attempts += 1; row.percentage = Math.round((row.percentage * (row.attempts - 1) + pct) / row.attempts); } else this.db.tables.student_progress.push({ student_id: this.studentId, topic_id: topic.id, attempts: 1, percentage: pct });
  }

  /** GET /api/report-prompt (home page, upload page, banner). */
  async reportPromptApi() {
    this.activate();
    const res = await promptRoute.GET();
    return res.body;
  }

  /** The home page opens: AlertsMenu runs GET /api/alerts (A4). Returns the dedupe keys new on this visit. */
  async visit(when) {
    if (when) this.at(when);
    this.activate();
    const before = new Set(this.db.tables.learner_alerts.map((a) => a.dedupe_key));
    const res = await alertsRoute.GET();
    const created = this.db.tables.learner_alerts.filter((a) => !before.has(a.dedupe_key)).map((a) => a.dedupe_key);
    this.lastVisit = ISO(nowDate());
    return { status: res.status, created, unread: res.body?.unread ?? 0 };
  }

  /** "I don't have it yet" on the report banner: POST /api/report-prompt for the report being asked. */
  async snooze(when) {
    this.at(when);
    const { prompt } = await this.reportPromptApi();
    if (!prompt || prompt.snoozedUntil) { this.note('snooze-not-offered'); return null; }
    const res = await promptRoute.POST(new NextRequest({ academicYear: prompt.academicYear, term: prompt.term, reason: 'not_received' }));
    this.note('snooze', { academicYear: prompt.academicYear, term: prompt.term, status: res.status, until: res.body?.prompt?.snoozedUntil ?? null });
    return res;
  }

  /**
   * /upload: the page reads the asked report and the matric stage, the uploader picks a term
   * (the asked one, or the learner's choice) and POSTs /api/analyze. The simulator then completes the
   * job with the persona's marks (the AI reader is not called) and saves the marks to the subjects.
   */
  async upload(when, { term, marks, file }) {
    this.at(when);
    const { prompt: p } = await this.reportPromptApi();
    const asked = p ? { term: `Term ${p.term}`, academicYear: p.academicYear, grade: p.grade } : null;
    const matric = matricStage(this.grade, { joinedAt: this.student.created_at, enrolments: await loadEnrolmentYears(this.client, this.studentId) });
    const ui = evaluate('components/DocumentUploader.tsx', 'const filing = asked && term === asked.term', 'const termOptions = matric ?', { asked, term, matric, NSC_RESULTS_TERM: 'NSC results' }, ['filing', 'termOptions']);
    if (!ui.termOptions.includes(term)) {
      this.note('upload-blocked', { term, termOptions: ui.termOptions, asked });
      return { blocked: true, termOptions: ui.termOptions, asked };
    }
    const res = await analyzeRoute.POST(new NextRequest({ mode: 'text', content: `${this.id} ${term} ${file || ISO(nowDate())}`, term, studentId: this.studentId, fileName: file || `${term} report.pdf`, ...ui.filing }));
    const jobId = res.body?.job?.id;
    const job = this.db.tables.analysis_jobs.find((j) => j.id === jobId);
    if (job) {
      job.status = 'completed';
      job.result = { subjects: Object.entries(marks).map(([name, percentage]) => ({ name, normalized_subject_name: name, percentage, weak_topics: [] })) };
      for (const r of this.subjectRows()) if (marks[r.subjects_catalog.name] != null) {
        const row = this.db.tables.student_subjects.find((x) => x.id === r.id);
        row.current_percentage = marks[r.subjects_catalog.name];
      }
    }
    this.note('upload', { term, status: res.status, duplicate: !!res.body?.duplicate, academicYear: job?.academic_year ?? null, reportGrade: job?.report_grade ?? null, filing: ui.filing, asked });
    return { res, job, asked, filing: ui.filing };
  }

  /** RolloverDialog: shows when rolloverPrompt says so; answers, then saves the chosen subjects. */
  rolloverState() {
    const enrolments = this.db.missingSchema ? null : this.db.tables.enrolments.filter((e) => e.student_id === this.studentId);
    if (!enrolments) return null;
    return rolloverPrompt({ enrolments, currentGrade: this.grade, joinedAt: this.student?.created_at, years: ACADEMIC_YEARS });
  }

  /** The note under "Did you pass?" (Q3), evaluated from components/RolloverDialog.tsx's report read. */
  async rolloverNote(prompt = this.rolloverState()) {
    if (!prompt || prompt.step !== 'ask' || prompt.missed) return null;
    const { code } = slice('components/RolloverDialog.tsx', "const { data } = await supabase.from('analysis_jobs')", 'setReportNote({ key: askKey, note: rolloverReportNote(');
    let note = null;
    const run = new (Object.getPrototypeOf(async () => {}).constructor)('supabase', 'student', 'askYear', 'askGrade', 'askKey', 'cancelled', 'setReportNote', 'isTerm4Label', 'festiveReportResult', 'rolloverReportNote', code);
    await run(this.client, { id: this.studentId }, prompt.year - 1, prompt.fromGrade, `${prompt.year - 1}:${prompt.fromGrade}`, false, (v) => { note = v.note; }, isTerm4Label, festiveReportResult, rolloverReportNote);
    return note;
  }

  async rolloverPicker(toGrade) {
    const { data: gradeRow } = await this.client.from('grades').select('id').eq('grade_number', toGrade).maybeSingle();
    const [{ data: catalogue }, { data: mine }] = await Promise.all([
      this.client.from('subjects_catalog').select('id, name, is_compulsory').eq('grade_id', gradeRow.id).eq('curriculum', 'CAPS').order('is_compulsory', { ascending: false }).order('name'),
      this.client.from('student_subjects').select('subject_id, current_percentage, target_percentage, subjects_catalog(name)').eq('student_id', this.studentId),
    ]);
    const previous = (mine || []).map((r) => ({ id: r.subject_id, name: r.subjects_catalog?.name || '', current: Number(r.current_percentage || 0), target: Number(r.target_percentage || 60) })).filter((r) => r.name);
    const carry = carryOverSubjects(previous, catalogue);
    return {
      carry,
      rows: catalogue.map((c) => {
        const from = carry.matches.find((m) => m.to.id === c.id)?.from;
        return { subject_id: c.id, name: c.name, is_compulsory: !!c.is_compulsory, selected: carry.selected.includes(c.id), carried: !!from, current: from?.current ?? 0, target: from?.target ?? 60 };
      }),
    };
  }

  async rollover(when, { passed, missedPassed = passed, drop = [], add = [], stopAfterAnswer = false }) {
    this.at(when);
    let prompt = this.rolloverState();
    if (!prompt) return null;
    const shown = { ...prompt };
    // A school year with no sign-in is answered first, on its own (RolloverDialog answer → answer_missed_year).
    while (prompt?.missed) {
      const grade = missedPassed ? prompt.fromGrade + 1 : prompt.fromGrade;
      const { error } = await this.client.rpc('answer_missed_year', { p_year: prompt.year, p_grade: grade, p_passed: missedPassed });
      if (error) { this.note('rollover-missed-year-failed', { year: prompt.year, error: error.message }); return { shown, error }; }
      this.note('rollover-missed-year', { year: prompt.year, fromGrade: prompt.fromGrade, toGrade: grade, passed: missedPassed });
      prompt = this.rolloverState();
    }
    if (!prompt) return { shown, prompt: null, saved: false };
    if (prompt.step === 'ask') {
      const grade = passed ? prompt.fromGrade + 1 : prompt.fromGrade;
      const { error } = await this.client.rpc('answer_rollover', { p_year: prompt.year, p_grade: grade, p_passed: passed });
      if (error) { this.note('rollover-answer-failed', { error: error.message }); return { shown, error }; }
      prompt = { ...prompt, step: 'subjects', toGrade: grade, passed };
    }
    this.note('rollover-answer', { year: prompt.year, fromGrade: shown.fromGrade, toGrade: prompt.toGrade, passed: prompt.passed });
    if (stopAfterAnswer) return { shown, prompt };
    const picker = await this.rolloverPicker(prompt.toGrade);
    const subjects = picker.rows.map((s) => ({ ...s, selected: (s.selected && !drop.includes(s.name)) || add.includes(s.name) }));
    const chosen = subjects.filter((s) => s.selected);
    if (chosen.length < 6) { this.note('rollover-too-few', { chosen: chosen.length }); return { shown, prompt, picker, saved: false }; }
    const { error } = await this.client.rpc('confirm_enrolment', {
      p_year: prompt.year, p_grade: prompt.toGrade, p_passed: prompt.passed, p_source: 'rollover',
      p_subjects: chosen.map((s) => ({ subject_id: s.subject_id, current_percentage: s.current, target_percentage: s.target })),
    });
    this.note('rollover-saved', { year: prompt.year, grade: prompt.toGrade, passed: prompt.passed, subjects: chosen.map((s) => s.name), error: error?.message ?? null });
    return { shown, prompt, picker, saved: !error, chosen: chosen.map((s) => s.name) };
  }

  /** "Change answer" on the subject step: the dialog's `back` handler, evaluated from components/RolloverDialog.tsx. */
  async changeAnswer(when) {
    this.at(when);
    const prompt = this.rolloverState();
    const box = { prompt, error: '' };
    const { code } = slice('components/RolloverDialog.tsx', 'const back = async () => {', "setPrompt({ ...prompt, step: 'ask', toGrade: null, passed: null });", { suffix: '\n};\nawait back();' });
    const run = new (Object.getPrototypeOf(async () => {}).constructor)('supabase', 'prompt', 'setBusy', 'setError', 'setPrompt', 'isMissingSchema', 'rolloverErrorMessage', code);
    await run(this.client, prompt, () => {}, (e) => { box.error = e; }, (p) => { box.prompt = p; }, isMissingSchema, rolloverErrorMessage);
    this.note('rollover-change-answer', { year: prompt?.year, error: box.error || null });
    return box;
  }

  setFestivePrefs(prefs) { writeFestivePrefs(this.studentId, { ...readFestivePrefs(this.studentId), ...prefs }); }

  // ---- Readings --------------------------------------------------------------------------------

  /** The quiz attempts the home page and Progress read (lib/quest-data.ts:loadAllAttempts). */
  async attemptsShown() {
    this.activate();
    return loadAllAttempts(this.studentId);
  }

  allAttempts() { return this.db.tables.quiz_attempts.filter((a) => a.student_id === this.studentId); }

  /**
   * AppShell's learner state: grade, sign-up date and enrolment years (lib/enrolment-history.ts),
   * plus what its exam-dates effect stores for a Grade 12 in Term 4 (own papers done, and on which day).
   */
  async shellLearner() {
    if (!this.student) return null;
    const ownPapers = this.grade === 12 && currentTerm()?.term === 4 ? { day: dayKey(new Date()), done: ownPapersDone(await this.examDates()) } : null;
    return { grade: this.grade, joinedAt: this.student.created_at, enrolments: await loadEnrolmentYears(this.client, this.studentId), ownPapers };
  }

  appBar(learner) {
    return evaluate('components/AppShell.tsx', 'const today = useToday();', "'Keep your streak going';", {
      learner, ownPapers: learner?.ownPapers ?? null, useToday: () => new Date(), useEffect: () => {}, dayKey, ownPapersDone,
      currentTerm, nextTerm, matricStage, calendarStatus, formatDay, formatShortDay,
    }, ['termLabel', 'matric', 'calendar']);
  }

  async examDates() {
    const res = await examDatesRoute.GET({ nextUrl: new URL('http://localhost/api/exam-dates') });
    return res.body;
  }

  /**
   * The home page's computed values, evaluated from app/page.tsx (from `const today = useMemo` to the
   * quests). `mount` keeps `today` from an earlier render, like the page's useMemo([]) does.
   */
  async home({ attempts, examDates, mount } = {}) {
    const profile = { ...this.student, grades: { grade_number: this.grade }, schools: null };
    const subjects = this.subjectRows().map((r) => ({ id: r.id, current_percentage: r.current_percentage, target_percentage: r.target_percentage, priority: r.priority, subjects_catalog: r.subjects_catalog }));
    attempts ??= await this.attemptsShown();
    examDates ??= await this.examDates();
    // lib/use-today.ts: the day from an earlier render, until its timer fires after the next midnight.
    const useToday = () => (mount?.today && Date.now() < mount.today.getTime() + msUntilNextDay(mount.today) ? mount.today : new Date());
    const memo = (fn) => fn();
    const enrolments = await loadEnrolmentYears(this.client, this.studentId);
    const out = evaluate('app/page.tsx', 'const today = useToday();', 'const questsDone = quests.filter', {
      useToday, useMemo: memo, useEffect: () => {}, dayKey, attempts, subjects, profile, examDates, enrolments, hasPapersLeft: papersLeft, ownPapersDone, gradeInSchoolYear, schoolYear, questStatsFrom, practisedToday, matricStage, calendarStatus, festiveBreak,
      yearEndExamsDone, SCHOOL_HOLIDAYS, formatShortDay, formatDay, DAILY_QUESTION_GOAL,
    }, ['today', 'days', 'xp', 'level', 'streak', 'questionsToday', 'grade', 'term', 'matric', 'examMode', 'termLabel', 'calendar', 'festive', 'quests', 'questsDone', 'focusName', 'bosses', 'papersLeft', 'myPapers', 'festiveGrade']);
    // The header sentence (app/page.tsx <header> JSX, transcribed).
    out.homeLine = out.matric
      ? (out.matric.stage === 'finished' ? `NSC ${out.matric.examYear} completed. Here’s what’s next.` : `NSC ${out.matric.examYear} finished. ${out.matric.stage === 'results_pending' ? 'Here’s what to do while you wait.' : 'Your results are out.'}`)
      : `${out.calendar ? `${out.calendar.sentence}. ` : out.term ? `Term ${out.term.term}, week ${out.term.week} · ${out.termLabel}. ` : ''}Here's your mission for today.`;
    // The mission heading and paragraph (app/page.tsx JSX, transcribed).
    out.missionHeading = out.matric
      ? (out.matric.stage === 'results_pending' ? `You've finished writing. Results come out on ${formatDay(out.matric.released)}.` : out.matric.stage === 'finished' ? 'You’ve finished matric.' : 'Your NSC results are out.')
      : out.examMode ? (out.bosses[0]?.status === 'live' ? `Final exams: ${out.bosses[0].days} days to go. Stay sharp.` : 'Exam season. Stay sharp.') : out.focusName ? `Close the gap in ${out.focusName}.` : 'Start your first study streak.';
    out.missionText = out.matric
      ? (out.matric.stage === 'results_pending' ? `${out.matric.daysToResults} day${out.matric.daysToResults === 1 ? '' : 's'} to go${out.matric.verified ? '' : ' (date not yet confirmed by the DBE)'}. While you wait, check your APS and know your options.` : out.matric.stage === 'finished' ? 'Your NSC results are your final school marks. Practice stays open if you are preparing to rewrite a subject.' : `Add them to see your final APS, and decide on re-marks before ${formatDay(out.matric.remarkClose)}.`)
      : 'Finish all three quests to earn your XP and keep your streak alive.';
    out.mount = { today: out.today };
    return out;
  }

  /** Progress page values, evaluated from app/progress/page.tsx (from `const today` to the accuracy). */
  async progress({ attempts } = {}) {
    attempts ??= await this.attemptsShown();
    const out = evaluate('app/progress/page.tsx', PROGRESS_START, PROGRESS_END, {
      useToday: () => new Date(), useMemo: (fn) => fn(), attempts, subjects: [], progress: [], calculateAps: () => 0, ...questLib,
    }, PROGRESS_RESULTS);
    const today = out.today;
    const grid = monthGrid(today);
    return {
      ...out,
      daysPractised: out.month.days,
      gridHasToday: grid.some((d) => dayKey(d) === dayKey(today)), gridCells: grid.length,
      monthLabel: today.toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' }),
    };
  }

  /** Everything a persona would see (or would be shown on next sign-in) at the current clock. */
  async snapshot() {
    this.activate();
    const now = nowDate();
    const iso = ISO(now);
    if (!this.student) return { date: iso, account: false, schoolYear: schoolYearState(now, null) };
    const grade = this.grade;
    const examDates = await this.examDates();
    const attempts = await this.attemptsShown();
    const home = await this.home({ attempts, examDates });
    const bar = this.appBar(await this.shellLearner());
    const reportState = await loadReportPrompt(this.client, { studentId: this.studentId, grade }, now);
    const ready = reportState.enabled;
    const rollover = ready ? this.rolloverState() : null;
    let festive = null;
    const fg = home.festiveGrade;
    if (ready && home.festive && fg) {
      const prefs = readFestivePrefs(this.studentId);
      const plan = (fg === 10 || fg === 11) ? await loadFestivePlan(this.client, { studentId: this.studentId, grade: fg, holiday: home.festive, ...prefs, today: now }) : null;
      festive = {
        card: festiveCardTitle(fg, home.festive.end_date, prefs.repeating), until: home.festive.end_date,
        page: `Get ready for Grade ${prefs.repeating ? fg : fg + 1}`,
        repeating: plan?.repeating ?? prefs.repeating, passShown: plan?.passShown ?? null,
        assumesPass: plan ? !plan.passShown && !plan.repeating : null,
        targetGrade: plan?.targetGrade ?? null, studyDays: plan?.studyDays ?? null,
        studyDaysWithPublicHolidays: holidayStudyDays({ holiday: home.festive, today: now, publicHolidays: PUBLIC_HOLIDAYS, includePublicHolidays: true }).length,
        sessions: plan?.sessions.length ?? null, gaps: plan?.gaps.map((g) => `${g.subject} ${g.percentage}%`) ?? [], report: plan?.report ?? null,
      };
    }
    const all = this.allAttempts();
    const allDays = practiceDays(all);
    const realXp = xpFromAttempts(all);
    const ws = weekStart(now);
    const weekDays = [...allDays].filter((k) => k >= dayKey(ws) && k <= iso).length;
    const progressShown = practiceDays(attempts).size;
    const p = reportState.prompt;
    return {
      date: iso, account: true, grade,
      schoolYear: schoolYearState(now, grade),
      appBar: bar.termLabel,
      homeLine: home.homeLine,
      missionHeading: home.missionHeading,
      quests: home.quests.map((q) => q.title),
      reportPrompt: !ready ? 'off (migration missing)' : !p ? 'none' : `${p.snoozedUntil ? `snoozed until ${p.snoozedUntil.slice(0, 10)} · ` : ''}${p.reason === 'term3_now' ? `Term 3 now (${p.academicYear}, Gr ${p.grade}); Term 4 reminder on ${p.closingDay}` : `Term 4 required (${p.academicYear}, Gr ${p.grade})`}`,
      reportPromptRaw: p,
      banner: !!(ready && p && !p.snoozedUntil),
      rollover: rollover ? { year: rollover.year, step: rollover.step, question: `Did you pass to Grade ${rollover.fromGrade + 1}?`, fromGrade: rollover.fromGrade, toGrade: rollover.toGrade } : null,
      subjects: this.subjectNames(),
      festive,
      matricStage: home.matric ? { stage: home.matric.stage, daysToResults: home.matric.daysToResults, examYear: home.matric.examYear } : null,
      appBarMatricStage: bar.matric?.stage ?? null,
      daily: {
        practisedToday: practisedToday(home.days, now), streak: home.streak, xp: home.xp, level: home.level.level, questionsToday: home.questionsToday,
        real: { streak: currentStreak(allDays, now), xp: realXp, level: levelFromXp(realXp).level, days: allDays.size, attempts: all.length },
      },
      weekly: { daysThisWeek: weekDays, progressDaysShown: progressShown },
    };
  }
}

const PROGRESS_START = 'const today = useToday();';
const PROGRESS_END = 'const accuracy = questionsAnswered';
const PROGRESS_RESULTS = ['today', 'days', 'month', 'week', 'lastWeek', 'questionsAnswered', 'accuracy'];

export function schoolYearState(now, grade) {
  const term = currentTerm(now);
  const h = holidayOn(now);
  const year = schoolYear(now);
  return {
    year: year?.year ?? null,
    term: term ? { term: term.term, week: term.week, weeks: term.weeks } : null,
    holiday: h ? (h.kind === 'public' ? `public: ${h.name}${h.observed ? ' (observed)' : ''}` : `${h.kind}: ${h.name}`) : null,
    examsDone: yearEndExamsDone(grade, now),
    schoolDay: isSchoolDay(now),
    closed: !!year && ISO(now) > year.learners_end,
  };
}

/**
 * The term /upload starts on (components/DocumentUploader.tsx): its initial state, then its two
 * effects (matric stage, then the asked report), evaluated from the source with the effects run in
 * order as React does on mount.
 */
export function uploaderDefault({ matric = null, asked = null } = {}) {
  const box = { term: null };
  const useState = (init) => { box.term = typeof init === 'function' ? init() : init; return [box.term, (v) => { box.term = v; }]; };
  evaluate('components/DocumentUploader.tsx', 'const [term, setTerm] = useState(', '}, [asked, matric]);', {
    useState, useRef: (v) => ({ current: v }), useEffect: (fn) => { fn(); }, defaultUploadTerm, matric, asked, NSC_RESULTS_TERM: 'NSC results',
  }, []);
  return box.term;
}
