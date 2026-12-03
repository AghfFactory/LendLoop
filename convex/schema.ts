import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  vAutomationKind,
  vAutomationStatus,
  vCategory,
  vCondition,
  vDate,
  vLoanEventType,
  vLoanStatus,
  vOutboxStatus,
  vRole,
} from "./lib/validators";

export default defineSchema({
  /**
   * One row per signed-in person, keyed by the Clerk token identifier.
   * Data minimisation: only a first name (shown to neighbors) and an email
   * (used only to send notifications) are stored. No phone, address or avatar.
   */
  users: defineTable({
    tokenIdentifier: v.string(),
    firstName: v.string(),
    email: v.optional(v.string()),
    role: vRole,
    trustedLender: v.boolean(),
    /**
     * Where firstName came from: the Clerk token, the user's own choice, or a
     * placeholder until they choose one. Never the email address.
     */
    nameSource: v.optional(
      v.union(v.literal("token"), v.literal("user"), v.literal("placeholder")),
    ),
  })
    .index("by_token", ["tokenIdentifier"])
    .index("by_email", ["email"]),

  /** A tool someone is willing to lend. Removal is a soft delete so loan history stays intact. */
  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: vCategory,
    condition: vCondition,
    description: v.string(),
    status: v.union(v.literal("active"), v.literal("removed")),
    removedAt: v.optional(v.number()),
    removedBy: v.optional(v.id("users")),
  })
    .index("by_status", ["status"])
    .index("by_status_category", ["status", "category"])
    .index("by_owner_status", ["ownerId", "status"]),

  /**
   * A borrow request. Once approved it is the loan itself.
   * ownerId is copied from the tool so "incoming requests" is one index read
   * and every authorization check is a plain id comparison.
   */
  loans: defineTable({
    toolId: v.id("tools"),
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: vDate,
    endDate: vDate,
    message: v.optional(v.string()),
    status: vLoanStatus,
    /** Short system-generated reason, e.g. why a request was auto-declined. */
    statusNote: v.optional(v.string()),
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
  })
    .index("by_borrower", ["borrowerId"])
    .index("by_owner", ["ownerId"])
    .index("by_tool_status", ["toolId", "status"])
    .index("by_status_endDate", ["status", "endDate"]),

  /**
   * Transactional outbox for Convex -> n8n webhook calls. A row is written in
   * the same transaction as the loan change, then a scheduled action delivers
   * it with retries. No personal data is stored here: the signed payload is
   * built at send time from the loan. The row id doubles as the event id
   * (the token's `jti`), which n8n uses to drop duplicate deliveries.
   */
  webhookOutbox: defineTable({
    type: vLoanEventType,
    loanId: v.id("loans"),
    recipientId: v.id("users"),
    status: vOutboxStatus,
    attempts: v.number(),
    nextAttemptAt: v.optional(v.number()),
    leaseExpiresAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
    deliveredAt: v.optional(v.number()),
  })
    .index("by_status", ["status"])
    .index("by_loan", ["loanId"]),

  /**
   * What n8n reports back (a notification or reminder sent or failed).
   * `key` is the idempotency key: retries update the same row instead of
   * adding another one.
   */
  automationEvents: defineTable({
    key: v.string(),
    loanId: v.id("loans"),
    kind: vAutomationKind,
    eventType: v.optional(vLoanEventType),
    status: vAutomationStatus,
    channel: v.string(),
    detail: v.optional(v.string()),
    executionId: v.optional(v.string()),
    reports: v.number(),
    updatedAt: v.number(),
    /** Set when an admin resent a failed notification (as a new event). */
    resentAt: v.optional(v.number()),
  })
    .index("by_key", ["key"])
    .index("by_loan", ["loanId"]),

  /** Failed n8n runs, reported by the n8n error workflow, so admins can see them in the app. */
  workflowFailures: defineTable({
    key: v.string(),
    workflowName: v.string(),
    executionId: v.optional(v.string()),
    executionUrl: v.optional(v.string()),
    failedNode: v.optional(v.string()),
    message: v.string(),
    occurredAt: v.number(),
  }).index("by_key", ["key"]),

  /** Append-only record of privileged actions (admin actions, listing removals). */
  auditLog: defineTable({
    actorId: v.optional(v.id("users")),
    action: v.string(),
    targetTable: v.string(),
    targetId: v.string(),
    detail: v.optional(v.string()),
  }),
});
