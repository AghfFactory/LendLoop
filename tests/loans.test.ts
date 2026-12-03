import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import { expectAppError, isoDate, listTool, newTest, signIn } from "./setup";

describe("borrowing rules", () => {
  test("dates are validated on the server", async () => {
    const t = newTest();
    const { as: maya } = await signIn(t, "Maya");
    const { as: jonah } = await signIn(t, "Jonah");
    const toolId = await listTool(maya);
    const ask = (startDate: string, endDate: string) =>
      jonah.mutation(api.loans.request, { toolId, startDate, endDate });

    await expectAppError(ask(isoDate(-5), isoDate(-3)), "INVALID");
    await expectAppError(ask(isoDate(3), isoDate(1)), "INVALID");
    await expectAppError(ask(isoDate(1), isoDate(40)), "INVALID");
    await expectAppError(ask("2026-02-30", "2026-03-01"), "INVALID");
  });

  test("approving books the dates and auto-declines overlapping requests", async () => {
    const t = newTest();
    const { as: maya } = await signIn(t, "Maya");
    const { as: jonah } = await signIn(t, "Jonah");
    const { as: priya } = await signIn(t, "Priya");
    const toolId = await listTool(maya);

    const jonahLoan = await jonah.mutation(api.loans.request, {
      toolId,
      startDate: isoDate(1),
      endDate: isoDate(3),
    });
    const priyaLoan = await priya.mutation(api.loans.request, {
      toolId,
      startDate: isoDate(2),
      endDate: isoDate(4),
    });
    await maya.mutation(api.loans.approve, { loanId: jonahLoan });

    const priyaView = (await priya.query(api.loans.myRequests, {}))[0];
    expect(priyaView._id).toBe(priyaLoan);
    expect(priyaView.status).toBe("declined");
    expect(priyaView.statusNote).toMatch(/booked by another/);

    // Booked dates can't be requested again.
    await expectAppError(
      priya.mutation(api.loans.request, { toolId, startDate: isoDate(3), endDate: isoDate(5) }),
      "CONFLICT",
    );
    // Non-overlapping dates are fine.
    await priya.mutation(api.loans.request, { toolId, startDate: isoDate(4), endDate: isoDate(5) });

    const [tool] = await priya.query(api.tools.browse, {});
    expect(tool.bookedRanges).toEqual([{ startDate: isoDate(1), endDate: isoDate(3) }]);
    expect(tool.availability.nextBookingStart).toBe(isoDate(1));
  });

  test("one open request per tool per borrower", async () => {
    const t = newTest();
    const { as: maya } = await signIn(t, "Maya");
    const { as: jonah } = await signIn(t, "Jonah");
    const toolId = await listTool(maya);
    await jonah.mutation(api.loans.request, { toolId, startDate: isoDate(1), endDate: isoDate(2) });
    await expectAppError(
      jonah.mutation(api.loans.request, { toolId, startDate: isoDate(5), endDate: isoDate(6) }),
      "CONFLICT",
    );
  });

  test("every status change queues one notification for the right person", async () => {
    const t = newTest();
    const { as: maya, userId: mayaId } = await signIn(t, "Maya");
    const { as: jonah, userId: jonahId } = await signIn(t, "Jonah");
    const toolId = await listTool(maya);

    const loanId = await jonah.mutation(api.loans.request, {
      toolId,
      startDate: isoDate(0),
      endDate: isoDate(1),
      message: "For the weekend, thanks!",
    });
    await maya.mutation(api.loans.approve, { loanId });
    await maya.mutation(api.loans.markReturned, { loanId });

    const outbox = await t.run((ctx) => ctx.db.query("webhookOutbox").collect());
    expect(outbox.map((row) => [row.type, row.recipientId])).toEqual([
      ["request.created", mayaId],
      ["request.approved", jonahId],
      ["loan.returned", jonahId],
    ]);
  });

  test("removing a listing cancels open requests and tells the borrowers", async () => {
    const t = newTest();
    const { as: maya } = await signIn(t, "Maya");
    const { as: jonah, userId: jonahId } = await signIn(t, "Jonah");
    const toolId = await listTool(maya);
    await jonah.mutation(api.loans.request, { toolId, startDate: isoDate(2), endDate: isoDate(3) });
    await maya.mutation(api.tools.remove, { toolId });

    const [request] = await jonah.query(api.loans.myRequests, {});
    expect(request.status).toBe("cancelled");
    expect(request.tool.removed).toBe(true);
    const outbox = await t.run((ctx) => ctx.db.query("webhookOutbox").collect());
    expect(outbox.at(-1)).toMatchObject({ type: "request.cancelled", recipientId: jonahId });
  });

  test("a loan cannot be returned before it starts", async () => {
    const t = newTest();
    const { as: maya } = await signIn(t, "Maya");
    const { as: jonah } = await signIn(t, "Jonah");
    const toolId = await listTool(maya);
    const loanId = await jonah.mutation(api.loans.request, {
      toolId,
      startDate: isoDate(3),
      endDate: isoDate(4),
    });
    await maya.mutation(api.loans.approve, { loanId });
    await expectAppError(maya.mutation(api.loans.markReturned, { loanId }), "CONFLICT");
    // ...but the borrower can still cancel it.
    await jonah.mutation(api.loans.cancel, { loanId });
  });
});
