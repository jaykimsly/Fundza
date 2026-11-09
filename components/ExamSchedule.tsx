'use client';

import { useEffect, useState } from 'react';
import AppIcon from '@/components/AppIcon';
import { EmptyState, Panel } from '@/components/ui';
import { formatRange } from '@/lib/school-calendar';
import type { ExamDates } from '@/lib/exam-dates';

const DAY = 86_400_000;
const startOfToday = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const paperDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short' });

/** Exams tab: the only place that shows upcoming assessment windows and the learner's exam papers. */
export default function ExamSchedule() {
  const [data, setData] = useState<ExamDates | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/exam-dates', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: ExamDates) => { if (active) setData(d); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);

  if (failed) return <Panel eyebrow="Coming up" title="What's coming"><EmptyState icon="calendar" title="Exam dates are unavailable">Please try again in a moment.</EmptyState></Panel>;
  if (!data) return <Panel eyebrow="Coming up" title="What's coming"><p className="fd-field-hint">Loading your exam dates…</p></Panel>;

  const windows = data.windows.slice(0, 5);
  const myPapers = data.papers.filter((p) => p.mine);
  const today = startOfToday();

  return (
    <div className="fd-exam-schedule">
      <Panel eyebrow="Coming up" title="What's coming">
        {windows.length ? (
          <div className="fd-boss-list">
            {windows.map((w, i) => (
              <div key={w.id} className={`fd-boss${w.status === 'live' ? ' is-live' : i > 0 ? ' is-later' : ''}`}>
                <span className="fd-boss-icon" aria-hidden="true"><AppIcon name="sword" size={18} /></span>
                <span><span className="fd-boss-name">{w.name}</span><span className="fd-boss-date">{formatRange(w.start_date, w.end_date)}{w.verified ? '' : ' · provisional'}</span></span>
                <span className="fd-boss-count">{w.days}<small>{w.status === 'live' ? 'days left' : 'days to go'}</small></span>
              </div>
            ))}
          </div>
        ) : <EmptyState icon="calendar" title="No assessments scheduled">New dates appear here once the calendar is published.</EmptyState>}
      </Panel>

      <Panel eyebrow="Your timetable" title="Your exam papers">
        {myPapers.length ? (
          <div className="fd-boss-list">
            {myPapers.slice(0, 12).map((p) => (
              <div key={p.id} className="fd-boss is-later">
                <span className="fd-boss-icon" aria-hidden="true"><AppIcon name="exam" size={18} /></span>
                <span><span className="fd-boss-name">{p.subject_name} · {p.paper}</span><span className="fd-boss-date">{paperDate(p.exam_date)} · {p.start_time.slice(0, 5)} · {p.duration_minutes} min</span></span>
                <span className="fd-boss-count">{Math.max(0, Math.ceil((new Date(`${p.exam_date}T00:00:00`).getTime() - today) / DAY))}<small>days</small></span>
              </div>
            ))}
          </div>
        ) : <EmptyState icon="calendar" title="No papers listed yet">Your papers will show here once the exam timetable for your subjects is loaded.</EmptyState>}
      </Panel>
    </div>
  );
}
