// Stand-in for lib/supabase-server.ts (the learner's own client in route handlers).
import { active, clientFor } from './db.mjs';

export async function getSupabaseServer() { return clientFor(active.db); }
