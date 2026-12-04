/**
 * Moving through the school year for Grades 10 and 11 (decision 0039): the grade rollover with
 * subject review, the Term 3 / Term 4 report prompt and the festive "Get ready for Grade N+1" plan.
 *
 * Everything here is pure: callers pass the calendar mirrors from lib/school-calendar.ts (or live
 * rows) and the learner's rows, so tests run it with fixed dates. Days are South African days
 * (lib/sa-time.ts). Only type imports besides that, so node --test can load this file directly.
 */
import type { AcademicYear, PublicHoliday, SchoolHoliday, Term } from './school-calendar';
import { saToday } from './sa-time.ts';

const DAY = 86_400_000;
const toDate = (iso: string) => new Date(`${iso}T00:00:00`);
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The latest school year that has started for learners (the year-end holidays belong to the year just ended). */
function yearOf(today: Date, years: AcademicYear[]): AcademicYear | null {
  const t = startOfDay(today).getTime();
  return [...years].sort((a, b) => b.year - a.year).find((y) => toDate(y.learners_start).getTime() <= t) ?? null;
}

/** Fewest subjects a learner may confirm; confirm_enrolment() enforces the same number on the server. */
export const MIN_SUBJECTS = 6;

export type Enrolment = { academic_year: number; grade: number; passed: boolean | null; confirmed_at: string | null };

export type RolloverPrompt = {
  /** The school year being confirmed. */
  year: number;
  /** The grade in the learner's latest confirmed year. */
  fromGrade: number;
  /** 'ask' shows "Did you pass to Grade N+1?"; 'subjects' resumes at the subject picker. */
  step: 'ask' | 'subjects';
  /** The grade they chose (subjects step only). */
  toGrade: number | null;
  passed: boolean | null;
  verified: boolean;
  /** A past school year with no enrolment (the learner did not sign in): answered alone, with no subject step. */
  missed: boolean;
};

/**
 * Whether to ask a Grade 10 or 11 learner "Did you pass to Grade N+1?": on or after the current
 * year's learners_start when their latest confirmed enrolment is for an earlier year. A learner with
 * no enrolment rows counts as enrolled in the year they joined. A row for this year that is not yet
 * confirmed means they answered but did not save subjects, so the picker resumes. Grade 12 keeps the
 * matric stages and is never asked.
 *
 * A school year with no sign-in at all still gets its row (0039: one row per learner per school
 * year): the oldest missed year is asked about first ("In 2026, did you pass to Grade 11?", saved by
 * answer_missed_year), then the next, then this year with its subject step. `askMissedYears: false`
 * (the RPC's migration not applied) asks for this year only, as before.
 */
export function rolloverPrompt({
  enrolments,
  currentGrade,
  joinedAt,
  today = new Date(),
  years,
  askMissedYears = true,
}: {
  enrolments: Enrolment[];
  currentGrade: number | null | undefined;
  joinedAt?: string | null;
  today?: Date;
  years: AcademicYear[];
  askMissedYears?: boolean;
}): RolloverPrompt | null {
  const year = yearOf(today, years);
  if (!year) return null;
  const confirmed = enrolments.filter((e) => e.confirmed_at).sort((a, b) => b.academic_year - a.academic_year);
  const latest = confirmed[0];
  if (latest && latest.academic_year >= year.year) return null;
  if (!latest) {
    // No history: someone who joined this school year set their grade for this year at sign-up.
    if (!joinedAt || saToday(new Date(joinedAt)) >= year.learners_start) return null;
  }
  const fromGrade = latest?.grade ?? currentGrade ?? null;
  if (fromGrade !== 10 && fromGrade !== 11) return null;
  const latestYear = latest?.academic_year ?? (joinedAt ? yearOf(new Date(joinedAt), years)?.year : undefined);
  const missed = askMissedYears && latestYear != null && latestYear < year.year - 1 ? years.find((y) => y.year === latestYear + 1) : undefined;
  if (missed) return { year: missed.year, fromGrade, step: 'ask', toGrade: null, passed: null, verified: missed.verified, missed: true };
  const pending = enrolments.find((e) => e.academic_year === year.year && !e.confirmed_at && e.passed !== null);
  return pending
    ? { year: year.year, fromGrade, step: 'subjects', toGrade: pending.grade, passed: pending.passed, verified: year.verified, missed: false }
    : { year: year.year, fromGrade, step: 'ask', toGrade: null, passed: null, verified: year.verified, missed: false };
}

