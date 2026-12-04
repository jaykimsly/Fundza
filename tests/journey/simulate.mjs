/**
 * Day-by-day replay of a persona from FIRST_DAY to LAST_DAY. Each day: the persona's first sign-in
 * runs GET /api/alerts and shows the rollover dialog if it applies (answered per the persona's
 * script), then practice and scripted events happen in time order, and at 20:00 the state the app
 * would show is recorded (catalogue assumption A3).
 */
import { Learner } from './harness/learner.mjs';
import { FIRST_DAY, LAST_DAY, PERSONAS, dayKey } from './personas.mjs';

export function* days(from = FIRST_DAY, to = LAST_DAY) {
  for (let d = new Date(`${from}T12:00:00`); dayKey(d) <= to; d.setDate(d.getDate() + 1)) yield new Date(d);
}

const cache = new Map();

export async function simulate(persona, { from = FIRST_DAY, to = LAST_DAY, snapshotAt = '20:00' } = {}) {
  const learner = new Learner(persona.id);
  const rows = [];
  for (const d of days(from, to)) {
    const k = dayKey(d);
    const day = { visits: [], alertsCreated: [], actions: [] };
    if (persona.signUp.at.slice(0, 10) === k) {
      await learner.signUp(persona.signUp.at, persona.signUp);
      day.actions.push('sign-up');
    }
    if (learner.student) {
      if (persona.prefsReset?.[k]) learner.setFestivePrefs(persona.prefsReset[k]);
      const actions = [
        ...persona.practice(d, k).map((p) => ({ ...p, type: 'practice' })),
        ...(persona.script[k] || []),
      ].sort((a, b) => a.time.localeCompare(b.time));
      let signedIn = false;
      for (const a of actions) {
        const at = `${k}T${a.time}`;
        if (!signedIn) {
          // First sign-in of the day: AlertsMenu loads, the rollover dialog shows if it applies.
          const v = await learner.visit(at);
          day.visits.push(a.time);
          day.alertsCreated.push(...v.created);
          signedIn = true;
          const prompt = learner.rolloverState();
          const answer = prompt && persona.rollover[prompt.year];
          if (prompt) {
            day.actions.push(`rollover shown: Did you pass to Grade ${prompt.fromGrade + 1}? (${prompt.year}, step ${prompt.step})`);
            if (answer) {
              const r = await learner.rollover(at, answer);
              day.actions.push(r?.saved ? `rollover saved: Grade ${r.prompt.toGrade}${r.prompt.passed ? '' : ' (repeating)'} · ${r.chosen.join(', ')}` : `rollover not saved`);
            }
          }
        }
        if (a.type === 'practice') { learner.practise(at, a.score); day.actions.push(`quiz ${a.score}/10 at ${a.time}`); }
        if (a.type === 'visit') { const v = await learner.visit(at); day.alertsCreated.push(...v.created.filter((x) => !day.alertsCreated.includes(x))); }
        if (a.type === 'snooze') { const r = await learner.snooze(at); day.actions.push(r ? `snooze → ${r.status}${r.body?.prompt?.snoozedUntil ? ` until ${r.body.prompt.snoozedUntil.slice(0, 16)}` : ''}` : 'snooze not offered'); }
        if (a.type === 'upload') {
          const r = await learner.upload(at, a);
          day.actions.push(r.blocked ? `upload blocked: "${a.term}" not offered (${r.termOptions.join(', ')})` : `upload ${a.term} → filed ${r.job?.academic_year ?? '?'} Gr ${r.job?.report_grade ?? '?'}`);
        }
        if (a.type === 'prefs') { learner.setFestivePrefs(a.prefs); day.actions.push(`festive switch ${JSON.stringify(a.prefs)}`); }
      }
    }
    learner.at(`${k}T${snapshotAt}`);
    const snap = await learner.snapshot();
    rows.push({ ...snap, signedIn: day.visits.length > 0, alertsCreated: day.alertsCreated, actions: day.actions });
  }
  return { persona: { id: persona.id, name: persona.name }, rows, learner };
}

/** Memoised full timeline of one persona (tests share it within a process). */
export function timeline(id) {
  if (!cache.has(id)) cache.set(id, simulate(PERSONAS.find((p) => p.id === id)));
  return cache.get(id);
}

export const row = (tl, date) => tl.rows.find((r) => r.date === date);
