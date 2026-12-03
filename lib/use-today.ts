'use client';

import { useEffect, useState } from 'react';
import { msUntilNextSaDay, saDay } from '@/lib/sa-date';

/**
 * The current time, refreshed when the South African day changes: at midnight, and when the tab
 * becomes visible again (timers stop while a phone sleeps). A page left open past midnight then shows
 * the new day's "practised today", "Today" and calendar line instead of yesterday's.
 */
export function useToday(): Date {
  const [today, setToday] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setToday((prev) => (saDay(prev) === saDay() ? prev : new Date()));
    const timer = setTimeout(refresh, msUntilNextSaDay(today) + 1000);
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [today]);
  return today;
}
