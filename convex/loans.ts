import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { userMutation, userQuery } from "./lib/auth";
import { approvedLoansFor } from "./lib/availability";
import { LIMITS } from "./lib/constants";
import { addDays, daysBetween, isValidDate, rangesOverlap, todayIn } from "./lib/dates";
import { conflict, forbidden, invalid, notFound } from "./lib/errors";
import { loanView } from "./lib/loanViews";
import { enqueueLoanEvent } from "./lib/outbox";

function validateDates(startDate: string, endDate: string, today: string) {
  if (!isValidDate(startDate) || !isValidDate(endDate)) {
    throw invalid("Dates must be valid calendar dates.");
  }
  if (endDate < startDate) throw invalid("The return date must be on or after the start date.");
  // One day of slack so someone a few timezones behind the server can still pick "today".
  if (startDate < addDays(today, -1)) throw invalid("The start date can't be in the past.");
  if (startDate > addDays(today, LIMITS.maxLeadDays)) {
    throw invalid(`Requests can start at most ${LIMITS.maxLeadDays} days ahead.`);
  }
  if (daysBetween(startDate, endDate) + 1 > LIMITS.maxLoanDays) {
    throw invalid(`Loans can last at most ${LIMITS.maxLoanDays} days.`);
  }
}

/** Load a loan and check the caller is on the expected side of it. */
async function loadLoanFor(
  ctx: MutationCtx & { user: Doc<"users"> },
  loanId: Id<"loans">,
  side: "owner" | "borrower",
) {
  const loan = await ctx.db.get("loans", loanId);
  if (!loan) throw notFound("Request");
  const allowed = side === "owner" ? loan.ownerId : loan.borrowerId;
  if (allowed !== ctx.user._id) {
    throw forbidden(
      side === "owner"
        ? "Only the tool's owner can do that."
        : "Only the person who asked to borrow can do that.",
    );
  }
  return loan;
}

export const request = userMutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
    message: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const tool = await ctx.db.get("tools", args.toolId);
    if (!tool || tool.status !== "active") throw notFound("Listing");
    if (tool.ownerId === ctx.user._id) throw invalid("You can't borrow your own tool.");

    const today = todayIn();
    validateDates(args.startDate, args.endDate, today);
    const message = args.message?.trim() || undefined;
    if (message && message.length > LIMITS.requestMessage.max) {
      throw invalid(`Message must be at most ${LIMITS.requestMessage.max} characters.`);
    }

    const pendingForTool = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", "pending"))
      .collect();
    if (pendingForTool.some((loan) => loan.borrowerId === ctx.user._id)) {
      throw conflict("You already have an open request for this tool.");
    }

    const myOpen = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", ctx.user._id))
      .filter((q) => q.eq(q.field("status"), "pending"))
      .take(LIMITS.maxPendingRequestsPerBorrower);
    if (myOpen.length >= LIMITS.maxPendingRequestsPerBorrower) {
      throw conflict("You have too many open requests. Wait for some answers first.");
    }

    const wanted = { startDate: args.startDate, endDate: args.endDate };
    const booked = await approvedLoansFor(ctx, tool._id);
    if (booked.some((loan) => rangesOverlap(loan, wanted))) {
      throw conflict("Those dates are already booked. Pick different dates.");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId: tool._id,
      ownerId: tool.ownerId,
      borrowerId: ctx.user._id,
      startDate: args.startDate,
      endDate: args.endDate,
      message,
      status: "pending",
    });
    const loan = (await ctx.db.get("loans", loanId))!;
    await enqueueLoanEvent(ctx, loan, "request.created", tool.ownerId);
    return loanId;
  },
});

export const approve = userMutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await loadLoanFor(ctx, loanId, "owner");
    if (loan.status !== "pending") throw conflict("This request is no longer pending.");
    const today = todayIn();
    if (loan.endDate < today) throw conflict("These dates have already passed. Decline it instead.");
    const tool = await ctx.db.get("tools", loan.toolId);
    if (!tool || tool.status !== "active") throw conflict("This listing was removed.");

    const booked = await approvedLoansFor(ctx, loan.toolId);
    if (booked.some((other) => rangesOverlap(other, loan))) {
      throw conflict("These dates overlap a loan you already approved.");
    }

    const now = Date.now();
    await ctx.db.patch("loans", loan._id, { status: "approved", decidedAt: now });
    await enqueueLoanEvent(ctx, loan, "request.approved", loan.borrowerId);

    // Other requests for the same dates can no longer be met: close them now
    // rather than leave the borrowers waiting.
    const competing = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", loan.toolId).eq("status", "pending"))
      .collect();
    for (const other of competing) {
      if (other._id === loan._id || !rangesOverlap(other, loan)) continue;
      await ctx.db.patch("loans", other._id, {
        status: "declined",
        statusNote: "Those dates were booked by another neighbor.",
        decidedAt: now,
      });
      await enqueueLoanEvent(ctx, other, "request.declined", other.borrowerId);
    }
  },
});

export const decline = userMutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await loadLoanFor(ctx, loanId, "owner");
    if (loan.status !== "pending") throw conflict("This request is no longer pending.");
    await ctx.db.patch("loans", loan._id, { status: "declined", decidedAt: Date.now() });
    await enqueueLoanEvent(ctx, loan, "request.declined", loan.borrowerId);
  },
});

/** Borrowers can withdraw a request, or cancel an approved loan before it starts. */
export const cancel = userMutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await loadLoanFor(ctx, loanId, "borrower");
    const today = todayIn();
    const cancellable =
      loan.status === "pending" || (loan.status === "approved" && loan.startDate > today);
    if (!cancellable) throw conflict("This request can no longer be cancelled.");
    await ctx.db.patch("loans", loan._id, { status: "cancelled", decidedAt: Date.now() });
    await enqueueLoanEvent(ctx, loan, "request.cancelled", loan.ownerId);
  },
});

/** The lender confirms they have the tool back. Ends the loan and stops reminders. */
export const markReturned = userMutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await loadLoanFor(ctx, loanId, "owner");
    if (loan.status !== "approved") throw conflict("Only an active loan can be marked returned.");
    if (loan.startDate > todayIn()) {
      throw conflict("This loan hasn't started yet. Ask the borrower to cancel it instead.");
    }
    await ctx.db.patch("loans", loan._id, { status: "returned", returnedAt: Date.now() });
    await enqueueLoanEvent(ctx, loan, "loan.returned", loan.borrowerId);
  },
});

/** "My requests": everything the caller has asked to borrow. */
export const myRequests = userQuery({
  args: {},
  handler: async (ctx) => {
    const today = todayIn();
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", ctx.user._id))
      .order("desc")
      .take(100);
    return await Promise.all(loans.map((loan) => loanView(ctx, loan, today, "borrower")));
  },
});

/** "Incoming requests": requests and loans on the caller's tools. */
export const incoming = userQuery({
  args: {},
  handler: async (ctx) => {
    const today = todayIn();
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", ctx.user._id))
      .order("desc")
      .take(100);
    return await Promise.all(loans.map((loan) => loanView(ctx, loan, today, "owner")));
  },
});
