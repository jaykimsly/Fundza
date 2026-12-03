'use client';

import { useEffect, useState } from 'react';
import { dayKey, msUntilNextDay } from '@/lib/quest';

/**
 * Today's date for a page that stays open: it moves on at local midnight, and when the tab is shown
 * or focused again (timers are delayed while a device sleeps). Keeps the same Date during a day, so
 * day-based values are not recalculated needlessly.
 */
export function useToday(): Date {
  const [today, setToday] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      const now = new Date();
      setToday((prev) => (dayKey(prev) === dayKey(now) ? prev : now));
      clearTimeout(timer);
      timer = setTimeout(check, msUntilNextDay(now));
    };
    const onShow = () => { if (document.visibilityState === 'visible') check(); };
    check();
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', onShow);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('focus', onShow);
    };
  }, []);
  return today;
}
