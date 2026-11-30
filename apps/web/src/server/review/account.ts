import { createClient, type EmailOtpType, type SupabaseClient } from '@supabase/supabase-js';
import { database, type Database } from '@distill/data';
import { passwordMatches } from './password';
import { seedReviewAccount } from './seed';

export { hashReviewPassword, passwordMatches } from './password';

/**
 * App Review's demo account. Apple asks for "a user name and password" for every account type
 * (guideline 2.1), and Distill signs in by an emailed link a reviewer can't open. So ONE address,
 * APP_REVIEW_EMAIL, signs in with a password instead, and only a hash of that password is kept,
 * APP_REVIEW_PASSWORD_HASH (both Vercel production, set with `pnpm review:account`). With either
 * unset, none of this runs and that address is like any other. Everyone else still signs in by link.
 *
 * The account fills itself the first time it opens (seed.ts), and again after "Delete everything",
 * so every reviewer finds a lived-in week, and Apple can test deleting it as often as it likes.
 */

/** The review address, lowercased, or null when the review account is switched off. */
export function reviewEmail(): string | null {
  const email = process.env.APP_REVIEW_EMAIL?.trim().toLowerCase();
  return email && process.env.APP_REVIEW_PASSWORD_HASH?.trim() ? email : null;
}

export function isReviewEmail(email: string): boolean {
  const review = reviewEmail();
  return !!review && email.trim().toLowerCase() === review;
}

export async function reviewPasswordMatches(email: string, password: string): Promise<boolean> {
  const hash = process.env.APP_REVIEW_PASSWORD_HASH?.trim();
  if (!hash || !isReviewEmail(email)) return false;
  return passwordMatches(password, hash);
}

export interface ReviewDeps {
  readonly admin: SupabaseClient;
  readonly db: Database;
}

let db: Database | undefined;
function serverDeps(): ReviewDeps | null {
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const databaseUrl = process.env.DATABASE_URL;
  if (!url || !key || !databaseUrl) {
    const missing = [!url && 'SUPABASE_URL', !key && 'SUPABASE_SERVICE_ROLE_KEY', !databaseUrl && 'DATABASE_URL'].filter(Boolean);
    console.error('review account: missing server settings', missing.join(', '));
    return null;
  }
  db ??= database(databaseUrl).db;
  return { admin: createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }), db };
}

/**
 * Makes sure the review account exists and is filled, then returns a one-time sign-in token for it:
 * the token an emailed link would carry, though nothing is emailed. Null when it can't.
 */
export async function openReviewAccount(
  email: string,
  deps: ReviewDeps | null = serverDeps(),
): Promise<{ tokenHash: string; type: EmailOtpType } | null> {
  if (!deps || !isReviewEmail(email)) return null;
  // Answers "already registered" once it exists, which is fine: the link below finds it either way.
  const made = await deps.admin.auth.admin.createUser({ email, email_confirm: true });
  if (made.error && made.error.code !== 'email_exists' && made.error.status !== 422)
    console.error('review account: create', made.error.status, made.error.code ?? made.error.message);
  const { data, error } = await deps.admin.auth.admin.generateLink({ type: 'magiclink', email });
  const tokenHash = data?.properties?.hashed_token;
  if (error || !data?.user || !tokenHash) {
    console.error('review account: link', error?.status, error?.code ?? error?.message ?? 'no token');
    return null;
  }
  try {
    await seedReviewAccount(deps.db, data.user.id);
  } catch (e) {
    // Never a reason to keep a reviewer out: the app makes a first Ritual from what was saved.
    console.error('review account: could not fill it', e instanceof Error ? e.message : e);
  }
  return { tokenHash, type: (data.properties.verification_type as EmailOtpType | undefined) ?? 'magiclink' };
}