/**
 * What to tell the learner when a rollover save fails. The database's own message is never shown: the
 * known refusals from answer_rollover() and confirm_enrolment() get a plain explanation, anything else
 * (network, server) a generic "try again". Callers log the raw error.
 */
export function rolloverErrorMessage(error: { message?: string | null } | null | undefined, step: 'ask' | 'subjects', toGrade?: number | null): string {
  const message = error?.message ?? '';
  if (/current (or next )?school year|next school year/i.test(message)) return 'The school year changed while this was open. Reload the page and try again.';
  if (/already confirmed/i.test(message)) return 'Your grade for this year is already saved. Reload the page to see it.';
  if (/at least \d+ subjects/i.test(message)) return `Choose at least ${MIN_SUBJECTS} subjects.`;
  if (/not offered in grade/i.test(message)) return `One of these subjects isn't offered in Grade ${toGrade ?? 'this grade'}. Untick it and try again.`;
  return step === 'ask' ? 'We could not save your answer. Try again.' : 'We could not save your subjects. Try again.';
}

/**
 * What the profile tells the learner when saving next year's grade fails. The database's own message is
 * never shown: confirm_enrolment()'s known refusals get a plain explanation, anything else a "try
 * again". Callers log the raw error.
 */
export function gradeYearErrorMessage(error: { message?: string | null } | null | undefined, year: number, grade?: number | null): string {
  const message = error?.message ?? '';
  const from = /does not follow from grade (\d+)/i.exec(message);
  if (from) return `For ${year}, choose Grade ${from[1]} or Grade ${Number(from[1]) + 1}.`;
  if (/from term 4|current or next school year|setup or in the profile/i.test(message)) return `You can't choose your grade for ${year} yet. Save it for this year instead.`;
  if (/at least \d+ subjects/i.test(message)) return `Choose at least ${MIN_SUBJECTS} subjects.`;
  if (/not offered in grade/i.test(message)) return `One of these subjects isn't offered in Grade ${grade ?? 'that grade'}. Untick it and try again.`;
  return `We couldn't save your grade for ${year}. Try again.`;
}

