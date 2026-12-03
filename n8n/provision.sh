#!/bin/sh
# One-shot provisioning, run by the `n8n-provision` service before n8n starts.
#
# 1. Creates the three LendLoop credentials from environment variables.
#    `n8n import:credentials` encrypts them with N8N_ENCRYPTION_KEY, so the
#    secrets end up only in n8n's encrypted credential store: never in a file
#    in the repo, in the workflow JSON, or in the running n8n container's env.
# 2. Imports the workflows from /workflows and publishes them. The files in
#    git are the source of truth: re-running this overwrites edits made in
#    the n8n editor (export them back to n8n/workflows/ first).
set -eu

fail() {
  echo "provision: $*" >&2
  exit 1
}

for name in N8N_ENCRYPTION_KEY CONVEX_TO_N8N_SIGNING_SECRET N8N_TO_CONVEX_SIGNING_SECRET CONVEX_SITE_URL SMTP_HOST SMTP_PORT; do
  eval "value=\${$name:-}"
  [ -n "$value" ] || fail "$name is not set (see n8n/.env.example)"
done

for name in CONVEX_TO_N8N_SIGNING_SECRET N8N_TO_CONVEX_SIGNING_SECRET; do
  eval "value=\${$name}"
  if [ "${#value}" -lt 32 ] || ! printf '%s' "$value" | grep -Eq '^[A-Za-z0-9_-]+$'; then
    fail "$name must be at least 32 characters of [A-Za-z0-9_-] (e.g. openssl rand -hex 32)"
  fi
done
[ "$CONVEX_TO_N8N_SIGNING_SECRET" != "$N8N_TO_CONVEX_SIGNING_SECRET" ] ||
  fail "use a different secret for each direction"

printf '%s' "$CONVEX_SITE_URL" | grep -Eq '^https?://[A-Za-z0-9.:_-]+(/[A-Za-z0-9._/-]*)?$' ||
  fail "CONVEX_SITE_URL must be a plain http(s) URL"
printf '%s' "$SMTP_PORT" | grep -Eq '^[0-9]+$' || fail "SMTP_PORT must be a number"
ALERT_EMAIL="${ALERT_EMAIL:-ops@lendloop.local}"
printf '%s' "$ALERT_EMAIL" | grep -Eq '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$' ||
  fail "ALERT_EMAIL must be a plain email address"
case "${SMTP_SECURE:-false}" in true | false) ;; *) fail "SMTP_SECURE must be true or false" ;; esac

# JSON string escaping for free-form values (SMTP host/user/password).
json_escape() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'; }

umask 077
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

cat >"$work/credentials.json" <<EOF
[
  {
    "id": "llJwtConvex2N8n1",
    "name": "LendLoop · Convex → n8n (HS256)",
    "type": "jwtAuth",
    "data": { "keyType": "passphrase", "secret": "$CONVEX_TO_N8N_SIGNING_SECRET", "algorithm": "HS256" }
  },
  {
    "id": "llJwtN8n2Convex1",
    "name": "LendLoop · n8n → Convex (HS256)",
    "type": "jwtAuth",
    "data": { "keyType": "passphrase", "secret": "$N8N_TO_CONVEX_SIGNING_SECRET", "algorithm": "HS256" }
  },
  {
    "id": "llSmtpMailpit001",
    "name": "LendLoop · SMTP",
    "type": "smtp",
    "data": {
      "host": "$(json_escape "$SMTP_HOST")",
      "port": $SMTP_PORT,
      "secure": ${SMTP_SECURE:-false},
      "user": "$(json_escape "${SMTP_USER:-}")",
      "password": "$(json_escape "${SMTP_PASSWORD:-}")"
    }
  }
]
EOF

mkdir "$work/workflows"
for file in /workflows/*.json; do
  sed -e "s#http://host.docker.internal:3211#${CONVEX_SITE_URL}#g" \
    -e "s#ops@lendloop.local#${ALERT_EMAIL}#g" \
    "$file" >"$work/workflows/$(basename "$file")"
done

echo "provision: importing credentials (encrypted at rest by n8n)"
n8n import:credentials --input="$work/credentials.json"

echo "provision: importing workflows"
n8n import:workflow --separate --input="$work/workflows"

# The error handler first, so the other two can point at it.
for id in llErrorHandler01 llRequestNotif01 llOverdueRemind1; do
  n8n publish:workflow --id="$id"
done

echo "provision: done"
