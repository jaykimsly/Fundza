/**
 * A settable clock. The app reads "now" through `new Date()` and `Date.now()` in many places (route
 * handlers, snoozeUntil, the home page's `today`), so the simulator replaces the global Date with a
 * subclass whose no-argument form returns the simulated time. Everything else is the real Date.
 */
const RealDate = globalThis.Date;
let now = RealDate.now();

class SimDate extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(now);
    else super(...args);
  }
  static now() { return now; }
}

globalThis.Date = SimDate;

/** Set the clock to a local (SAST unless TZ says otherwise) time, e.g. '2026-12-03T20:00'. */
export function setNow(when) {
  now = typeof when === 'number' ? when : new RealDate(when).getTime();
  return new SimDate(now);
}

export const nowDate = () => new SimDate(now);
export { RealDate };
