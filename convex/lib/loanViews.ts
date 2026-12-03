import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { loanPhase } from "./dates";

/** Recent n8n activity on a loan (bonus: "Reminder sent 2 days ago"). */
export async function loanActivity(ctx: QueryCtx, loan: Doc<"loans">) {
  const events = await ctx.db
    .query("automationEvents")
    .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
    .collect();
  return events
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 5)
    .map((event) => ({
      _id: event._id,
      kind: event.kind,
      eventType: event.eventType,
      status: event.status,
      channel: event.channel,
      at: event.updatedAt,
    }));
}

/**
 * Shapes a loan for the UI. Only first names cross the boundary: no emails,
 * no Clerk ids. `viewer` decides which side's name is included.
 */
export async function loanView(
  ctx: QueryCtx,
  loan: Doc<"loans">,
  today: string,
  viewer: "borrower" | "owner" | "admin",
) {
  const [tool, owner, borrower, activity] = await Promise.all([
    ctx.db.get("tools", loan.toolId),
    viewer === "owner" ? null : ctx.db.get("users", loan.ownerId),
    viewer === "borrower" ? null : ctx.db.get("users", loan.borrowerId),
    loanActivity(ctx, loan),
  ]);
  return {
    _id: loan._id,
    _creationTime: loan._creationTime,
    tool: {
      _id: loan.toolId,
      name: tool?.name ?? "Removed listing",
      removed: tool?.status !== "active",
    },
    owner: owner ? { firstName: owner.firstName, trustedLender: owner.trustedLender } : null,
    borrower: borrower ? { firstName: borrower.firstName } : null,
    startDate: loan.startDate,
    endDate: loan.endDate,
    message: loan.message,
    status: loan.status,
    statusNote: loan.statusNote,
    phase: loanPhase(loan, today),
    decidedAt: loan.decidedAt,
    returnedAt: loan.returnedAt,
    activity,
  };
}
