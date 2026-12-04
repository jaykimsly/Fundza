import test from 'node:test';
import assert from 'node:assert/strict';

// The browser client is created on first use, so prerendering at build time works without the
// Supabase env vars (N2), and a missing setting fails with a clear message when it is used.
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const { supabase, isSupabaseConfigured } = await import('../lib/supabase.ts');

test('importing the client without Supabase env vars does not throw', () => {
  assert.equal(isSupabaseConfigured(), false);
});

test('using the client without Supabase env vars names the missing settings', () => {
  assert.throws(() => supabase.from('students'), /NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY/);
});
