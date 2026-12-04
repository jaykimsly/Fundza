'use client';

import { useEffect, useState } from 'react';
import { Button, FormError } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { ACADEMIC_YEARS } from '@/lib/school-calendar';
import { isMissingSchema } from '@/lib/schema-guard';
import { MIN_SUBJECTS, carryOverSubjects, festiveReportResult, isTerm4Label, rolloverErrorMessage, rolloverPrompt, rolloverReportNote, type Enrolment, type RolloverPrompt } from '@/lib/school-progress';

export type RolloverSubject = { subject_id: string; name: string; is_compulsory: boolean; selected: boolean; carried: boolean; current: number; target: number };

/**
 * "Did you pass to Grade N+1?" then the subject picker for the new grade with last year's subjects
 * preselected (decision 0039). Pure view; RolloverDialog loads and saves.
 */
export function RolloverDialogView({
  prompt, subjects, reportNote = null, busy = false, error = '', onAnswer, onToggle, onSave, onBack,
}: {
  prompt: RolloverPrompt;
  subjects: RolloverSubject[];
  /** Last year's Term 4 report is below the promotion rule (rolloverReportNote); the learner still chooses. */
  reportNote?: string | null;
  busy?: boolean;
  error?: string;
  onAnswer: (passed: boolean) => void;
  onToggle: (subjectId: string) => void;
  onSave: () => void;
  onBack: () => void;
}) {
  const n = prompt.fromGrade;
  const selected = subjects.filter((s) => s.selected).length;
  return (
    <div className="fd-crop-backdrop">
      <section className="fd-crop-modal fd-year-dialog" role="dialog" aria-modal="true" aria-labelledby="rollover-title">
        <p className="fd-section-label">{prompt.missed ? 'Missed school year' : 'New school year'} · {prompt.year}{prompt.verified ? '' : ' (provisional dates)'}</p>
        {prompt.step === 'ask' && prompt.missed ? (
          <>
            <h2 id="rollover-title">In {prompt.year}, did you pass to Grade {n + 1}?</h2>
            <p className="fd-year-dialog-lead">Fundza has no record of {prompt.year}. In {prompt.year - 1} you were in Grade {n}. Then we&apos;ll ask about this year.</p>
            <FormError>{error}</FormError>
            <div className="fd-year-dialog-choices">
              <Button block onClick={() => onAnswer(true)} disabled={busy}>Yes, Grade {n + 1} in {prompt.year}</Button>
              <Button block variant="secondary" onClick={() => onAnswer(false)} disabled={busy}>I repeated Grade {n} in {prompt.year}</Button>
            </div>
          </>
        ) : prompt.step === 'ask' ? (
          <>
            <h2 id="rollover-title">Did you pass to Grade {n + 1}?</h2>
            <p className="fd-year-dialog-lead">Last year you were in Grade {n}. Tell Fundza where you are now so your subjects, topics and exams match.</p>
            {reportNote && <div className="fd-callout fd-year-dialog-note" role="note"><p>{reportNote}</p></div>}
            <FormError>{error}</FormError>
            <div className="fd-year-dialog-choices">
              <Button block onClick={() => onAnswer(true)} disabled={busy}>Yes, I&apos;m in Grade {n + 1}</Button>
              <Button block variant="secondary" onClick={() => onAnswer(false)} disabled={busy}>I&apos;m repeating Grade {n}</Button>
            </div>
          </>
        ) : (
          <>
            <h2 id="rollover-title">Your Grade {prompt.toGrade} subjects</h2>
            <p className="fd-year-dialog-lead">We ticked last year&apos;s subjects. Keep them or change them, then save. Choose at least {MIN_SUBJECTS}.</p>
            <ul className="fd-year-subjects">
              {subjects.map((s) => (
                <li key={s.subject_id}>
                  <label className={`fd-year-subject${s.selected ? ' is-selected' : ''}`}>
                    <input type="checkbox" checked={s.selected} onChange={() => onToggle(s.subject_id)} />
                    <span>{s.name}{s.is_compulsory && <small> · Compulsory</small>}{s.carried && <small> · last year</small>}</span>
                  </label>
                </li>
              ))}
            </ul>
            <p className="fd-year-dialog-count">{selected} selected</p>
            <FormError>{error}</FormError>
            <div className="fd-year-dialog-actions">
              <Button variant="ghost" onClick={onBack} disabled={busy}>Change answer</Button>
              <Button onClick={onSave} disabled={busy || selected < MIN_SUBJECTS}>{busy ? 'Saving…' : 'Save subjects'}</Button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

/** Mounted on the home page: shows itself only when rolloverPrompt says so, and resumes where the learner left off. */
export default function RolloverDialog({ student, onDone }: { student: { id: string; grade: number | null; created_at: string | null }; onDone: () => void }) {
  const [prompt, setPrompt] = useState<RolloverPrompt | null>(null);
  const [subjects, setSubjects] = useState<RolloverSubject[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reloads, setReloads] = useState(0);
  // Without answer_missed_year (migration 20261203170000 not applied) only this year is asked, as before.
  const [askMissedYears, setAskMissedYears] = useState(true);
  // The note for one question (year and grade), so an old answer never shows on another question.
  const [reportNote, setReportNote] = useState<{ key: string; note: string | null } | null>(null);

  useEffect(() => {
    const load = async () => {
      const { data, error: loadError } = await supabase.from('enrolments').select('academic_year, grade, passed, confirmed_at').eq('student_id', student.id);
      // Without enrolment rows to compare against never ask: before migration 20261203130000 the
      // table is missing, and any other read error is logged.
      if (loadError) { if (!isMissingSchema(loadError)) console.error('Enrolments read failed', loadError); return; }
      setPrompt(rolloverPrompt({ enrolments: (data || []) as Enrolment[], currentGrade: student.grade, joinedAt: student.created_at, years: ACADEMIC_YEARS, askMissedYears }));
    };
    void load();
  }, [student.id, student.grade, student.created_at, askMissedYears, reloads]);

  // "Did you pass?": last year's Term 4 report against the promotion rule, as on the festive plan (Q3).
  const askYear = prompt?.step === 'ask' && !prompt.missed ? prompt.year - 1 : null;
  const askGrade = prompt?.fromGrade ?? null;
  const askKey = askYear != null && askGrade != null ? `${askYear}:${askGrade}` : null;
  useEffect(() => {
    if (askYear == null || askGrade == null || !askKey) return;
    let cancelled = false;
    const load = async () => {
      const { data } = await supabase.from('analysis_jobs').select('term, academic_year, result, created_at').eq('student_id', student.id).eq('status', 'completed').eq('academic_year', askYear).order('created_at', { ascending: false }).limit(20);
      const report = ((data || []) as Array<{ term: string | null; result: { subjects?: Array<{ name?: string; normalized_subject_name?: string | null; percentage?: number | null }> } | null }>).find((j) => isTerm4Label(j.term)) ?? null;
      const marks = (report?.result?.subjects || []).map((x) => ({ name: String(x.normalized_subject_name || x.name || ''), percentage: typeof x.percentage === 'number' ? x.percentage : null }));
      if (!cancelled) setReportNote({ key: askKey, note: rolloverReportNote({ grade: askGrade, result: festiveReportResult(report, marks) }) });
    };
    void load();
    return () => { cancelled = true; };
  }, [askKey, askYear, askGrade, student.id]);

  // Subject step: the new grade's catalogue with last year's subjects (matched by name) preselected.
  useEffect(() => {
    if (prompt?.step !== 'subjects' || !prompt.toGrade) return;
    const load = async () => {
      const { data: gradeRow } = await supabase.from('grades').select('id').eq('grade_number', prompt.toGrade).maybeSingle();
      if (!gradeRow) { setError('We could not load the subjects for that grade.'); return; }
      const [{ data: catalogue }, { data: mine }] = await Promise.all([
        supabase.from('subjects_catalog').select('id, name, is_compulsory').eq('grade_id', gradeRow.id).eq('curriculum', 'CAPS').order('is_compulsory', { ascending: false }).order('name'),
        supabase.from('student_subjects').select('subject_id, current_percentage, target_percentage, subjects_catalog(name)').eq('student_id', student.id),
      ]);
      const previous = (mine || []).map((r) => ({ id: r.subject_id as string, name: (r.subjects_catalog as unknown as { name: string } | null)?.name || '', current: Number(r.current_percentage || 0), target: Number(r.target_percentage || 60) })).filter((r) => r.name);
      const rows = (catalogue || []) as Array<{ id: string; name: string; is_compulsory: boolean | null }>;
      const carry = carryOverSubjects(previous, rows);
      setSubjects(rows.map((c) => {
        const from = carry.matches.find((m) => m.to.id === c.id)?.from;
        // Last year's mark in the same subject is the starting point for the new year.
        return { subject_id: c.id, name: c.name, is_compulsory: !!c.is_compulsory, selected: carry.selected.includes(c.id), carried: !!from, current: from?.current ?? 0, target: from?.target ?? 60 };
      }));
    };
    void load();
  }, [prompt?.step, prompt?.toGrade, student.id]);

  if (!prompt) return null;

  const answer = async (passed: boolean) => {
    setBusy(true); setError('');
    const grade = passed ? prompt.fromGrade + 1 : prompt.fromGrade;
    if (prompt.missed) {
      // A missed year is saved confirmed on its own (no subject step); then the next year is asked.
      const { error: missedError } = await supabase.rpc('answer_missed_year', { p_year: prompt.year, p_grade: grade, p_passed: passed });
      setBusy(false);
      if (isMissingSchema(missedError)) { setAskMissedYears(false); return; }
      if (missedError) { console.error('Missed year answer failed', missedError); setError(rolloverErrorMessage(missedError, 'ask')); return; }
      setReloads((n) => n + 1);
      return;
    }
    // Saved unconfirmed so the picker resumes if the learner leaves before saving subjects. Learners
    // cannot write enrolments directly; answer_rollover checks the year and that the grade follows.
    const { error: saveError } = await supabase.rpc('answer_rollover', { p_year: prompt.year, p_grade: grade, p_passed: passed });
    setBusy(false);
    if (saveError) { console.error('Rollover answer failed', saveError); setError(rolloverErrorMessage(saveError, 'ask')); return; }
    setPrompt({ ...prompt, step: 'subjects', toGrade: grade, passed });
  };

  const save = async () => {
    const chosen = subjects.filter((s) => s.selected);
    if (chosen.length < MIN_SUBJECTS) { setError(`Choose at least ${MIN_SUBJECTS} subjects.`); return; }
    setBusy(true); setError('');
    const { error: saveError } = await supabase.rpc('confirm_enrolment', {
      p_year: prompt.year, p_grade: prompt.toGrade, p_passed: prompt.passed, p_source: 'rollover',
      p_subjects: chosen.map((s) => ({ subject_id: s.subject_id, current_percentage: s.current, target_percentage: s.target })),
    });
    setBusy(false);
    // confirm_enrolment comes with the migration; if it is missing, close quietly.
    if (isMissingSchema(saveError)) { setPrompt(null); return; }
    if (saveError) { console.error('Rollover subjects failed', saveError); setError(rolloverErrorMessage(saveError, 'subjects', prompt.toGrade)); return; }
    setPrompt(null);
    onDone();
  };

  // "Change answer" removes the saved answer, so a reload asks the question again instead of resuming.
  const back = async () => {
    setBusy(true); setError('');
    const { error: backError } = await supabase.rpc('withdraw_rollover_answer', { p_year: prompt.year });
    setBusy(false);
    // Before migration 20261203160000 the answer stays saved, as it did before; the question still shows now.
    if (backError && !isMissingSchema(backError)) { console.error('Rollover change answer failed', backError); setError(rolloverErrorMessage(backError, 'ask')); return; }
    setPrompt({ ...prompt, step: 'ask', toGrade: null, passed: null });
  };

  return (
    <RolloverDialogView
      prompt={prompt}
      subjects={subjects}
      reportNote={reportNote?.key === askKey ? reportNote.note : null}
      busy={busy}
      error={error}
      onAnswer={(passed) => void answer(passed)}
      onToggle={(id) => setSubjects((prev) => prev.map((s) => (s.subject_id === id ? { ...s, selected: !s.selected } : s)))}
      onSave={() => void save()}
      onBack={() => void back()}
    />
  );
}
