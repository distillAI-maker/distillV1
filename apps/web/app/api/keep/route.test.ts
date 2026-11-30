import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyProgress } from '../../../lib/progress/types';
import { hashReviewPassword } from '../../../src/server/review/password';
import { POST } from './route';

const createUser = vi.fn();
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: { admin: { createUser } } }) }));

const call = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new Request('https://app.example/api/keep', { method: 'POST', headers: { host: 'app.example', ...headers }, body: JSON.stringify(body) }));

describe('keeping progress on the server when someone joins', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('only answers this site', async () => {
    expect((await call({}, { origin: 'https://elsewhere.example' })).status).toBe(403);
  });
  it('says it kept nothing when the server is not set up, so the link carries it from this browser instead', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    const r = await call({ email: 'a@b.co', progress: emptyProgress() });
    expect(await r.json()).toEqual({ kept: false });
  });
  it('never makes App Review’s demo account from an onboarding: its own sign-in makes and fills it', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://project.supabase.example');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service');
    vi.stubEnv('DATABASE_URL', 'postgres://nowhere.example/db');
    vi.stubEnv('APP_REVIEW_EMAIL', 'appreview@distillthenoise.com');
    vi.stubEnv('APP_REVIEW_PASSWORD_HASH', await hashReviewPassword('a review password'));
    const r = await call({ email: 'AppReview@distillthenoise.com', progress: emptyProgress() }, { 'x-forwarded-for': '10.1.2.3' });
    expect(await r.json()).toEqual({ kept: false });
    expect(createUser).not.toHaveBeenCalled();
  });
});
