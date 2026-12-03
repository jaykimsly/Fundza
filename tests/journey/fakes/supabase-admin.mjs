// Stand-in for lib/supabase-admin.ts (service role in route handlers).
import { active, clientFor } from './db.mjs';

export function getSupabaseAdmin() { return clientFor(active.db, { admin: true }); }
