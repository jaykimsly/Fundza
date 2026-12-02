'use client';

import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, EmptyState, FormError, Panel, SelectField } from '@/components/ui';

type Rewrite = { id: string; subject_id: string; reason: string; status: string; subjects_catalog: { name: string } | null; assessment_windows: { name: string; start_date: string } | null };
type Window = { id: string; name: string; start_date: string; end_date: string; verified: boolean };

const REASON_LABEL: Record<string, string> = { failed: 'Did not pass', improve_mark: 'Improve my mark', missed: 'Missed the exam' };

/** Subjects the learner will rewrite (May/June supplementary). Drives rewrite alerts. */
export default function RewritesPanel() {
  const [rewrites, setRewrites] = useState<Rewrite[]>([]);
  const [windows, setWindows] = useState<Window[]>([]);
  const [subjects, setSubjects] = useState<{ id: string; name: string }[]>([]);
  const [subjectId, setSubjectId] = useState('');
  const [reason, setReason] = useState('failed');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/rewrites', { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    setRewrites(data.rewrites || []);
    setWindows(data.windows || []);
    setSubjects((data.subjects || []).filter((s: { name: string }) => s.name !== 'Life Orientation'));
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load from the API
    void load();
  }, [load]);

  const add = async () => {
    if (!subjectId) { setError('Choose the subject you will rewrite.'); return; }
    setBusy(true); setError('');
    const res = await fetch('/api/rewrites', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subjectId, reason }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(data.error || 'Could not save the rewrite.'); return; }
    setSubjectId('');
    void load();
  };

  const remove = async (id: string) => {
    await fetch(`/api/rewrites?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    void load();
  };

  const next = windows[0];
  return (
    <Panel eyebrow="Rewrites" title="Subjects you will rewrite">
      <p className="fd-muted-text">
        {next
          ? `Rewrites are written in the ${next.name} (${new Date(`${next.start_date}T00:00:00`).toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' })}${next.verified ? '' : ', provisional dates'}). Add a subject and Fundza will remind you to register and alert you before each paper.`
          : 'No rewrite session is scheduled yet. Add a subject and Fundza will alert you when dates are published.'}
      </p>
      {rewrites.length ? (
        <div className="fd-account-rows" style={{ marginBottom: '1rem' }}>
          {rewrites.map((r) => (
            <div key={r.id} className="fd-account-row">
              <span>{r.subjects_catalog?.name}<small style={{ display: 'block', color: 'var(--fd-text-subtle)', fontWeight: 600 }}>{REASON_LABEL[r.reason] || r.reason}</small></span>
              <span style={{ display: 'flex', gap: '.4rem', alignItems: 'center' }}>
                <Badge tone={r.status === 'registered' ? 'success' : 'warning'}>{r.status === 'registered' ? 'Registered' : 'Not registered yet'}</Badge>
                <Button variant="ghost" size="sm" onClick={() => remove(r.id)}>Remove</Button>
              </span>
            </div>
          ))}
        </div>
      ) : <EmptyState icon="calendar" title="No rewrites">If you need to rewrite a subject, add it here.</EmptyState>}
      <div className="fd-form-two" style={{ marginTop: '1rem' }}>
        <SelectField id="rewrite-subject" label="Subject" value={subjectId} onChange={(e) => { setSubjectId(e.target.value); setError(''); }}>
          <option value="">Choose a subject</option>
          {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </SelectField>
        <SelectField id="rewrite-reason" label="Why" value={reason} onChange={(e) => setReason(e.target.value)}>
          <option value="failed">Did not pass</option>
          <option value="improve_mark">Improve my mark</option>
          <option value="missed">Missed the exam</option>
        </SelectField>
      </div>
      <FormError>{error}</FormError>
      <div className="fd-form-actions"><Button onClick={add} disabled={busy}>{busy ? 'Saving…' : 'Add rewrite'}</Button></div>
    </Panel>
  );
}
