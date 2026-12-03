import test from 'node:test';
import assert from 'node:assert/strict';

const requiredScripts = ['lint', 'typecheck', 'build', 'test'];

test('V2 quality gates are defined', async () => {
  const packageJson = JSON.parse(await (await import('node:fs/promises')).readFile('package.json', 'utf8'));
  for (const script of requiredScripts) assert.equal(typeof packageJson.scripts?.[script], 'string', `${script} script is required`);
});

test('mobile navigation is implemented as a bounded five-item layout', async () => {
  const css = await (await import('node:fs/promises')).readFile('styles/shell.css', 'utf8');
  assert.match(css, /grid-template-columns:\s*repeat\(5,minmax\(0,1fr\)\)/);
  assert.match(css, /overflow-x:\s*(hidden|clip)/);
});

test('app shell exposes semantic main content and mobile navigation', async () => {
  const shell = await (await import('node:fs/promises')).readFile('components/AppShell.tsx', 'utf8');
  assert.match(shell, /<main id="main-content"[^>]*>/);
  assert.match(shell, /aria-label="Mobile navigation"/);
});

test('landing route is public and identity onboarding has two photo slots', async () => {
  const shell = await (await import('node:fs/promises')).readFile('components/AppShell.tsx', 'utf8');
  const landing = await (await import('node:fs/promises')).readFile('app/landing/page.tsx', 'utf8');
  const identity = await (await import('node:fs/promises')).readFile('components/identity/IdentityOnboarding.tsx', 'utf8');
  assert.match(shell, /PUBLIC_ROUTES = \[[^\]]*['"]\/landing['"]/);
  assert.match(landing, /IdentityOnboarding/);
  assert.match(identity, /photoOne/);
  assert.match(identity, /photoTwo/);
});

test('V2 styles are centralized under styles', async () => {
  const files = await (await import('node:fs/promises')).readdir('styles');
  for (const name of ['globals.css', 'design-system.css', 'shell.css', 'dashboard.css', 'landing.css', 'consistency.css', 'profile.css']) {
    assert.ok(files.includes(name), `${name} must live under styles/`);
  }
});

test('profile and study use the shared component library', async () => {
  const profile = await (await import('node:fs/promises')).readFile('app/profile/page.tsx', 'utf8');
  const study = await (await import('node:fs/promises')).readFile('app/study/page.tsx', 'utf8');
  const usesLibrary = /@\/components\/ui|Phase14Primitives/;
  assert.match(profile, /fd-profile-page/);
  assert.match(profile, usesLibrary);
  assert.match(study, /fd-learning-page/);
  assert.match(study, usesLibrary);
  assert.doesNotMatch(profile, /ProfileGamifiedStyles/);
});

test('themes are defined once and match the theme registry', async () => {
  const fs = await import('node:fs/promises');
  const css = await fs.readFile('styles/themes.css', 'utf8');
  const registry = await fs.readFile('lib/themes.ts', 'utf8');
  const ids = [...registry.matchAll(/\{ id: '([a-z]+)'/g)].map((m) => m[1]);
  assert.equal(ids.length, 12, 'twelve themes are registered');
  for (const id of ids) {
    if (id === 'classroom') continue;
    assert.ok(css.includes(`:root[data-theme="${id}"]`), `${id} has tokens in styles/themes.css`);
  }
});

test('AI health check never spends Gemini generation quota', async () => {
  const fs = await import('node:fs/promises');
  const ai = await fs.readFile('lib/ai.ts', 'utf8');
  const health = ai.slice(ai.indexOf('export async function checkGeminiAvailability'), ai.indexOf('function isRecord'));
  assert.ok(health.length > 0, 'checkGeminiAvailability must exist');
  assert.doesNotMatch(health, /generateContent/, 'the health probe must use models.get, not a generation request');
  const dot = await fs.readFile('components/ServiceStatusDot.tsx', 'utf8');
  assert.match(dot, /STATUS_POLL_MS = 5 \* 60_000/);
  assert.match(dot, /visibilityState !== 'visible'/);
});

test('a rejected session is cleared and sent to sign in, not left to cookie-only pages', async () => {
  const shell = await (await import('node:fs/promises')).readFile('components/AppShell.tsx', 'utf8');
  assert.match(shell, /error: userError \} = await supabase\.auth\.getUser\(\)/);
  assert.match(shell, /userError\?\.status === 401 \|\| userError\?\.status === 403/);
  assert.match(shell, /signOut\(\{ scope: 'local' \}\)/);
  assert.match(shell, /router\.replace\('\/login'\)/);
});
