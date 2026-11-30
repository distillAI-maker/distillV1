import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const signInWithOtp = vi.fn();
const verifyOtp = vi.fn();
vi.mock('../../lib/supabase/server', () => ({ supabaseServer: async () => ({ auth: { signInWithOtp, verifyOtp } }) }));
const hdrs = new Map<string, string>([['host', 'distill-app-nu.vercel.app'], ['x-forwarded-proto', 'https']]);
vi.mock('next/headers', () => ({ headers: async () => ({ get: (k: string) => hdrs.get(k) ?? null }) }));
// next/navigation's redirect() throws to end the action; the stand-in throws a marker the tests can see.
const redirect = vi.fn((to: string) => {
  throw new Error(`redirect:${to}`);
});
vi.mock('next/navigation', () => ({ redirect: (to: string) => redirect(to) }));
const openReviewAccount = vi.fn();
vi.mock('../../src/server/review/account', async (original) => ({
  ...(await original<typeof import('../../src/server/review/account')>()),
  openReviewAccount: (...args: unknown[]) => openReviewAccount(...args),
}));
const { requestMagicLink, signInWithPassword } = await import('./actions');
const { copy } = await import('../../lib/copy');
const { hashReviewPassword } = await import('../../src/server/review/account');

const send = (email: string) => {
  const form = new FormData();
  form.set('email', email);
  return requestMagicLink({ status: 'idle', email: '' }, form);
};
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe('asking for a sign-in email', () => {
  it('asks Supabase for a link back to this site’s /auth/callback, with the address tidied', async () => {
    signInWithOtp.mockResolvedValue({ error: null });
    expect(await send('  Ishan@Example.com ')).toEqual({ status: 'sent', email: 'ishan@example.com' });
    expect(signInWithOtp).toHaveBeenCalledWith({
      email: 'ishan@example.com',
      options: { emailRedirectTo: 'https://distill-app-nu.vercel.app/auth/callback' },
    });
  });
  it('uses APP_URL when it is set, so a preview never links people to the wrong site', async () => {
    vi.stubEnv('APP_URL', 'https://distill-app-nu.vercel.app/');
    signInWithOtp.mockResolvedValue({ error: null });
    await send('a@b.co');
    expect(signInWithOtp.mock.calls[0]![0].options.emailRedirectTo).toBe('https://distill-app-nu.vercel.app/auth/callback');
  });
  it('refuses a bad address without calling Supabase', async () => {
    expect((await send('not an email')).status).toBe('error');
    expect(signInWithOtp).not.toHaveBeenCalled();
  });
  it('says so plainly when Supabase is rate limited, or the email can’t be sent (SMTP)', async () => {
    signInWithOtp.mockResolvedValue({ error: { status: 429, message: 'rate limit' } });
    expect((await send('a@b.co')).message).toBe(copy.signIn.errorRate);
    signInWithOtp.mockResolvedValue({ error: { status: 500, message: 'Error sending magic link email' } });
    expect((await send('a@b.co')).message).toBe(copy.signIn.errorSend);
  });
});

// Every sign-in here checks a real scrypt hash (about 0.1 s alone, more with the whole suite running).
describe('App Review’s demo account', { timeout: 30_000 }, () => {
  const REVIEW = 'appreview@distillthenoise.com';
  const PASSWORD = 'correct horse battery staple';
  let hash = '';
  beforeAll(async () => {
    hash = await hashReviewPassword(PASSWORD);
  });
  const reviewOn = () => {
    vi.stubEnv('APP_REVIEW_EMAIL', REVIEW);
    vi.stubEnv('APP_REVIEW_PASSWORD_HASH', hash);
  };
  let n = 0;
  const signIn = (email: string, password: string, from = `10.0.0.${++n}`) => {
    hdrs.set('x-forwarded-for', from);
    const form = new FormData();
    form.set('email', email);
    form.set('password', password);
    return signInWithPassword({ status: 'password', email }, form);
  };

  it('asks for the password instead of emailing a link, whatever the case or spaces', async () => {
    reviewOn();
    expect(await send(' AppReview@DistillTheNoise.com ')).toEqual({ status: 'password', email: REVIEW });
    expect(signInWithOtp).not.toHaveBeenCalled();
  });
  it('is just another address when the review account is switched off', async () => {
    vi.stubEnv('APP_REVIEW_EMAIL', REVIEW);
    signInWithOtp.mockResolvedValue({ error: null });
    expect((await send(REVIEW)).status).toBe('sent');
    expect(await signIn(REVIEW, PASSWORD)).toMatchObject({ status: 'error' });
    expect(openReviewAccount).not.toHaveBeenCalled();
  });
  it('signs in with the right password: the account is opened, the session written like the link’s, and the app opens', async () => {
    reviewOn();
    openReviewAccount.mockResolvedValue({ tokenHash: 'hashed-token', type: 'magiclink' });
    verifyOtp.mockResolvedValue({ error: null });
    await expect(signIn(REVIEW, PASSWORD)).rejects.toThrow('redirect:/');
    expect(openReviewAccount).toHaveBeenCalledWith(REVIEW);
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: 'hashed-token', type: 'magiclink' });
    expect(redirect).toHaveBeenCalledWith('/');
  });
  it('refuses a wrong password without touching the account', async () => {
    reviewOn();
    expect(await signIn(REVIEW, 'correct horse battery stapler')).toEqual({ status: 'password', email: REVIEW, message: copy.signIn.errorPassword });
    expect(await signIn(REVIEW, '')).toMatchObject({ message: copy.signIn.errorPassword });
    expect(openReviewAccount).not.toHaveBeenCalled();
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });
  it('never lets any other address sign in with a password', async () => {
    reviewOn();
    expect(await signIn('ishan@example.com', PASSWORD)).toMatchObject({ status: 'error' });
    expect(openReviewAccount).not.toHaveBeenCalled();
  });
  it('says so when the account can’t be opened, and keeps asking for the password', async () => {
    reviewOn();
    openReviewAccount.mockResolvedValue(null);
    expect(await signIn(REVIEW, PASSWORD)).toEqual({ status: 'password', email: REVIEW, message: copy.signIn.errorSignIn });
    openReviewAccount.mockResolvedValue({ tokenHash: 'used', type: 'magiclink' });
    verifyOtp.mockResolvedValue({ error: { status: 403, message: 'Token has expired or is invalid' } });
    expect(await signIn(REVIEW, PASSWORD)).toMatchObject({ message: copy.signIn.errorSignIn });
  });
  it('slows down guessing: ten wrong passwords from one address in fifteen minutes', async () => {
    reviewOn();
    for (let i = 0; i < 10; i++) expect((await signIn(REVIEW, 'guess', '10.9.9.9')).message).toBe(copy.signIn.errorPassword);
    expect((await signIn(REVIEW, PASSWORD, '10.9.9.9')).message).toBe(copy.signIn.errorTries);
    expect(openReviewAccount).not.toHaveBeenCalled();
  });
  it('never counts a right password, so signing in again and again always works', async () => {
    reviewOn();
    openReviewAccount.mockResolvedValue({ tokenHash: 'hashed-token', type: 'magiclink' });
    verifyOtp.mockResolvedValue({ error: null });
    // One more than the wrong-password limit.
    for (let i = 0; i < 11; i++) await expect(signIn(REVIEW, PASSWORD, '10.8.8.8')).rejects.toThrow('redirect:/');
  });
});
