import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { database, Repository, type Database } from '@distill/data';

/**
 * "Delete everything": the account and every row it owns (all tables cascade from auth.users), the
 * same steps as the wearable service's deleteAccount, with only what deleting needs: the database
 * and Supabase's server key. Going through that service also asked for its token key, cron secret
 * and app URL, which production doesn't have while wearables are off, so every deletion failed.
 */
export interface DeleteDeps {
  readonly db: Database;
  readonly admin: SupabaseClient;
}

let db: Database | undefined;

/** The deps from the server's settings, or the names of the settings that are missing. */
export function deleteDeps(env: Readonly<Record<string, string | undefined>> = process.env): DeleteDeps | { missing: string[] } {
  const url = env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const databaseUrl = env.DATABASE_URL;
  const missing = [!url && 'SUPABASE_URL', !key && 'SUPABASE_SERVICE_ROLE_KEY', !databaseUrl && 'DATABASE_URL'].filter((m): m is string => !!m);
  if (missing.length) return { missing };
  db ??= database(databaseUrl!).db;
  return { db, admin: createClient(url!, key!, { auth: { persistSession: false, autoRefreshToken: false } }) };
}

export async function deleteAccount(user: { id: string; email?: string }, deps: DeleteDeps) {
  const repo = new Repository(deps.db);
  // Marked first: writers lock and check the account before committing, so nothing new lands.
  await repo.beginDeletion(user.id);
  // Wearable imports, if any were uploaded (none while wearables are off).
  for (const { path } of await repo.uploadPaths(user.id)) {
    const { error } = await deps.admin.storage.from('wearable-imports').remove([path]);
    if (error) throw new Error('deletion_retry_required: storage');
  }
  await repo.deleteSignup(user.email);
  const { error } = await deps.admin.auth.admin.deleteUser(user.id, false);
  if (error) throw new Error(`deletion_retry_required: ${error.status ?? ''} ${error.code ?? error.message}`.trim());
}
