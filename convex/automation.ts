// Internal functions behind the HTTP endpoints n8n calls (see http.ts).
// They are internal, so only code on this deployment can run them, and the
// HTTP layer only calls them after checking the n8n signature.

import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, internalQuery } from "./_generated/server";
import { daysBetween, isValidDate } from "./lib/dates";
import { invalid } from "./lib/errors";
import { vAutomationKind, vAutomationStatus } from "./lib/validators";

export function reminderKey(loanId: Id<"loans">, date: string) {
  return `overdue_reminder:${loanId}:${date}`;
}

function appUrl() {
  return (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
}

/**
 * Approved loans past their return date that have not had a reminder today.
 * Each item has the idempotency key n8n must send back with the result, so a
 * second run on the same day skips loans already reminded.
 * Data minimisation: borrower email and first name, tool name and due date.
 */
export const overdueForReminders = internalQuery({
  args: { today: v.string(), limit: v.number() },
  handler: async (ctx, { today, limit }) => {
    const overdue = await ctx.db
      .query("loans")
      .withIndex("by_status_endDate", (q) => q.eq("status", "approved").lt("endDate", today))
      .take(limit);

    const loans = [];
    let alreadyReminded = 0;
    let noEmail = 0;
    for (const loan of overdue) {
      const key = reminderKey(loan._id, today);
      const existing = await ctx.db
        .query("automationEvents")
        .withIndex("by_key", (q) => q.eq("key", key))
        .unique();
      if (existing?.status === "sent") {
        alreadyReminded++;
        continue;
      }
      const borrower = await ctx.db.get("users", loan.borrowerId);
      if (!borrower?.email) {
        noEmail++;
        continue;
      }
      const tool = await ctx.db.get("tools", loan.toolId);
      loans.push({
        loanId: loan._id,
        reminderKey: key,
        borrower: { email: borrower.email, firstName: borrower.firstName },
        tool: { name: tool?.name ?? "a borrowed tool" },
        dueDate: loan.endDate,
        daysOverdue: daysBetween(loan.endDate, today),
        link: `${appUrl()}/requests`,
      });
    }
    return { asOf: today, count: loans.length, loans, skipped: { alreadyReminded, noEmail } };
  },
});

/**
 * Idempotent write-back from n8n: a notification or reminder was sent or failed.
 * The key identifies the attempt, not the HTTP request, so retries of the same
 * report never add rows:
 *   new key              -> insert             ("created")
 *   failed, now sent     -> update             ("updated", a retry worked)
 *   already sent / same  -> leave it           ("duplicate")
 */
export const recordEvent = internalMutation({
  args: {
    key: v.string(),
    loanId: v.string(),
    kind: vAutomationKind,
    status: vAutomationStatus,
    channel: v.string(),
    detail: v.optional(v.string()),
    executionId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const loanId = ctx.db.normalizeId("loans", args.loanId);
    const loan = loanId ? await ctx.db.get("loans", loanId) : null;
    if (!loanId || !loan) throw invalid("Unknown loan.");

    let eventType = undefined;
    if (args.kind === "overdue_reminder") {
      const match = /^overdue_reminder:([^:]+):(\d{4}-\d{2}-\d{2})$/.exec(args.key);
      if (!match || match[1] !== loanId || !isValidDate(match[2])) {
        throw invalid("Reminder key does not match the loan.");
      }
    } else {
      const match = /^request_notification:(.+)$/.exec(args.key);
      const outboxId = match ? ctx.db.normalizeId("webhookOutbox", match[1]) : null;
      const row = outboxId ? await ctx.db.get("webhookOutbox", outboxId) : null;
      if (!row || row.loanId !== loanId) throw invalid("Notification key does not match the loan.");
      eventType = row.type;
    }

    const now = Date.now();
    const detail = args.detail?.slice(0, 300);
    const channel = args.channel.slice(0, 40);
    const executionId = args.executionId?.slice(0, 64);
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .unique();

    if (!existing) {
      await ctx.db.insert("automationEvents", {
        key: args.key,
        loanId,
        kind: args.kind,
        eventType,
        status: args.status,
        channel,
        detail,
        executionId,
        reports: 1,
        updatedAt: now,
      });
      return "created" as const;
    }

    if (existing.status === "sent" || existing.status === args.status) {
      await ctx.db.patch("automationEvents", existing._id, { reports: existing.reports + 1 });
      return "duplicate" as const;
    }

    await ctx.db.patch("automationEvents", existing._id, {
      status: args.status,
      detail,
      executionId,
      reports: existing.reports + 1,
      updatedAt: now,
    });
    return "updated" as const;
  },
});

function safeHttpUrl(value: string | undefined) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    // Rendered as a link in the admin UI: never allow javascript: or data: URLs.
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** Reported by the n8n error workflow. Idempotent per execution. */
export const recordWorkflowFailure = internalMutation({
  args: {
    workflowName: v.string(),
    executionId: v.optional(v.string()),
    executionUrl: v.optional(v.string()),
    failedNode: v.optional(v.string()),
    message: v.string(),
  },
  handler: async (ctx, args) => {
    const key = `workflow_failure:${args.executionId ?? `${args.workflowName}:${args.message}`}`.slice(
      0,
      200,
    );
    const existing = await ctx.db
      .query("workflowFailures")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    if (existing) return "duplicate" as const;

    await ctx.db.insert("workflowFailures", {
      key,
      workflowName: args.workflowName.slice(0, 120),
      executionId: args.executionId?.slice(0, 64),
      executionUrl: safeHttpUrl(args.executionUrl),
      failedNode: args.failedNode?.slice(0, 120),
      message: args.message.slice(0, 500),
      occurredAt: Date.now(),
    });
    console.error(`n8n workflow failed: ${args.workflowName} (${args.failedNode}): ${args.message}`);
    return "created" as const;
  },
});
