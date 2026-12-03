'use client';

import { useEffect, useState } from 'react';

type Status = 'available' | 'degraded' | 'offline';

const STATUS_POLL_MS = 5 * 60_000;

const STATUS_META: Record<Status, { label: string; color: string; shadow: string }> = {
  available: { label: 'Available', color: '#22c55e', shadow: '0 0 0 4px rgba(34,197,94,.13)' },
  degraded: { label: 'Limited', color: '#f59e0b', shadow: '0 0 0 4px rgba(245,158,11,.14)' },
  offline: { label: 'Offline', color: '#ef4444', shadow: '0 0 0 4px rgba(239,68,68,.13)' },
};

export default function ServiceStatusDot() {
  const [status, setStatus] = useState<Status>('degraded');

  useEffect(() => {
    let cancelled = false;
    let lastChecked = 0;

    const check = async () => {
      if (document.visibilityState !== 'visible') return;
      lastChecked = Date.now();
      try {
        const response = await fetch('/api/ai/health', { cache: 'no-store' });
        if (!response.ok) throw new Error(`Status request failed: ${response.status}`);
        const payload: unknown = await response.json();
        if (cancelled) return;
        const next = typeof payload === 'object' && payload !== null && 'status' in payload ? (payload.status as Status) : 'offline';
        setStatus(next === 'available' || next === 'degraded' || next === 'offline' ? next : 'offline');
      } catch {
        if (!cancelled) setStatus('offline');
      }
    };

    // The status changes slowly, so check every few minutes and only while the tab is open.
    const onVisible = () => {
      if (Date.now() - lastChecked >= STATUS_POLL_MS) void check();
    };

    void check();
    const interval = window.setInterval(check, STATUS_POLL_MS);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const meta = STATUS_META[status];
  return (
    <span
      title={meta.label}
      aria-label={meta.label}
      role="status"
      style={{
        display: 'inline-block',
        width: '10px',
        height: '10px',
        flex: '0 0 10px',
        borderRadius: '999px',
        background: meta.color,
        boxShadow: meta.shadow,
      }}
    />
  );
}
