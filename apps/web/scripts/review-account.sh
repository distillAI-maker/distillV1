#!/usr/bin/env bash
# App Review's demo account (docs/APP-STORE.md, section 6): saves its address and a hash of its
# password on Vercel, project distill-app, production. The password itself is never saved, printed
# or sent anywhere; only its scrypt hash leaves this Mac. Run from anywhere in the repo:
#
#   pnpm review:account
#
# Running it again replaces the password. It takes effect with the next production deploy.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
EMAIL="${APP_REVIEW_EMAIL:-appreview@distillthenoise.com}"
PROJECT=distill-app
SCOPE=distill-dd01

command -v vercel >/dev/null || { echo "The Vercel CLI isn't installed here (npm i -g vercel)."; exit 1; }
[ -x node_modules/.bin/tsx ] || { echo "Run pnpm install first."; exit 1; }

echo "App Review sign-in: $EMAIL"
echo "Type a password for it (12 or more characters), or just press Return for a random one."
read -rs -p "Password: " PW
echo
GENERATED=""
if [ -z "$PW" ]; then
  PW="$(node -e "process.stdout.write(require('node:crypto').randomBytes(18).toString('base64url'))")"
  GENERATED=1
else
  read -rs -p "Same again: " PW2
  echo
  [ "$PW" = "$PW2" ] || { echo "Those don't match. Nothing was changed."; exit 1; }
  unset PW2
fi
[ "${#PW}" -ge 12 ] || { echo "Use at least 12 characters. Nothing was changed."; exit 1; }

HASH="$(printf '%s' "$PW" | node_modules/.bin/tsx apps/web/scripts/review-hash.ts)"
if [ -n "$GENERATED" ]; then printf '%s' "$PW" | pbcopy; fi
unset PW

printf '%s' "$EMAIL" | vercel env add APP_REVIEW_EMAIL production --project "$PROJECT" --scope "$SCOPE" --force --yes >/dev/null
printf '%s' "$HASH" | vercel env add APP_REVIEW_PASSWORD_HASH production --project "$PROJECT" --scope "$SCOPE" --sensitive --force --yes >/dev/null
unset HASH
echo "Saved on Vercel ($PROJECT, production)."
if [ -n "$GENERATED" ]; then
  echo "The new password is on your clipboard (it isn't shown or saved anywhere)."
  echo "Paste it into App Store Connect, and into your password manager, now."
fi

read -r -p "Redeploy production now so it takes effect? [y/N] " AGAIN
if [ "$AGAIN" = "y" ] || [ "$AGAIN" = "Y" ]; then
  vercel redeploy distill-app-nu.vercel.app --target production --scope "$SCOPE"
else
  echo "Then it takes effect with the next production deploy (any merge to main)."
fi
