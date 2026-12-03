/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";

// Every Convex module, including _generated, for convex-test's in-memory backend.
export const modules = import.meta.glob("../convex/**/*.*s");

export const SECRETS = {
  convexToN8n: "c2n-test-secret-0123456789abcdef0123456789",
  n8nToConvex: "n2c-test-secret-0123456789abcdef0123456789",
};

export function newTest() {
  return convexTest(schema, modules);
}

export type T = ReturnType<typeof newTest>;

/** Sign in as someone and make sure their user row exists. */
export async function signIn(
  t: T,
  name: string,
  opts: { admin?: boolean; email?: string } = {},
) {
  const key = name.toLowerCase();
  const as = t.withIdentity({
    subject: key,
    issuer: "https://clerk.test",
    tokenIdentifier: `https://clerk.test|${key}`,
    name,
    givenName: name,
    email: opts.email ?? `${key}@example.com`,
    emailVerified: true,
  });
  const userId = await as.mutation(api.users.ensureCurrentUser, {});
  if (opts.admin) {
    await t.run(async (ctx) => ctx.db.patch("users", userId, { role: "admin" }));
  }
  return { as, userId };
}

export async function listTool(
  as: Awaited<ReturnType<typeof signIn>>["as"],
  name = "Cordless drill",
): Promise<Id<"tools">> {
  return await as.mutation(api.tools.create, {
    name,
    category: "power_tools",
    condition: "good",
    description: "Two batteries.",
  });
}

/** Assert a call fails with one of our app error codes. */
export async function expectAppError(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toSatisfy((error: unknown) => {
    const data = (error as { data?: { code?: string } }).data;
    return data?.code === code;
  });
}

export function isoDate(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return d.toISOString().slice(0, 10);
}
