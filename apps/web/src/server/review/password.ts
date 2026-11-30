import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

/**
 * The App Review password is kept only as a salted scrypt hash (account.ts). Its own module, so the
 * script that makes the hash (apps/web/scripts/review-hash.ts) loads nothing else.
 */
const KEY_LENGTH = 32;
const COST = { N: 32_768, r: 8, p: 1 };

function derive(password: string, salt: Buffer, cost: { N: number; r: number; p: number }): Promise<Buffer> {
  const options: ScryptOptions = { ...cost, maxmem: 256 * cost.N * cost.r };
  return new Promise((resolve, reject) =>
    scrypt(password.normalize('NFKC'), salt, KEY_LENGTH, options, (error, key) => (error ? reject(error) : resolve(key))),
  );
}

/** `scrypt$N$r$p$salt$key`, base64. What scripts/review-account.sh stores; never the password. */
export async function hashReviewPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, COST);
  return ['scrypt', COST.N, COST.r, COST.p, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function passwordMatches(password: string, stored: string): Promise<boolean> {
  const m = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([A-Za-z0-9+/]+=*)\$([A-Za-z0-9+/]+=*)$/.exec(stored.trim());
  if (!m || !password || password.length > 256) return false;
  const [N, r, p] = [Number(m[1]), Number(m[2]), Number(m[3])];
  // A hash that asks for too little work, or more memory than a function has, is refused.
  if (N < 16_384 || N > 131_072 || (N & (N - 1)) !== 0 || r < 8 || r > 16 || p < 1 || p > 4) return false;
  const salt = Buffer.from(m[4]!, 'base64');
  const expected = Buffer.from(m[5]!, 'base64');
  if (salt.length < 16 || expected.length !== KEY_LENGTH) return false;
  return timingSafeEqual(await derive(password, salt, { N, r, p }), expected);
}
