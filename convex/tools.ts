import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { query } from "./_generated/server";
import { userMutation, userQuery } from "./lib/auth";
import { approvedLoansFor, availabilityFrom } from "./lib/availability";
import { writeAudit } from "./lib/audit";
import { LIMITS } from "./lib/constants";
import { todayIn } from "./lib/dates";
import { conflict, forbidden, invalid, notFound } from "./lib/errors";
import { enqueueLoanEvent } from "./lib/outbox";
import { vCategory, vCondition } from "./lib/validators";

const toolInput = {
  name: v.string(),
  category: vCategory,
  condition: vCondition,
  description: v.string(),
};

function cleanToolInput(input: { name: string; description: string }) {
  const name = input.name.trim().replace(/\s+/g, " ");
  const description = input.description.trim();
  if (name.length < LIMITS.toolName.min || name.length > LIMITS.toolName.max) {
    throw invalid(
      `Name must be ${LIMITS.toolName.min}-${LIMITS.toolName.max} characters.`,
    );
  }
  if (description.length > LIMITS.description.max) {
    throw invalid(`Description must be at most ${LIMITS.description.max} characters.`);
  }
  return { name, description };
}

/**
 * Public, unauthenticated list for the landing page.
 * Returns name and category only: no owner, condition, description or status.
 */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .order("desc")
      .take(100);
    return tools.map((tool) => ({ _id: tool._id, name: tool.name, category: tool.category }));
  },
});

/** Every active listing with live availability, for signed-in neighbors. */
export const browse = userQuery({
  args: { category: v.optional(vCategory) },
  handler: async (ctx, { category }) => {
    const today = todayIn();
    const tools = category
      ? await ctx.db
          .query("tools")
          .withIndex("by_status_category", (q) =>
            q.eq("status", "active").eq("category", category),
          )
          .order("desc")
          .take(200)
      : await ctx.db
          .query("tools")
          .withIndex("by_status", (q) => q.eq("status", "active"))
          .order("desc")
          .take(200);

    return await Promise.all(
      tools.map(async (tool) => {
        const [owner, approved, pending] = await Promise.all([
          ctx.db.get("users", tool.ownerId),
          approvedLoansFor(ctx, tool._id),
          ctx.db
            .query("loans")
            .withIndex("by_tool_status", (q) =>
              q.eq("toolId", tool._id).eq("status", "pending"),
            )
            .collect(),
        ]);
        return {
          _id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          // Neighbors see a first name and the trust badge, never contact details.
          owner: {
            firstName: owner?.firstName ?? "A neighbor",
            trustedLender: owner?.trustedLender ?? false,
          },
          isMine: tool.ownerId === ctx.user._id,
          availability: availabilityFrom(approved, today),
          bookedRanges: approved
            .filter((loan) => loan.endDate >= today)
            .map((loan) => ({ startDate: loan.startDate, endDate: loan.endDate })),
          myPendingRequest: pending.some((loan) => loan.borrowerId === ctx.user._id),
        };
      }),
    );
  },
});

/** The caller's own active listings, with request counts. */
export const myListings = userQuery({
  args: {},
  handler: async (ctx) => {
    const today = todayIn();
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner_status", (q) => q.eq("ownerId", ctx.user._id).eq("status", "active"))
      .order("desc")
      .collect();
    return await Promise.all(
      tools.map(async (tool) => {
        const [approved, pending] = await Promise.all([
          approvedLoansFor(ctx, tool._id),
          ctx.db
            .query("loans")
            .withIndex("by_tool_status", (q) =>
              q.eq("toolId", tool._id).eq("status", "pending"),
            )
            .collect(),
        ]);
        return {
          ...pick(tool),
          availability: availabilityFrom(approved, today),
          pendingRequests: pending.length,
        };
      }),
    );
  },
});

function pick(tool: Doc<"tools">) {
  return {
    _id: tool._id,
    _creationTime: tool._creationTime,
    name: tool.name,
    category: tool.category,
    condition: tool.condition,
    description: tool.description,
  };
}

export const create = userMutation({
  args: toolInput,
  handler: async (ctx, args) => {
    const { name, description } = cleanToolInput(args);
    const existing = await ctx.db
      .query("tools")
      .withIndex("by_owner_status", (q) => q.eq("ownerId", ctx.user._id).eq("status", "active"))
      .take(LIMITS.maxActiveListingsPerOwner);
    if (existing.length >= LIMITS.maxActiveListingsPerOwner) {
      throw conflict(`You can have up to ${LIMITS.maxActiveListingsPerOwner} listings.`);
    }
    return await ctx.db.insert("tools", {
      // The owner always comes from the verified session, never from the request.
      ownerId: ctx.user._id,
      name,
      description,
      category: args.category,
      condition: args.condition,
      status: "active",
    });
  },
});

/** Only the owner can edit a listing. Admins can remove listings but not rewrite them. */
export const update = userMutation({
  args: { toolId: v.id("tools"), ...toolInput },
  handler: async (ctx, { toolId, ...args }) => {
    const tool = await ctx.db.get("tools", toolId);
    if (!tool || tool.status !== "active") throw notFound("Listing");
    if (tool.ownerId !== ctx.user._id) throw forbidden("You can only edit your own listings.");
    const { name, description } = cleanToolInput(args);
    await ctx.db.patch("tools", toolId, {
      name,
      description,
      category: args.category,
      condition: args.condition,
    });
  },
});

/**
 * Owners can remove their own listings; admins can remove any listing.
 * Soft delete: loan history stays. Open requests and future bookings are
 * cancelled (and the borrowers told); a loan already underway stays so it can
 * still be marked returned.
 */
export const remove = userMutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const tool = await ctx.db.get("tools", toolId);
    if (!tool || tool.status !== "active") throw notFound("Listing");
    const isOwner = tool.ownerId === ctx.user._id;
    const isAdmin = ctx.user.role === "admin";
    if (!isOwner && !isAdmin) throw forbidden("You can only remove your own listings.");

    const now = Date.now();
    await ctx.db.patch("tools", toolId, {
      status: "removed",
      removedAt: now,
      removedBy: ctx.user._id,
    });

    const today = todayIn();
    const open = [
      ...(await ctx.db
        .query("loans")
        .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "pending"))
        .collect()),
      ...(await ctx.db
        .query("loans")
        .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
        .collect()
        .then((loans) => loans.filter((loan) => loan.startDate > today))),
    ];
    for (const loan of open) {
      await ctx.db.patch("loans", loan._id, {
        status: "cancelled",
        statusNote: "The listing was removed.",
        decidedAt: now,
      });
      await enqueueLoanEvent(ctx, loan, "request.cancelled", loan.borrowerId);
    }

    await writeAudit(ctx, {
      actorId: ctx.user._id,
      action: isOwner ? "tool.removed_by_owner" : "tool.removed_by_admin",
      targetTable: "tools",
      targetId: toolId,
      detail: open.length ? `cancelled ${open.length} open request(s)` : undefined,
    });
  },
});
