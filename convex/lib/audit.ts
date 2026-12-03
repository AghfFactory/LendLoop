import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export async function writeAudit(
  ctx: MutationCtx,
  entry: {
    actorId: Id<"users"> | undefined;
    action: string;
    targetTable: string;
    targetId: string;
    detail?: string;
  },
) {
  await ctx.db.insert("auditLog", entry);
}
