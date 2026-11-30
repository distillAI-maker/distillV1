'use server';

import { redirect } from 'next/navigation';
import { deleteAccount, deleteDeps } from '../../../src/server/delete-account';
import { supabaseConfigured } from '../../../lib/env';
import { supabaseServer } from '../../../lib/supabase/server';

export async function signOut() {
  const client = await supabaseServer();
  if (client) await client.auth.signOut();
  redirect('/');
}

/**
 * Deletes the signed-in person's account and every row it owns (the tables cascade from auth.users),
 * with only the database and Supabase's server key (src/server/delete-account.ts). Without a
 * configured project there is nothing on a server to delete; the browser clears its own copy.
 */
export async function deleteEverything(): Promise<{ status: 'deleted' | 'nothing' | 'failed' }> {
  if (!supabaseConfigured) return { status: 'nothing' };
  const client = await supabaseServer();
  const user = client ? (await client.auth.getUser()).data.user : null;
  if (!client || !user) return { status: 'nothing' };
  const deps = deleteDeps();
  if ('missing' in deps) {
    console.error('delete everything: missing server settings', deps.missing.join(', '));
    return { status: 'failed' };
  }
  try {
    await deleteAccount({ id: user.id, ...(user.email ? { email: user.email } : {}) }, deps);
  } catch (e) {
    console.error('delete everything: failed', e instanceof Error ? e.message : e);
    return { status: 'failed' };
  }
  await client.auth.signOut();
  return { status: 'deleted' };
}
