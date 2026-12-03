// Admin-only functions. Every one is built with adminQuery/adminMutation, so
// the role check runs on the server whatever the UI shows.
// (Removing any listing is tools.remove, which allows owners and admins.)

import { v } from "convex/values";
import { internal } from "./_generated/api";
import { adminMutation, adminQuery } from "./lib/auth";
import { writeAudit } from "./lib/audit";
import { todayIn } from "./lib/dates";
import { conflict, notFound } from "./lib/errors";
import { loanView } from "./lib/loanViews";
import { enqueueLoanEvent } from "./lib/outbox";
import { vLoanStatus } from "./lib/validators";

/** All loans and requests, newest first, optionally filtered by stored status. */
export const allLoans = adminQuery({
  args: { status: v.optional(vLoanStatus) },
  handler: async (ctx, { status }) => {
    const today = todayIn();
    const loans = status
      ? await ctx.db
          .query("loans")
          .withIndex("by_status_endDate", (q) => q.eq("status", status))
          .order("desc")
          .take(200)
      : await ctx.db.query("loans").order("desc").take(200);
    return await Promise.all(loans.map((loan) => loanView(ctx, loan, today, "admin")));
  },
});

/** Members, without contact details: admins act on names, not emails. */
export const members = adminQuery({
  args: {},
  handler: async (ctx) => {
    const users = await ctx.db.query("users").order("desc").take(500);
    return await Promise.all(
      users.map(async (user) => {
        const listings = await ctx.db
          .query("tools")
          .withIndex("by_owner_status", (q) => q.eq("ownerId", user._id).eq("status", "active"))
          .collect();
        return {
          _id: user._id,
          _creationTime: user._creationTime,
          firstName: user.firstName,
          role: user.role,
          trustedLender: user.trustedLender,
          activeListings: listings.length,
          isMe: user._id === ctx.user._id,
        };
      }),
    );
  },
});

export const setTrustedLender = adminMutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    const user = await ctx.db.get("users", userId);
    if (!user) throw notFound("Member");
    if (user.trustedLender === trusted) return;
    await ctx.db.patch("users", userId, { trustedLender: trusted });
    await writeAudit(ctx, {
      actorId: ctx.user._id,
      action: trusted ? "user.trusted_lender_granted" : "user.trusted_lender_revoked",
      targetTable: "users",
      targetId: userId,
    });
  },
});

/** Delivery health for the n8n integration: nothing should fail silently. */
export const automationHealth = adminQuery({
  args: {},
  handler: async (ctx) => {
    const byStatus = async (status: "pending" | "sending" | "failed") =>
      await ctx.db
        .query("webhookOutbox")
        .withIndex("by_status", (q) => q.eq("status", status))
        .order("desc")
        .take(100);

    const [pending, sending, failed, workflowFailures, failedEvents, audit] = await Promise.all([
      byStatus("pending"),
      byStatus("sending"),
      byStatus("failed"),
      ctx.db.query("workflowFailures").order("desc").take(20),
      ctx.db
        .query("automationEvents")
        .order("desc")
        .take(200)
        .then((rows) =>
          rows.filter((row) => row.status === "failed" && !row.resentAt).slice(0, 20),
        ),
      ctx.db.query("auditLog").order("desc").take(20),
    ]);

    const actorIds = [...new Set(audit.flatMap((entry) => (entry.actorId ? [entry.actorId] : [])))];
    const actors = new Map(
      await Promise.all(
        actorIds.map(async (id) => [id, (await ctx.db.get("users", id))?.firstName] as const),
      ),
    );

    return {
      counts: { pending: pending.length, sending: sending.length, failed: failed.length },
      failedDeliveries: failed.slice(0, 20).map((row) => ({
        _id: row._id,
        _creationTime: row._creationTime,
        type: row.type,
        loanId: row.loanId,
        attempts: row.attempts,
        lastError: row.lastError,
      })),
      workflowFailures: workflowFailures.map((row) => ({
        _id: row._id,
        workflowName: row.workflowName,
        failedNode: row.failedNode,
        message: row.message,
        executionUrl: row.executionUrl,
        occurredAt: row.occurredAt,
      })),
      failedEvents: failedEvents.map((row) => ({
        _id: row._id,
        kind: row.kind,
        eventType: row.eventType,
        loanId: row.loanId,
        detail: row.detail,
        updatedAt: row.updatedAt,
      })),
      audit: audit.map((entry) => ({
        _id: entry._id,
        _creationTime: entry._creationTime,
        action: entry.action,
        actor: entry.actorId ? (actors.get(entry.actorId) ?? "Unknown") : "CLI",
        targetTable: entry.targetTable,
        detail: entry.detail,
      })),
      today: todayIn(),
    };
  },
});

/** Re-queue a dead-lettered webhook delivery once the cause is fixed. */
export const retryDelivery = adminMutation({
  args: { outboxId: v.id("webhookOutbox") },
  handler: async (ctx, { outboxId }) => {
    const row = await ctx.db.get("webhookOutbox", outboxId);
    if (!row) throw notFound("Delivery");
    if (row.status !== "failed") throw conflict("Only failed deliveries can be retried.");
    await ctx.db.patch("webhookOutbox", outboxId, {
      status: "pending",
      attempts: 0,
      nextAttemptAt: Date.now(),
    });
    await ctx.scheduler.runAfter(0, internal.notifications.deliver, { outboxId });
    await writeAudit(ctx, {
      actorId: ctx.user._id,
      action: "webhook.retried",
      targetTable: "webhookOutbox",
      targetId: outboxId,
    });
  },
});

/**
 * Send a notification again after n8n reported that the email failed.
 * n8n drops event ids it has already seen, so the resend is a new event with
 * its own id and idempotency key. The failed attempt stays in the loan's history.
 * (Failed overdue reminders need no button: the next run of the daily
 * workflow picks them up again.)
 */
export const resendNotification = adminMutation({
  args: { eventId: v.id("automationEvents") },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.db.get("automationEvents", eventId);
    if (!event) throw notFound("Notification");
    if (event.kind !== "request_notification" || event.status !== "failed") {
      throw conflict("Only failed notifications can be resent.");
    }
    if (event.resentAt) throw conflict("This notification was already resent.");

    const originalId = ctx.db.normalizeId(
      "webhookOutbox",
      event.key.slice("request_notification:".length),
    );
    const original = originalId ? await ctx.db.get("webhookOutbox", originalId) : null;
    const loan = await ctx.db.get("loans", event.loanId);
    if (!original || !loan) throw notFound("Original event");

    const outboxId = await enqueueLoanEvent(ctx, loan, original.type, original.recipientId);
    await ctx.db.patch("automationEvents", eventId, { resentAt: Date.now() });
    await writeAudit(ctx, {
      actorId: ctx.user._id,
      action: "notification.resent",
      targetTable: "webhookOutbox",
      targetId: outboxId,
      detail: `resend of ${originalId}`,
    });
    return outboxId;
  },
});
