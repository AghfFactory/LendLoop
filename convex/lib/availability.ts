import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

export type Availability = {
  state: "available" | "on_loan" | "overdue";
  /** Due date of the loan that is underway, if any. */
  until?: string;
  /** Start of the next approved booking, if any. */
  nextBookingStart?: string;
};

/** Approved (not yet returned) loans for a tool, oldest start first. */
export async function approvedLoansFor(ctx: QueryCtx, toolId: Id<"tools">) {
  const loans = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .collect();
  return loans.sort((a, b) => a.startDate.localeCompare(b.startDate));
}

export function availabilityFrom(approved: Doc<"loans">[], today: string): Availability {
  const current = approved.find((loan) => loan.startDate <= today);
  const next = approved.find((loan) => loan.startDate > today);
  if (current) {
    return {
      state: current.endDate < today ? "overdue" : "on_loan",
      until: current.endDate,
      nextBookingStart: next?.startDate,
    };
  }
  return { state: "available", nextBookingStart: next?.startDate };
}
