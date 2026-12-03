#!/usr/bin/env node
// Local setup helper: `npm run setup:local`
//
// 1. Creates n8n/.env from n8n/.env.example with fresh random secrets
//    (skipped if n8n/.env already exists).
// 2. Copies the shared signing secrets and the n8n webhook URL to the Convex
//    deployment from .env.local, through a temporary file that is deleted
//    afterwards, so secrets never appear on a command line.
//
// Run `npx convex dev` once before this so the deployment exists.

import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const n8nEnvPath = join(root, "n8n", ".env");
const examplePath = join(root, "n8n", ".env.example");

function parseEnv(text) {
  const values = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match) values[match[1]] = match[2];
  }
  return values;
}

const secret = () => randomBytes(32).toString("hex");

if (existsSync(n8nEnvPath)) {
  console.log("n8n/.env already exists: keeping its secrets.");
} else {
  const filled = readFileSync(examplePath, "utf8")
    .replace(/^N8N_ENCRYPTION_KEY=$/m, `N8N_ENCRYPTION_KEY=${secret()}`)
    .replace(/^CONVEX_TO_N8N_SIGNING_SECRET=$/m, `CONVEX_TO_N8N_SIGNING_SECRET=${secret()}`)
    .replace(/^N8N_TO_CONVEX_SIGNING_SECRET=$/m, `N8N_TO_CONVEX_SIGNING_SECRET=${secret()}`);
  writeFileSync(n8nEnvPath, filled, { mode: 0o600 });
  console.log("Created n8n/.env with new random secrets.");
}

const n8nEnv = parseEnv(readFileSync(n8nEnvPath, "utf8"));
const convexValues = {
  CONVEX_TO_N8N_SIGNING_SECRET: n8nEnv.CONVEX_TO_N8N_SIGNING_SECRET,
  N8N_TO_CONVEX_SIGNING_SECRET: n8nEnv.N8N_TO_CONVEX_SIGNING_SECRET,
  N8N_REQUEST_WEBHOOK_URL:
    process.env.N8N_REQUEST_WEBHOOK_URL ?? "http://localhost:5678/webhook/lendloop/request-events",
  APP_URL: process.env.APP_URL ?? "http://localhost:3000",
  APP_TIMEZONE: n8nEnv.GENERIC_TIMEZONE || "UTC",
};

if (process.argv.includes("--skip-convex")) {
  console.log("Skipping Convex (--skip-convex).");
  process.exit(0);
}

const dir = mkdtempSync(join(tmpdir(), "lendloop-"));
const file = join(dir, "convex.env");
try {
  writeFileSync(
    file,
    Object.entries(convexValues)
      .map(([key, value]) => `${key}=${value}`)
      .join("\n"),
    { mode: 0o600 },
  );
  execFileSync("npx", ["convex", "env", "set", "--from-file", file, "--force"], {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  console.log("Set the signing secrets, webhook URL, APP_URL and APP_TIMEZONE on Convex.");
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(`
Next:
  docker compose -f n8n/docker-compose.yml up -d   # n8n :5678, Mailpit :8025
  npm run dev                                      # the app on :3000
`);
