// Demo data for local development. Internal functions, so only callable from
// the CLI or dashboard:
//   npx convex run seed:demo
//   npx convex run seed:makeOverdue '{"loanId":"<an approved loan id>"}'

import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation } from "./_generated/server";
import type { Category, Condition } from "./lib/constants";
import { addDays, todayIn } from "./lib/dates";
import { conflict, notFound } from "./lib/errors";

const NEIGHBOURS = [
  { firstName: "Maya", email: "maya@example.com", trustedLender: true },
  { firstName: "Jonah", email: "jonah@example.com", trustedLender: false },
  { firstName: "Priya", email: "priya@example.com", trustedLender: false },
];

const TOOLS: Array<{
  owner: number;
  name: string;
  category: Category;
  condition: Condition;
  description: string;
}> = [
  { owner: 0, name: "Cordless drill (18V)", category: "power_tools", condition: "good", description: "Two batteries and a basic bit set. Charger included." },
  { owner: 0, name: "Extension ladder, 6 m", category: "ladders", condition: "fair", description: "Heavy but solid. You'll need a car to move it." },
  { owner: 0, name: "Pasta machine", category: "kitchen", condition: "like_new", description: "Hand-cranked, clamps to most counters." },
  { owner: 1, name: "Two-person tent", category: "camping", condition: "good", description: "Packs small. Footprint and pegs in the bag." },
  { owner: 1, name: "Hedge trimmer", category: "garden", condition: "well_used", description: "Electric, 10 m cable. Blades sharpened last spring." },
  { owner: 1, name: "Socket set", category: "hand_tools", condition: "good", description: "Metric and imperial, 1/4\" and 3/8\" drive." },
  { owner: 2, name: "Carpet cleaner", category: "cleaning", condition: "good", description: "Bring your own detergent. Empty the tank after use, please." },
  { owner: 2, name: "Camping stove", category: "camping", condition: "like_new", description: "Single burner, takes standard gas canisters." },
  { owner: 2, name: "Circular saw", category: "power_tools", condition: "fair", description: "Blade guard works. Safety glasses included." },
];

export const demo = internalMutation({
  args: {},
  handler: async (ctx) => {
    const existing = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", "seed|maya"))
      .unique();
    if (existing) throw conflict("Demo data is already loaded.");

    const userIds: Id<"users">[] = [];
    for (const n of NEIGHBOURS) {
      userIds.push(
        await ctx.db.insert("users", {
          tokenIdentifier: `seed|${n.firstName.toLowerCase()}`,
          firstName: n.firstName,
          email: n.email,
          role: "user",
          trustedLender: n.trustedLender,
        }),
      );
    }

    const toolIds: Id<"tools">[] = [];
    for (const t of TOOLS) {
      toolIds.push(
        await ctx.db.insert("tools", {
          ownerId: userIds[t.owner],
          name: t.name,
          category: t.category,
          condition: t.condition,
          description: t.description,
          status: "active",
        }),
      );
    }

    const today = todayIn();
    // Jonah has had Maya's ladder since last week and it was due back two days ago:
    // the daily n8n workflow will send Jonah a reminder.
    await ctx.db.insert("loans", {
      toolId: toolIds[1],
      ownerId: userIds[0],
      borrowerId: userIds[1],
      startDate: addDays(today, -7),
      endDate: addDays(today, -2),
      status: "approved",
      decidedAt: Date.now(),
    });
    // Priya has the tent next weekend.
    await ctx.db.insert("loans", {
      toolId: toolIds[3],
      ownerId: userIds[1],
      borrowerId: userIds[2],
      startDate: addDays(today, 5),
      endDate: addDays(today, 7),
      status: "approved",
      decidedAt: Date.now(),
    });

    return { users: userIds.length, tools: toolIds.length, loans: 2 };
  },
});

/** Shift an approved loan into the past so it is overdue (to try the reminder workflow). */
export const makeOverdue = internalMutation({
  args: { loanId: v.id("loans"), daysOverdue: v.optional(v.number()) },
  handler: async (ctx, { loanId, daysOverdue = 1 }) => {
    const loan = await ctx.db.get("loans", loanId);
    if (!loan) throw notFound("Loan");
    if (loan.status !== "approved") throw conflict("Only approved loans can be made overdue.");
    const today = todayIn();
    await ctx.db.patch("loans", loanId, {
      startDate: addDays(today, -(daysOverdue + 3)),
      endDate: addDays(today, -daysOverdue),
    });
    return { endDate: addDays(today, -daysOverdue) };
  },
});
