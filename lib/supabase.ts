import { createBrowserClient } from '@supabase/ssr';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

const createClient = () => createBrowserClient(supabaseUrl, supabaseKey);
type BrowserClient = ReturnType<typeof createClient>;
let client: BrowserClient | null = null;

/**
 * The browser client, created on first use rather than on import: prerendering imports every page
 * at build time, so a build without the Supabase env vars (a fresh checkout, CI) still succeeds and
 * a missing setting fails with a clear message when the app first talks to Supabase (N2).
 */
function browserClient(): BrowserClient {
  if (!client) {
    if (!supabaseUrl || !supabaseKey) {
      throw new Error('Supabase is not configured: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.');
    }
    client = createClient();
  }
  return client;
}

export const supabase = new Proxy({} as BrowserClient, {
  get(_target, prop) {
    const c = browserClient();
    const value = Reflect.get(c, prop, c);
    return typeof value === 'function' ? value.bind(c) : value;
  },
});

export const isSupabaseConfigured = () =>
  Boolean(supabaseUrl && supabaseKey && !supabaseUrl.includes('your-project'));
