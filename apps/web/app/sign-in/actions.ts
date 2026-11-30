'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { copy } from '../../lib/copy';
import { supabaseServer } from '../../lib/supabase/server';
import { isReviewEmail, openReviewAccount, reviewPasswordMatches } from '../../src/server/review/account';

export interface SignInState {
  /** 'password': App Review's demo account, which signs in with a password instead of a link. */
  status: 'idle' | 'sent' | 'error' | 'password';
  email: string;
  message?: string;
}

const emailSchema = z.string().trim().toLowerCase().email().max(254);

/**
 * Where the magic link sends people back to: APP_URL when it is set, otherwise the site this request
 * came to (so production, previews and localhost each link to themselves, never to localhost).
 */
async function siteOrigin() {
  const set = process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL;
  if (set) return new URL(set).origin;
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host');
  if (!host) return 'http://localhost:3000';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}

/** Asks Supabase to email a magic link. The link lands on /auth/callback, which sets the session. */
export async function requestMagicLink(_prev: SignInState, form: FormData): Promise<SignInState> {
  const raw = String(form.get('email') ?? '');
  const parsed = emailSchema.safeParse(raw);
  if (!parsed.success) return { status: 'error', email: raw, message: copy.signIn.errorInvalid };
  const email = parsed.data;
  // App Review can't open an emailed link, so its one demo address asks for a password instead
  // (src/server/review/account.ts). Nothing is ever emailed to it.
  if (isReviewEmail(email)) return { status: 'password', email };
  const client = await supabaseServer();
  if (!client) return { status: 'error', email, message: copy.signIn.errorSend };
  const { error } = await client.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${await siteOrigin()}/auth/callback` },
  });
  if (error)
    return {
      status: 'error',
      email,
      message: error.status === 429 ? copy.signIn.errorRate : copy.signIn.errorSend,
    };
  return { status: 'sent', email };
}

/**
 * Wrong passwords: ten from one address in fifteen minutes, and fifty in all, per server instance.
 * Only failures count, so signing in and out again (iPad, then iPhone, after a delete) never runs out.
 */
const WRONG = { perAddress: 10, all: 50, windowMs: 15 * 60_000 };
const wrong = new Map<string, number[]>();
const recent = (key: string, now: number) => (wrong.get(key) ?? []).filter((t) => now - t < WRONG.windowMs);
function tooManyWrong(address: string, now = Date.now()): boolean {
  return recent(`a:${address}`, now).length >= WRONG.perAddress || recent('all', now).length >= WRONG.all;
}
function countWrong(address: string, now = Date.now()) {
  for (const key of [`a:${address}`, 'all']) wrong.set(key, [...recent(key, now), now]);
  if (wrong.size > 5000) wrong.delete(wrong.keys().next().value!);
}

/**
 * App Review's demo account: the password is checked against its hash, the account is made and
 * filled if it isn't there (after "Delete everything", say), the session is written to cookies the
 * same way the emailed link's callback does it, and the app opens. Any other address is refused.
 */
export async function signInWithPassword(_prev: SignInState, form: FormData): Promise<SignInState> {
  const raw = String(form.get('email') ?? '');
  const parsed = emailSchema.safeParse(raw);
  if (!parsed.success || !isReviewEmail(parsed.data)) return { status: 'error', email: raw, message: copy.signIn.errorInvalid };
  const email = parsed.data;
  const again = (message: string): SignInState => ({ status: 'password', email, message });
  const h = await headers();
  const address = (h.get('x-forwarded-for') ?? '').split(',')[0]?.trim() || 'unknown';
  if (tooManyWrong(address)) return again(copy.signIn.errorTries);
  if (!(await reviewPasswordMatches(email, String(form.get('password') ?? '')))) {
    countWrong(address);
    return again(copy.signIn.errorPassword);
  }
  const client = await supabaseServer();
  const opened = client
    ? await openReviewAccount(email).catch((e: unknown) => {
        console.error('review account: open', e instanceof Error ? e.message : e);
        return null;
      })
    : null;
  if (!client || !opened) return again(copy.signIn.errorSignIn);
  const { error } = await client.auth.verifyOtp({ token_hash: opened.tokenHash, type: opened.type });
  if (error) {
    console.error('review account: verify', error.status, error.code ?? error.message);
    return again(copy.signIn.errorSignIn);
  }
  // From the server: the new cookies re-render the layout, which is keyed by who is signed in, so a
  // client-side step after this action would be thrown away with the form.
  redirect('/');
}
