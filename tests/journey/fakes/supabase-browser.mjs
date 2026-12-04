// Stand-in for lib/supabase.ts: every call goes to the simulator's in-memory database.
import { active, clientFor } from './db.mjs';

export const supabase = {
  from: (table) => clientFor(active.db).from(table),
  rpc: (name, args) => clientFor(active.db).rpc(name, args),
  get auth() { return clientFor(active.db).auth; },
  get storage() { return clientFor(active.db).storage; },
};
export const isSupabaseConfigured = () => true;
