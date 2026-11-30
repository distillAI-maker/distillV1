import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@distill/data';
import * as schema from '../../../../../packages/data/src/schema';
import { memoryDatabase } from '../../eval/golden';
import { Journey } from '../journey';
import { hashReviewPassword, isReviewEmail, openReviewAccount, passwordMatches, reviewPasswordMatches } from './account';

const REVIEW = 'appreview@distillthenoise.com';
afterEach(() => vi.unstubAllEnvs());

describe('the review password', () => {
  it('is kept only as a salted scrypt hash that matches it and nothing else', async () => {
    const a = await hashReviewPassword('a long review password');
    const b = await hashReviewPassword('a long review password');
    expect(a).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(a).not.toContain('review password');
    expect(a).not.toBe(b);
    expect(await passwordMatches('a long review password', a)).toBe(true);
    expect(await passwordMatches('a long review passworD', a)).toBe(false);
    expect(await passwordMatches('', a)).toBe(false);
  });
  it('refuses a broken or too-cheap hash instead of throwing', async () => {
    const good = await hashReviewPassword('pw');
    expect(await passwordMatches('pw', 'plain text')).toBe(false);
    expect(await passwordMatches('pw', good.replace('$32768$', '$1024$'))).toBe(false);
    expect(await passwordMatches('pw', good.slice(0, -8))).toBe(false);
  });
  it('switches the review account on only when both settings are there', async () => {
    expect(isReviewEmail(REVIEW)).toBe(false);
    vi.stubEnv('APP_REVIEW_EMAIL', ` ${REVIEW.toUpperCase()} `);
    expect(isReviewEmail(REVIEW)).toBe(false);
    vi.stubEnv('APP_REVIEW_PASSWORD_HASH', await hashReviewPassword('pw'));
    expect(isReviewEmail(REVIEW)).toBe(true);
    expect(isReviewEmail('someone@example.com')).toBe(false);
    expect(await reviewPasswordMatches(REVIEW, 'pw')).toBe(true);
    expect(await reviewPasswordMatches('someone@example.com', 'pw')).toBe(false);
  });
});

describe('opening the review account', () => {
  let db: Database;
  let pg: Awaited<ReturnType<typeof memoryDatabase>>['pg'];
  let users: Map<string, string>;
  let next = 0;
  // Enough of Supabase's admin API: one user per address, and a link token for it.
  const admin = () => {
    const createUser = vi.fn(async ({ email }: { email: string }) => {
      if (users.has(email)) return { data: { user: null }, error: { status: 422, code: 'email_exists', message: 'already registered' } };
      const id = `50000000-0000-4000-8000-${String(++next).padStart(12, '0')}`;
      users.set(email, id);
      await pg.exec(`insert into auth.users values ('${id}')`);
      return { data: { user: { id } }, error: null };
    });
    const generateLink = vi.fn(async ({ email }: { email: string }) =>
      users.has(email)
        ? { data: { user: { id: users.get(email) }, properties: { hashed_token: `token-${users.get(email)}`, verification_type: 'magiclink' } }, error: null }
        : { data: { user: null, properties: null }, error: { status: 404, message: 'User not found' } },
    );
    return { client: { auth: { admin: { createUser, generateLink } } } as unknown as SupabaseClient, createUser, generateLink };
  };

  beforeAll(async () => {
    const mem = await memoryDatabase();
    pg = mem.pg;
    db = drizzle(mem.pg, { schema }) as unknown as Database;
    users = new Map();
  });
  const on = async () => {
    vi.stubEnv('APP_REVIEW_EMAIL', REVIEW);
    vi.stubEnv('APP_REVIEW_PASSWORD_HASH', await hashReviewPassword('pw'));
  };

  it('makes it and fills it the first time, then only signs in', async () => {
    await on();
    const a = admin();
    const first = await openReviewAccount(REVIEW, { admin: a.client, db });
    const id = users.get(REVIEW)!;
    expect(first).toEqual({ tokenHash: `token-${id}`, type: 'magiclink' });
    expect(a.createUser).toHaveBeenCalledWith({ email: REVIEW, email_confirm: true });
    const filled = await new Journey(db).load(id);
    expect(filled?.name).toBe('Tess');
    // Something the reviewer changed stays changed the next time.
    await new Journey(db).save(id, { ...filled!, name: 'Tess (reviewer)' });
    expect(await openReviewAccount(REVIEW, { admin: admin().client, db })).toEqual({ tokenHash: `token-${id}`, type: 'magiclink' });
    expect((await new Journey(db).load(id))?.name).toBe('Tess (reviewer)');
  });
  it('after "Delete everything", the next sign-in makes a new account and fills it again', async () => {
    await on();
    const old = users.get(REVIEW)!;
    // What deleting the account does: auth.users goes, and every table cascades from it.
    await pg.exec(`delete from auth.users where id = '${old}'`);
    users.delete(REVIEW);
    expect(await new Journey(db).load(old)).toBeNull();
    const opened = await openReviewAccount(REVIEW, { admin: admin().client, db });
    const fresh = users.get(REVIEW)!;
    expect(fresh).not.toBe(old);
    expect(opened?.tokenHash).toBe(`token-${fresh}`);
    expect((await new Journey(db).load(fresh))?.name).toBe('Tess');
  });
  it('does nothing for any other address, or while it is switched off', async () => {
    const a = admin();
    expect(await openReviewAccount(REVIEW, { admin: a.client, db })).toBeNull();
    await on();
    expect(await openReviewAccount('someone@example.com', { admin: a.client, db })).toBeNull();
    expect(a.createUser).not.toHaveBeenCalled();
  });
});
