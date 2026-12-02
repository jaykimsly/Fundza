'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import AppIcon from '@/components/AppIcon';

type Alert = { id: string; kind: string; title: string; body: string; link: string | null; due_at: string | null; read_at: string | null };

const KIND_ICON = { exam_soon: 'exam', rewrite_exam: 'sword', rewrite_registration: 'calendar', window_start: 'bolt' } as const;

/** Top-bar bell: exam-soon, rewrite and calendar alerts from /api/alerts. */
export default function AlertsMenu() {
  const [open, setOpen] = useState(false);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [unread, setUnread] = useState(0);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/alerts', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      setAlerts(data.alerts || []);
      setUnread(data.unread || 0);
    } catch { /* offline: keep what we have */ }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch, then refresh every 15 minutes
    void load();
    const timer = window.setInterval(load, 15 * 60_000);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const markAllRead = async () => {
    await fetch('/api/alerts', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ all: true }) });
    setAlerts((prev) => prev.map((a) => ({ ...a, read_at: a.read_at || new Date().toISOString() })));
    setUnread(0);
  };

  return (
    <div className="fd-theme-menu">
      <button type="button" className="fd-icon-button fd-bell" aria-label={unread ? `Alerts, ${unread} unread` : 'Alerts'} title="Alerts" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <AppIcon name="bell" size={18} />
        {unread > 0 && <span className="fd-bell-count" aria-hidden="true">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <>
          <div className="fd-theme-backdrop" onClick={() => setOpen(false)} />
          <div className="fd-theme-popover fd-alerts-popover" role="dialog" aria-label="Alerts">
            <div className="fd-alerts-head">
              <h2>Alerts</h2>
              {unread > 0 && <button type="button" className="fd-link-button" onClick={markAllRead}>Mark all read</button>}
            </div>
            {alerts.length === 0 ? (
              <p>No alerts right now. Exam reminders and rewrite dates will show up here.</p>
            ) : (
              <ul className="fd-alert-list">
                {alerts.map((a) => (
                  <li key={a.id} className={`fd-alert${a.read_at ? '' : ' is-unread'}`}>
                    <span className="fd-alert-icon" aria-hidden="true"><AppIcon name={KIND_ICON[a.kind as keyof typeof KIND_ICON] || 'bell'} size={16} /></span>
                    <span>
                      {a.link ? <Link href={a.link} onClick={() => setOpen(false)}><strong>{a.title}</strong></Link> : <strong>{a.title}</strong>}
                      <small>{a.body}</small>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}
