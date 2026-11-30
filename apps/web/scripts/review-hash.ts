/**
 * Reads a password on stdin and prints its scrypt hash, for APP_REVIEW_PASSWORD_HASH. Used by
 * review-account.sh, which is what to run: `pnpm review:account`.
 */
import { hashReviewPassword } from '../src/server/review/password';

const chunks: Buffer[] = [];
for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
const password = Buffer.concat(chunks).toString('utf8');
if (password.length < 12) {
  console.error('Use at least 12 characters.');
  process.exit(1);
}
process.stdout.write(await hashReviewPassword(password));
