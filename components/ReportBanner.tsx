'use client';

import { useEffect, useState } from 'react';
import AppIcon from '@/components/AppIcon';
import { Button } from '@/components/ui';
import { formatShortDay } from '@/lib/school-calendar';
import type { ReportPrompt } from '@/lib/school-progress';

/** The report prompt on the home page: strong, never a block (decision 0039). */
export function ReportBannerView({ prompt, busy = false, error = '', onSnooze }: { prompt: ReportPrompt; busy?: boolean; error?: string; onSnooze: () => void }) {
  const closing = formatShortDay(prompt.closingDay);
  const title = prompt.term === 3 ? 'Add your Term 3 report' : `Add your ${prompt.academicYear} Term 4 report`;
  const body = prompt.term === 3
    ? `Fundza uses it as your starting point. School closes on ${closing}: upload your Term 4 report then too.`
    : `Your Grade ${prompt.grade} year-end report shows Fundza where you are, so your plan starts in the right place.`;
  return (
    <section className="fd-year-banner" aria-labelledby="report-banner-title">
      <span className="fd-year-banner-icon" aria-hidden="true"><AppIcon name="upload" size={20} /></span>
      <div className="fd-year-banner-text">
        <h2 id="report-banner-title">{title}</h2>
        <p>{body}{prompt.verified ? '' : ' (School dates are provisional.)'}</p>
        {error && <p className="fd-year-banner-error" role="alert">{error}</p>}
      </div>
      <div className="fd-year-banner-actions">
        <Button href="/upload" size="sm">Upload Term {prompt.term} report</Button>
        <Button variant="ghost" size="sm" onClick={onSnooze} disabled={busy}>{busy ? 'Saving…' : "I don't have it yet"}</Button>
      </div>
    </section>
  );
}

export default function ReportBanner() {
  const [prompt, setPrompt] = useState<ReportPrompt | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void fetch('/api/report-prompt', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((d) => setPrompt(d?.prompt ?? null)).catch(() => {});
  }, []);

  if (!prompt || prompt.snoozedUntil) return null;

  const snooze = async () => {
    setBusy(true);
    setError('');
    const res = await fetch('/api/report-prompt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ academicYear: prompt.academicYear, term: prompt.term, reason: 'not_received' }) }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setBusy(false);
    if (!res?.ok) { setError(data?.error || 'Could not save that. Try again.'); return; }
    setPrompt(data.prompt);
  };
  return <ReportBannerView prompt={prompt} busy={busy} error={error} onSnooze={() => void snooze()} />;
}