/** Subject names without grade labels, case, punctuation or "HL"/"FAL" abbreviations, for matching across grades. */
export function normaliseSubjectName(name: string) {
  return name
    .replace(/\bHL\b/gi, 'home language')
    .replace(/\bFAL\b/gi, 'first additional language')
    .replace(/\bSAL\b/gi, 'second additional language')
    .replace(/\bgrade\s*1[0-2]\b|\bgr\.?\s*1[0-2]\b/gi, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
}

/**
 * Last year's subjects mapped onto the new grade's catalogue by name (catalogue rows are per
 * grade, so ids differ). Returns the new-grade subject ids to preselect, plus compulsory subjects,
 * and the old subjects that have no match in the new grade.
 */
export function carryOverSubjects<P extends { id: string; name: string }, C extends { id: string; name: string; is_compulsory?: boolean | null }>(
  previous: P[],
  catalogue: C[],
): { selected: string[]; matches: Array<{ from: P; to: C }>; unmatched: P[] } {
  const byName = new Map(catalogue.map((c) => [normaliseSubjectName(c.name), c]));
  const matches: Array<{ from: P; to: C }> = [];
  const unmatched: P[] = [];
  for (const p of previous) {
    const to = byName.get(normaliseSubjectName(p.name));
    if (to) matches.push({ from: p, to });
    else unmatched.push(p);
  }
  const selected = new Set([...matches.map((m) => m.to.id), ...catalogue.filter((c) => c.is_compulsory).map((c) => c.id)]);
  return { selected: catalogue.filter((c) => selected.has(c.id)).map((c) => c.id), matches, unmatched };
}

/** Term 4 reports are often labelled as the final exam. */
export const isTerm4Label = (term: string | null | undefined) => /^term\s*4$|final/i.test(String(term || '').trim());
const termOf = (label: string | null | undefined): number | null => {
  if (isTerm4Label(label)) return 4;
  const m = /^term\s*([1-4])$/i.exec(String(label || '').trim());
  return m ? Number(m[1]) : null;
};

export type ReportUpload = { term: string | null; academic_year: number | null; created_at?: string | null };
export type ReportSnooze = { academic_year: number; term: number; snoozed_until: string };

export type ReportPrompt = {
  /** The school year the report belongs to. */
  academicYear: number;
  term: 3 | 4;
  /** The grade the learner was in that year. */
  grade: number;
  /** term3_now: Term 4 before closing day; term4_after_close: from closing day through Term 1 of the next year. */
  reason: 'term3_now' | 'term4_after_close';
  /** Closing day of that year: when to remind about the Term 4 report (term3_now only). */
  closingDay: string;
  snoozedUntil: string | null;
  /** The calendar dates behind the prompt are not yet checked against a gazette. */
  verified: boolean;
};

/**
 * The report a Grade 10 or 11 learner should be asked for on a day, or null. In Term 4 before
 * learners_end: the Term 3 report of this year. From learners_end through the end of Term 1 of the
 * next year: the Term 4 report of the year just ended, under the grade they were in then. Null once
 * that report is uploaded. A snooze is returned (not hidden) so callers can still default the uploader.
 */
export function reportPrompt({
  currentGrade,
  enrolments,
  uploads,
  snoozes = [],
  today = new Date(),
  now = today,
  years,
  terms,
}: {
  currentGrade: number | null | undefined;
  enrolments: Enrolment[];
  uploads: ReportUpload[];
  snoozes?: ReportSnooze[];
  /** The day (local fields; on the server pass saWallClock()). */
  today?: Date;
  /** The real instant, for snooze ends; defaults to `today`. */
  now?: Date;
  years: AcademicYear[];
  terms: Term[];
}): ReportPrompt | null {
  const year = yearOf(today, years);
  if (!year) return null;
  const t = startOfDay(today).getTime();
  const closing = toDate(year.learners_end).getTime();
  // A learner who signed up for next year's grade (no row for this year) was one grade below it.
  const gradeIn = (y: number) => {
    const row = enrolments.find((e) => e.academic_year === y);
    if (row) return row.grade;
    const next = enrolments.find((e) => e.academic_year === y + 1 && e.confirmed_at);
    return next ? (next.passed === false ? next.grade : next.grade - 1) : undefined;
  };

  let ask: { academicYear: number; term: 3 | 4; grade: number | null | undefined; closingDay: string; verified: boolean } | null = null;
  const term4 = terms.find((x) => x.year === year.year && x.term === 4);
  const term1 = terms.find((x) => x.year === year.year && x.term === 1);
  if (t >= closing) {
    ask = { academicYear: year.year, term: 4, grade: gradeIn(year.year) ?? currentGrade, closingDay: year.learners_end, verified: year.verified };
  } else if (term4 && t >= toDate(term4.start).getTime()) {
    ask = { academicYear: year.year, term: 3, grade: gradeIn(year.year) ?? currentGrade, closingDay: year.learners_end, verified: year.verified };
  } else if (term1 && t <= toDate(term1.end).getTime()) {
    const last = years.find((y) => y.year === year.year - 1);
    if (last) {
      // Before the rollover is confirmed the current grade is still last year's.
      const thisYear = enrolments.find((e) => e.academic_year === year.year && e.confirmed_at);
      const fallback = thisYear ? (thisYear.passed === false ? thisYear.grade : thisYear.grade - 1) : currentGrade;
      ask = { academicYear: last.year, term: 4, grade: gradeIn(last.year) ?? fallback, closingDay: last.learners_end, verified: last.verified };
    }
  }
  if (!ask || (ask.grade !== 10 && ask.grade !== 11)) return null;

  // A job without academic_year (none should remain after the migration's backfill) is filed by the
  // same rule as the backfill and /api/analyze: reportAcademicYear on its upload day.
  const uploaded = uploads.some((u) => {
    const y = u.academic_year ?? (u.created_at ? reportAcademicYear(u.term, new Date(u.created_at), years, terms) : null);
    return y === ask.academicYear && termOf(u.term) === ask.term;
  });
  if (uploaded) return null;

  const snooze = snoozes.find((s) => s.academic_year === ask.academicYear && s.term === ask.term && new Date(s.snoozed_until).getTime() > now.getTime());
  return {
    academicYear: ask.academicYear,
    term: ask.term,
    grade: ask.grade,
    reason: ask.term === 3 ? 'term3_now' : 'term4_after_close',
    closingDay: ask.closingDay,
    snoozedUntil: snooze?.snoozed_until ?? null,
    verified: ask.verified,
  };
}

export const REPORT_SNOOZE_DAYS = 3;

/** When "I don't have it yet" stops the banner until. */
export function snoozeUntil(now = new Date()) {
  return new Date(now.getTime() + REPORT_SNOOZE_DAYS * DAY);
}

/**
 * The school year a report belongs to when the uploader does not say: a Term 4 or final report
 * uploaded during Term 1 of a year (or the holidays before it) belongs to the year before.
 */
export function reportAcademicYear(term: string | null | undefined, today: Date, years: AcademicYear[], terms: Term[]) {
  const year = yearOf(today, years);
  const calendarYear = today.getFullYear();
  // Before the first seeded year: a Term 4 report sent in January to March is last year's (as the SQL backfill).
  if (!year) return isTerm4Label(term) && today.getMonth() <= 2 ? calendarYear - 1 : calendarYear;
  if (!isTerm4Label(term)) return year.year;
  const term1 = terms.find((x) => x.year === year.year && x.term === 1);
  return term1 && startOfDay(today).getTime() <= toDate(term1.end).getTime() ? year.year - 1 : year.year;
}

/**
 * Grade 10-11 promotion from a report's subject marks (National Policy on Promotion, Grades 10-11):
 * at least 40% in three subjects, one of them a Home Language, and at least 30% in three more.
 * Null when the report has fewer than six marks, so the plan keeps assuming a pass.
 */
export function reportShowsPass(subjects: Array<{ name: string; percentage: number | null | undefined }>): boolean | null {
  const marks = subjects.filter((s) => typeof s.percentage === 'number' && Number.isFinite(s.percentage)) as Array<{ name: string; percentage: number }>;
  if (marks.length < 6) return null;
  const home = marks.filter((s) => /home\s*language|\bHL\b/i.test(s.name));
  if (!home.some((s) => s.percentage >= 40)) return false;
  const sorted = [...marks].sort((a, b) => b.percentage - a.percentage);
  return sorted.filter((s) => s.percentage >= 40).length >= 3 && sorted.filter((s) => s.percentage >= 30).length >= 6;
}

/**
 * The learner's grade in a school year: that year's enrolment, else null when they are only enrolled
 * for a later year (signed up for next year's grade, so nothing to finish this year), else the current
 * grade. Null enrolments (before the migration) mean the current grade.
 */
export function gradeInSchoolYear(enrolments: Array<Pick<Enrolment, 'academic_year' | 'grade'>> | null, year: number | null | undefined, currentGrade: number | null | undefined): number | null {
  if (!enrolments || year == null) return currentGrade ?? null;
  const row = enrolments.find((e) => e.academic_year === year);
  if (row) return row.grade;
  return enrolments.some((e) => e.academic_year > year) ? null : currentGrade ?? null;
}

/** What the year's Term 4 report says against the promotion rule: never shown as an official result (0040). */
export type FestiveReportResult = 'pass' | 'below_pass' | 'unknown';

export function festiveReportResult(report: { term: string | null } | null, subjects: Array<{ name: string; percentage: number | null | undefined }>): FestiveReportResult {
  if (!report || !isTerm4Label(report.term)) return 'unknown';
  const pass = reportShowsPass(subjects);
  return pass === true ? 'pass' : pass === false ? 'below_pass' : 'unknown';
}

/**
 * The festive plan's note about passing, and its switch. Until a Term 4 report shows a pass the plan
 * assumes one and offers "repeating" (decision 0039). A report below the promotion rule says so,
 * without calling it a fail, and leads with the switch. A learner who chose "repeating" can always
 * switch back, even after a passing report. Null: nothing to say (a pass, not repeating).
 */
export function festiveStanding({ grade, repeating, result }: { grade: number; repeating: boolean; result: FestiveReportResult }): { message: string; action: string; primary: boolean } | null {
  if (repeating) return { message: `This plan is for repeating Grade ${grade}: your weakest Grade ${grade} topics first.`, action: `Plan for Grade ${grade + 1} instead`, primary: false };
  if (result === 'pass') return null;
  if (result === 'below_pass') {
    return {
      message: `Your Term 4 marks are below the Grade ${grade} promotion rule (40% in a Home Language and two more subjects, 30% in three more). This is not your official result: your school decides. If you are repeating Grade ${grade}, switch the plan.`,
      action: `I'm repeating Grade ${grade}`,
      primary: true,
    };
  }
  return { message: `This plan assumes you pass to Grade ${grade + 1}. Your Term 4 report will confirm it.`, action: `I'm repeating Grade ${grade}`, primary: false };
}

/**
 * When to offer the festive "Get ready for Grade N+1" plan: Grades 10 and 11, once their year-end
 * exams are done or during the year-end break. Returns the break the plan runs over.
 */
export function festiveBreak({
  grade,
  examsDone,
  today = new Date(),
  holidays,
}: {
  grade: number | null | undefined;
  examsDone: boolean;
  today?: Date;
  holidays: SchoolHoliday[];
}): SchoolHoliday | null {
  if (grade !== 10 && grade !== 11) return null;
  const t = startOfDay(today).getTime();
  const yearEnd = holidays
    .filter((h) => h.kind === 'term_break' && h.id.endsWith('year-end-break') && toDate(h.end_date).getTime() >= t)
    .sort((a, b) => a.start_date.localeCompare(b.start_date))[0];
  if (!yearEnd) return null;
  const inBreak = t >= toDate(yearEnd.start_date).getTime();
  return inBreak || examsDone ? yearEnd : null;
}

/**
 * Study days over a school-holiday break, from today (or the first holiday day if school is still
 * open) to the day before school starts. Public holidays (on their date and observed Monday) are
 * skipped unless the learner opts in.
 */
export function holidayStudyDays({
  holiday,
  today = new Date(),
  publicHolidays,
  includePublicHolidays = false,
}: {
  holiday: Pick<SchoolHoliday, 'start_date' | 'end_date'>;
  today?: Date;
  publicHolidays: PublicHoliday[];
  includePublicHolidays?: boolean;
}): string[] {
  const skip = new Set(includePublicHolidays ? [] : publicHolidays.flatMap((h) => [h.date, h.observed_date]));
  const start = new Date(Math.max(startOfDay(today).getTime(), toDate(holiday.start_date).getTime()));
  const end = toDate(holiday.end_date).getTime();
  const days: string[] = [];
  for (const d = start; d.getTime() <= end; d.setDate(d.getDate() + 1)) {
    const iso = isoDay(d);
    if (!skip.has(iso)) days.push(iso);
  }
  return days;
}

/** Spread sessions evenly over the available days (first session on the first day), in order. */
export function spreadSessions<T>(sessions: T[], days: string[]): Array<{ day: string; item: T }> {
  if (!sessions.length || !days.length) return [];
  if (sessions.length >= days.length) return sessions.map((item, i) => ({ day: days[Math.floor((i * days.length) / sessions.length)], item }));
  const step = days.length / sessions.length;
  return sessions.map((item, i) => ({ day: days[Math.floor(i * step)], item }));
}

export type PlanTopic = { id: string; name: string };
export type PlanSubject = {
  subject: string;
  /** Next grade's Term 1 topics (or this grade's weakest topics when repeating). Empty means topics coming soon. */
  topics: PlanTopic[];
};
export type PlanGap = { subject: string; percentage: number | null; topics: PlanTopic[] };
export type PlanSession = { kind: 'preview' | 'gap'; subject: string; topic: PlanTopic | null };

/**
 * The sessions of a festive plan: gaps from the latest report first (weakest subject first, one per
 * weak topic, or one subject-level session when no topic is known), then one per preview topic,
 * interleaved by subject so no subject waits until January.
 */
export function festiveSessions(preview: PlanSubject[], gaps: PlanGap[]): PlanSession[] {
  const gapSessions: PlanSession[] = [...gaps]
    .sort((a, b) => (a.percentage ?? 101) - (b.percentage ?? 101))
    .flatMap((g): PlanSession[] => (g.topics.length ? g.topics.map((topic) => ({ kind: 'gap', subject: g.subject, topic })) : [{ kind: 'gap', subject: g.subject, topic: null }]));
  const queues = preview.filter((p) => p.topics.length).map((p) => p.topics.map((topic) => ({ kind: 'preview' as const, subject: p.subject, topic })));
  const previewSessions: PlanSession[] = [];
  for (let i = 0; queues.some((q) => i < q.length); i++) for (const q of queues) if (i < q.length) previewSessions.push(q[i]);
  return [...gapSessions, ...previewSessions];
}

type Rows<T> = { data: T[] | null };

export type ReportPromptStateResult = {
  /** False until migration 20261203130000 is applied (or the reads failed): no banner, no alerts. */
  enabled: boolean;
  prompt: ReportPrompt | null;
  /** Report periods (year and term) already uploaded among the ones Fundza asks for. */
  uploaded: Array<{ academicYear: number; term: number }>;
  /** The last snooze of the current prompt that has run out, if any (so alerts can ask again). */
  expiredSnooze: string | null;
};

/**
 * The report prompt from the learner's rows. `schema` says whether the reads found the migration
 * (see schemaState in lib/schema-guard.ts); without it, or after a failed read, nothing is asked.
 */
export function reportPromptState(
  rows: { enrolments: Rows<Enrolment>; jobs: Rows<ReportUpload>; snoozes: Rows<ReportSnooze> },
  { schema, currentGrade, today = new Date(), now = today, years, terms }: { schema: 'ready' | 'missing' | 'error'; currentGrade: number | null | undefined; today?: Date; now?: Date; years: AcademicYear[]; terms: Term[] },
): ReportPromptStateResult {
  if (schema !== 'ready') return { enabled: false, prompt: null, uploaded: [], expiredSnooze: null };
  const snoozes = rows.snoozes.data || [];
  const input = { currentGrade, enrolments: rows.enrolments.data || [], snoozes, today, now, years, terms };
  const prompt = reportPrompt({ ...input, uploads: rows.jobs.data || [] });
  // What would be asked if nothing were uploaded tells which uploaded periods to stop alerting about.
  const unfiltered = prompt ?? reportPrompt({ ...input, uploads: [] });
  const uploaded = !prompt && unfiltered ? [{ academicYear: unfiltered.academicYear, term: unfiltered.term }] : [];
  const expiredSnooze = prompt && !prompt.snoozedUntil
    ? snoozes.find((s) => s.academic_year === prompt.academicYear && s.term === prompt.term)?.snoozed_until ?? null
    : null;
  return { enabled: true, prompt, uploaded, expiredSnooze };
}

/**
 * The dedupe-key prefix of report alerts that should stay unread: the report asked for now, unless
 * it is snoozed. Every other report alert is out of date (uploaded, no longer asked for, or snoozed)
 * and is marked read. Null: keep none.
 */
export function openReportAlertPrefix(state: Pick<ReportPromptStateResult, 'prompt'>): string | null {
  const p = state.prompt;
  return p && !p.snoozedUntil ? `report:${p.academicYear}:t${p.term}` : null;
}
