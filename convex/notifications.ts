// Convex -> n8n delivery of loan events (the "request notification" workflow).
//
// Flow: a loan mutation writes a webhookOutbox row and schedules `deliver`.
// `deliver` claims the row (a lease, so two runs never send at once), signs a
// short-lived token carrying the minimal payload, and POSTs it to the n8n
// webhook. Network errors, timeouts, 408, 429 and 5xx are retried with
// backoff; after MAX_ATTEMPTS, or on any other 4xx, the row is marked failed
// and shows up in Admin > Automation, where an admin can retry it.
// A cron (crons.ts) picks up rows whose scheduled run was lost.

import { v } from "convex/values";
import { literals } from "convex-helpers/validators";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalAction, internalMutation, type QueryCtx } from "./_generated/server";
import { SIGNING } from "./lib/constants";
import { signToken } from "./lib/signing";

export const MAX_ATTEMPTS = 6;
const BACKOFF_MS = [30_000, 120_000, 600_000, 1_800_000, 7_200_000];
const LEASE_MS = 60_000;
const REQUEST_TIMEOUT_MS = 10_000;
const TOKEN_LIFETIME_SECONDS = 300;

function appUrl() {
  return (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
}

/**
 * The only data n8n receives about an event. Data minimisation: the
 * recipient's email and first name (to address the message), the other
 * person's first name, the tool name and the dates. Never the borrower's
 * free-text message, user ids or anyone else's contact details.
 */
async function buildPayload(ctx: QueryCtx, row: Doc<"webhookOutbox">) {
  const loan = await ctx.db.get("loans", row.loanId);
  const recipient = await ctx.db.get("users", row.recipientId);
  if (!loan || !recipient) return { error: "Loan or recipient no longer exists." } as const;
  if (!recipient.email) return { error: "Recipient has no verified email address." } as const;

  const recipientIsOwner = recipient._id === loan.ownerId;
  const [tool, counterpart] = await Promise.all([
    ctx.db.get("tools", loan.toolId),
    ctx.db.get("users", recipientIsOwner ? loan.borrowerId : loan.ownerId),
  ]);

  return {
    data: {
      eventId: row._id,
      type: row.type,
      occurredAt: new Date(row._creationTime).toISOString(),
      recipient: {
        email: recipient.email,
        firstName: recipient.firstName,
        role: recipientIsOwner ? "lender" : "borrower",
      },
      counterpart: { firstName: counterpart?.firstName ?? "A neighbor" },
      tool: { name: tool?.name ?? "a tool" },
      loan: {
        id: loan._id,
        startDate: loan.startDate,
        endDate: loan.endDate,
        note: loan.statusNote ?? null,
      },
      link: `${appUrl()}${recipientIsOwner ? "/incoming" : "/requests"}`,
    },
  } as const;
}

export const claim = internalMutation({
  args: { outboxId: v.id("webhookOutbox") },
  handler: async (ctx, { outboxId }) => {
    const row = await ctx.db.get("webhookOutbox", outboxId);
    if (!row) return null;
    const now = Date.now();
    const claimable =
      row.status === "pending" ||
      (row.status === "sending" && (row.leaseExpiresAt ?? 0) < now);
    if (!claimable) return null;

    const payload = await buildPayload(ctx, row);
    if ("error" in payload) {
      await ctx.db.patch("webhookOutbox", outboxId, {
        status: "failed",
        lastError: payload.error,
        nextAttemptAt: undefined,
        leaseExpiresAt: undefined,
      });
      return null;
    }

    await ctx.db.patch("webhookOutbox", outboxId, {
      status: "sending",
      attempts: row.attempts + 1,
      leaseExpiresAt: now + LEASE_MS,
      nextAttemptAt: undefined,
    });
    return { attempt: row.attempts + 1, data: payload.data };
  },
});

export const settle = internalMutation({
  args: {
    outboxId: v.id("webhookOutbox"),
    outcome: literals("delivered", "retry", "failed"),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { outboxId, outcome, error }) => {
    const row = await ctx.db.get("webhookOutbox", outboxId);
    if (!row || row.status !== "sending") return;
    const now = Date.now();
    const lastError = error?.slice(0, 300);

    if (outcome === "delivered") {
      await ctx.db.patch("webhookOutbox", outboxId, {
        status: "delivered",
        deliveredAt: now,
        leaseExpiresAt: undefined,
        lastError: undefined,
      });
      return;
    }

    if (outcome === "retry" && row.attempts < MAX_ATTEMPTS) {
      const delay = BACKOFF_MS[Math.min(row.attempts - 1, BACKOFF_MS.length - 1)];
      await ctx.db.patch("webhookOutbox", outboxId, {
        status: "pending",
        nextAttemptAt: now + delay,
        leaseExpiresAt: undefined,
        lastError,
      });
      await ctx.scheduler.runAfter(delay, internal.notifications.deliver, { outboxId });
      return;
    }

    const reason =
      outcome === "retry" ? `${lastError} (gave up after ${row.attempts} attempts)` : lastError;
    await ctx.db.patch("webhookOutbox", outboxId, {
      status: "failed",
      leaseExpiresAt: undefined,
      nextAttemptAt: undefined,
      lastError: reason?.slice(0, 300),
    });
    console.error(`Webhook delivery ${outboxId} (${row.type}) failed: ${reason}`);
  },
});

export const deliver = internalAction({
  args: { outboxId: v.id("webhookOutbox") },
  handler: async (ctx, { outboxId }) => {
    const claimed = await ctx.runMutation(internal.notifications.claim, { outboxId });
    if (!claimed) return;

    const url = process.env.N8N_REQUEST_WEBHOOK_URL;
    const secret = process.env.CONVEX_TO_N8N_SIGNING_SECRET;
    if (!url || !secret) {
      await ctx.runMutation(internal.notifications.settle, {
        outboxId,
        outcome: "failed",
        error: "n8n is not configured (N8N_REQUEST_WEBHOOK_URL / CONVEX_TO_N8N_SIGNING_SECRET).",
      });
      return;
    }

    let outcome: "delivered" | "retry" | "failed";
    let error: string | undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const iat = Math.floor(Date.now() / 1000);
      const token = await signToken(
        {
          iss: SIGNING.convexIssuer,
          aud: SIGNING.n8nAudience,
          scope: SIGNING.scopes.requestEvents,
          iat,
          exp: iat + TOKEN_LIFETIME_SECONDS,
          jti: outboxId,
          data: claimed.data,
        },
        secret,
      );
      const response = await fetch(url, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        // The body is informational only; n8n acts on the signed claims.
        body: JSON.stringify({ eventId: outboxId }),
        signal: controller.signal,
      });
      if (response.ok) {
        outcome = "delivered";
      } else if (response.status === 408 || response.status === 429 || response.status >= 500) {
        outcome = "retry";
        error = `n8n responded ${response.status}`;
      } else {
        outcome = "failed";
        error = `n8n rejected the event (HTTP ${response.status}). Check the webhook URL and signing secret.`;
      }
    } catch (e) {
      outcome = "retry";
      error =
        e instanceof Error && e.name === "AbortError"
          ? `Timed out after ${REQUEST_TIMEOUT_MS / 1000}s`
        : `Network error: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      clearTimeout(timer);
    }

    await ctx.runMutation(internal.notifications.settle, { outboxId, outcome, error });
  },
});

/** Cron safety net: re-run deliveries whose scheduled run was lost or whose lease expired. */
export const sweep = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const stalePending = (
      await ctx.db
        .query("webhookOutbox")
        .withIndex("by_status", (q) => q.eq("status", "pending"))
        .take(100)
    ).filter((row) => (row.nextAttemptAt ?? 0) < now - 5 * 60_000);
    const expiredLeases = (
      await ctx.db
        .query("webhookOutbox")
        .withIndex("by_status", (q) => q.eq("status", "sending"))
        .take(100)
    ).filter((row) => (row.leaseExpiresAt ?? 0) < now);

    for (const row of [...stalePending, ...expiredLeases]) {
      await ctx.scheduler.runAfter(0, internal.notifications.deliver, { outboxId: row._id });
    }
    return { rescheduled: stalePending.length + expiredLeases.length };
  },
});
