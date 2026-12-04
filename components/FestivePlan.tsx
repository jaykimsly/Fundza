'use client';

import AppIcon from '@/components/AppIcon';
import { Button } from '@/components/ui';
import type { FestivePlan } from '@/lib/festive-plan';
import { formatDay, formatShortDay } from '@/lib/school-calendar';
import { festiveStanding } from '@/lib/school-progress';

/**
 * Home-page card for the festive plan (Grades 10-11 after year-end exams or in the year-end break).
 * Follows the learner's "repeating" switch from the plan page.
 */
export function FestiveCard({ grade, breakEnd, repeating = false }: { grade: number; breakEnd: string; repeating?: boolean }) {
  return (
    <section className="fd-year-banner fd-year-banner-festive" aria-labelledby="festive-card-title">
      <span className="fd-year-banner-icon" aria-hidden="true"><AppIcon name="sun" size={20} /></span>
      <div className="fd-year-banner-text">
        <h2 id="festive-card-title">{repeating ? `Your Grade ${grade} catch-up plan` : `Get ready for Grade ${grade + 1}`}</h2>
        <p>{repeating
          ? `A short holiday plan: your weakest Grade ${grade} topics and the gaps from your report, spread over the holidays until ${formatShortDay(breakEnd)}.`
          : `A short holiday plan: next year's Term 1 topics and the gaps from your report, spread over the holidays until ${formatShortDay(breakEnd)}.`}</p>
      </div>
      <div className="fd-year-banner-actions">
        <Button href="/get-ready" size="sm">See my holiday plan</Button>
      </div>
    </section>
  );
}

export function FestivePlanView({
  plan, onRepeating, onPublicHolidays,
}: {
  plan: FestivePlan;
  onRepeating: (repeating: boolean) => void;
  onPublicHolidays: (include: boolean) => void;
}) {
  const ready = plan.subjects.filter((s) => s.topics.length);
  const empty = plan.subjects.filter((s) => !s.topics.length);
  const standing = festiveStanding({ grade: plan.grade, repeating: plan.repeating, result: plan.reportResult });
  return (
    <div className="fd-festive">
      {standing && (
        <div className="fd-callout fd-festive-assume">
          <p>{standing.message}</p>
          <Button variant={standing.primary ? 'primary' : 'secondary'} size="sm" onClick={() => onRepeating(!plan.repeating)}>{standing.action}</Button>
        </div>
      )}

      {plan.gaps.length > 0 && (
        <section className="fd-card fd-festive-section" aria-labelledby="festive-gaps">
          <h2 id="festive-gaps">Close these gaps first</h2>
          <p className="fd-festive-note">From your {plan.report ? `${plan.report.term} ${plan.report.academicYear}` : 'latest'} report: subjects under 50%.</p>
          <ul className="fd-festive-list">
            {plan.gaps.map((g) => (
              <li key={g.subject}>
                <strong>{g.subject}</strong>{g.percentage !== null && <span className="fd-festive-mark">{Math.round(g.percentage)}%</span>}
                <span>{g.topics.length ? g.topics.map((t) => t.name).join(' · ') : 'Practise this subject to find your weakest topics.'}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="fd-card fd-festive-section" aria-labelledby="festive-preview">
        <h2 id="festive-preview">{plan.repeating ? `Your weakest Grade ${plan.grade} topics` : `Grade ${plan.targetGrade} Term 1 preview`}</h2>
        <ul className="fd-festive-list">
          {ready.map((s) => (
            <li key={s.subject}><strong>{s.subject}</strong><span>{s.topics.map((t) => t.name).join(' · ')}</span></li>
          ))}
          {empty.map((s) => (
            <li key={s.subject} className="is-empty">
              <strong>{s.subject}</strong>
              <span>{plan.repeating ? 'Practise this subject to find your weakest topics.' : 'Topics coming soon.'}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="fd-card fd-festive-section" aria-labelledby="festive-days">
        <h2 id="festive-days">Your holiday sessions</h2>
        <p className="fd-festive-note">{plan.sessions.length} sessions over {plan.studyDays} holiday days until {formatDay(plan.breakEnd)}. {plan.includePublicHolidays ? 'Public holidays included.' : 'No sessions on public holidays.'}</p>
        <label className="fd-festive-toggle">
          <input type="checkbox" checked={plan.includePublicHolidays} onChange={(e) => onPublicHolidays(e.target.checked)} />
          <span>Also plan on public holidays (16, 25, 26 Dec and 1 Jan)</span>
        </label>
        {plan.sessions.length ? (
          <ol className="fd-festive-sessions">
            {plan.sessions.map((s, i) => (
              <li key={`${s.day}-${i}`}>
                <span className="fd-festive-day">{formatShortDay(s.day, { weekday: true })}</span>
                <span><strong>{s.item.subject}</strong>{s.item.topic ? ` · ${s.item.topic.name}` : ' · revise your report gaps'}{s.item.kind === 'gap' && <small> · gap</small>}</span>
              </li>
            ))}
          </ol>
        ) : <p className="fd-festive-note">No topics to plan yet. Upload your report or practise a few quizzes and the plan fills in.</p>}
      </section>
    </div>
  );
}
