import type { UserIdentity } from "convex/server";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, mutation, query } from "./_generated/server";
import { getCurrentUser, userMutation } from "./lib/auth";
import { LIMITS } from "./lib/constants";
import { invalid, notFound, unauthenticated } from "./lib/errors";
import { vRole } from "./lib/validators";
import { writeAudit } from "./lib/audit";

/** Shown until someone without a name in their Clerk profile picks one. */
const PLACEHOLDER_NAME = "Neighbor";

/**
 * A first name from the token's name claims, or undefined. Other neighbors see
 * it, so it is never derived from the email address.
 */
function firstNameFrom(identity: UserIdentity): string | undefined {
  const candidate = identity.givenName || identity.name?.trim().split(/\s+/)[0];
  return candidate?.trim().slice(0, LIMITS.firstName.max) || undefined;
}

/**
 * Creates (or refreshes) the caller's user row from their verified Clerk token.
 * Called by the app right after sign-in. New users always start as "user":
 * the role is never taken from the client or from the token.
 */
export const ensureCurrentUser = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw unauthenticated();

    const tokenName = firstNameFrom(identity);
    // Only keep an email Clerk says is verified; we never mail unverified addresses.
    const email =
      identity.email && identity.emailVerified !== false
        ? identity.email.toLowerCase()
        : undefined;

    const existing = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
      .unique();

    if (existing) {
      const changes: Partial<Doc<"users">> = {};
      if (existing.email !== email) changes.email = email;
      // A name the user chose themselves is never overwritten from the token.
      if (existing.nameSource !== "user") {
        if (tokenName && (existing.firstName !== tokenName || existing.nameSource !== "token")) {
          changes.firstName = tokenName;
          changes.nameSource = "token";
        } else if (!tokenName && existing.nameSource !== "placeholder") {
          changes.firstName = PLACEHOLDER_NAME;
          changes.nameSource = "placeholder";
        }
      }
      if (Object.keys(changes).length > 0) await ctx.db.patch("users", existing._id, changes);
      return existing._id;
    }

    return await ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier,
      firstName: tokenName ?? PLACEHOLDER_NAME,
      nameSource: tokenName ? "token" : "placeholder",
      email,
      role: "user",
      trustedLender: false,
    });
  },
});

/** The signed-in person's own profile, or null before ensureCurrentUser has run. */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    return {
      _id: user._id,
      firstName: user.firstName,
      role: user.role,
      trustedLender: user.trustedLender,
      hasEmail: Boolean(user.email),
      /** No name came with the sign-in: the app asks for one before anything else. */
      needsName: user.nameSource === "placeholder",
    };
  },
});

/** Set what other neighbors call you. Only your own name, from the session. */
export const setFirstName = userMutation({
  args: { firstName: v.string() },
  handler: async (ctx, args) => {
    const firstName = args.firstName.trim().replace(/\s+/g, " ");
    if (!firstName || firstName.length > LIMITS.firstName.max) {
      throw invalid(`Enter a name of up to ${LIMITS.firstName.max} characters.`);
    }
    if (firstName.includes("@")) throw invalid("Enter a name, not an email address.");
    await ctx.db.patch("users", ctx.user._id, { firstName, nameSource: "user" });
  },
});

/**
 * Grant or revoke a role. Internal only, so it cannot be called from a
 * browser. Bootstrap the first admin from the CLI:
 *   npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'
 */
export const setRole = internalMutation({
  args: { email: v.string(), role: vRole },
  handler: async (ctx, { email, role }) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email.toLowerCase()))
      .first();
    if (!user) throw notFound("User (they must sign in once first)");
    await ctx.db.patch(user._id, { role });
    await writeAudit(ctx, {
      actorId: undefined,
      action: "user.role_set",
      targetTable: "users",
      targetId: user._id,
      detail: `role=${role} (via CLI)`,
    });
    return { userId: user._id, role };
  },
});
