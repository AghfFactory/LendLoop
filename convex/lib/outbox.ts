import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { LoanEventType } from "./constants";

/**
 * Record a loan event for n8n, in the same transaction as the change that
 * caused it. If the mutation rolls back, neither the event nor its delivery is
 * kept, and a committed change always has its event (transactional outbox).
 */
export async function enqueueLoanEvent(
  ctx: MutationCtx,
  loan: Doc<"loans">,
  type: LoanEventType,
  recipientId: Id<"users">,
): Promise<Id<"webhookOutbox">> {
  const outboxId = await ctx.db.insert("webhookOutbox", {
    type,
    loanId: loan._id,
    recipientId,
    status: "pending",
    attempts: 0,
    nextAttemptAt: Date.now(),
  });
  await ctx.scheduler.runAfter(0, internal.notifications.deliver, { outboxId });
  return outboxId;
}
