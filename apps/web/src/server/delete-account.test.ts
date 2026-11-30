import { drizzle } from 'drizzle-orm/pglite';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@distill/data';
import * as schema from '../../../../packages/data/src/schema';
import { memoryDatabase } from '../eval/golden';
import { deleteAccount, deleteDeps } from './delete-account';
import { Journey } from './journey';
import { seedReviewAccount } from './review/seed';

const count = async (pg: Awaited<ReturnType<typeof memoryDatabase>>['pg'], table: string, id: string) =>
  Number(((await pg.query(`select count(*)::int as n from ${table} where user_id = '${id}'`)).rows[0] as { n: number }).n);

let mem: Awaited<ReturnType<typeof memoryDatabase>>;
let db: Database;
// One Postgres in memory for the file: starting it and filling the demo account takes seconds.
beforeAll(async () => {
  mem = await memoryDatabase();
  db = drizzle(mem.pg, { schema }) as unknown as Database;
}, 60_000);

describe('Delete everything', { timeout: 30_000 }, () => {
  it('names the settings it is missing instead of failing somewhere deeper', () => {
    expect(deleteDeps({})).toEqual({ missing: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'DATABASE_URL'] });
    expect(deleteDeps({ NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', DATABASE_URL: 'postgres://x/db' })).toEqual({ missing: ['SUPABASE_SERVICE_ROLE_KEY'] });
  });

  it('needs only the database and the server key: the account and everything it owns are gone', async () => {
    const id = '60000000-0000-4000-8000-000000000001';
    await mem.addUser(id);
    await seedReviewAccount(db, id, new Date('2026-11-30T20:00:00Z'));
    await mem.pg.exec(`insert into public.signups(email) values ('appreview@distillthenoise.com')`);
    expect(await count(mem.pg, 'public.ritual_versions', id)).toBeGreaterThan(0);
    const order: string[] = [];
    const deleteUser = vi.fn(async (userId: string) => {
      // What Supabase does: auth.users goes, and every table cascades from it.
      const marked = await mem.pg.query(`select deleting from public.wearable_accounts where user_id = '${userId}'`);
      order.push(`deleting=${(marked.rows[0] as { deleting: boolean }).deleting}`);
      await mem.pg.exec(`delete from auth.users where id = '${userId}'`);
      return { data: {}, error: null };
    });
    const admin = { auth: { admin: { deleteUser } }, storage: { from: () => ({ remove: vi.fn() }) } } as unknown as SupabaseClient;
    await deleteAccount({ id, email: 'AppReview@distillthenoise.com' }, { db, admin });
    expect(deleteUser).toHaveBeenCalledWith(id, false);
    expect(order).toEqual(['deleting=true']);
    expect(await new Journey(db).load(id)).toBeNull();
    for (const table of ['public.app_journeys', 'public.ritual_versions', 'public.decisions', 'public.person_models', 'public.engine_events'])
      expect(await count(mem.pg, table, id)).toBe(0);
    expect(Number(((await mem.pg.query(`select count(*)::int as n from public.signups`)).rows[0] as { n: number }).n)).toBe(0);
  });

  it('says so when Supabase refuses, so the app can offer to try again', async () => {
    const admin = {
      auth: { admin: { deleteUser: async () => ({ data: null, error: { status: 500, code: 'unexpected_failure', message: 'x' } }) } },
      storage: { from: () => ({ remove: vi.fn() }) },
    } as unknown as SupabaseClient;
    await expect(deleteAccount({ id: '60000000-0000-4000-8000-000000000002' }, { db, admin })).rejects.toThrow('deletion_retry_required: 500 unexpected_failure');
  });
});
