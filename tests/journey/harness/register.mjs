// Loaded with `node --import`: the learner's clock is SAST (catalogue assumption A2), unless a test
// run sets TZ itself (the UTC run that checks suspected bug B8).
process.env.TZ ||= 'Africa/Johannesburg';
const { registerHooks } = await import('node:module');
const { resolve, load } = await import('./hooks.mjs');
registerHooks({ resolve, load });
