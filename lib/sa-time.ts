/**
 * South African time for server code. The school calendar helpers read a Date's local fields
 * (getFullYear, getDate, getDay …), and Vercel functions run in UTC, so between 00:00 and 02:00 SAST
 * the server would still be on the previous day. Pure: only Intl, so node --test can load it.
 */
export const SA_TIME_ZONE = 'Africa/Johannesburg';

const parts = new Intl.DateTimeFormat('en-CA', {
  timeZone: SA_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

/**
 * The South African wall-clock time of an instant, as a Date whose local fields read that time in
 * any server time zone. For calendar logic only (which day, term or week it is); compare instants
 * such as snooze ends with the real Date.
 */
export function saWallClock(now = new Date()): Date {
  const p = Object.fromEntries(parts.formatToParts(now).map((x) => [x.type, Number(x.value)]));
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, now.getMilliseconds());
}

/** Today's date in South Africa as YYYY-MM-DD. */
export function saToday(now = new Date()): string {
  const d = saWallClock(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
