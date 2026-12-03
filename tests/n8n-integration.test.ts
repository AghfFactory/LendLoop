import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { SIGNING } from "../convex/lib/constants";
import { signToken, verifyToken } from "../convex/lib/signing";
import { SECRETS, expectAppError, isoDate, listTool, newTest, signIn, type T } from "./setup";

beforeEach(() => {
  vi.stubEnv("N8N_TO_CONVEX_SIGNING_SECRET", SECRETS.n8nToConvex);
  vi.stubEnv("CONVEX_TO_N8N_SIGNING_SECRET", SECRETS.convexToN8n);
  vi.stubEnv("N8N_REQUEST_WEBHOOK_URL", "https://n8n.test/webhook/lendloop/request-events");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** A token exactly like the n8n JWT node produces. */
async function n8nToken(scope: string, data?: unknown, secret = SECRETS.n8nToConvex) {
  const iat = Math.floor(Date.now() / 1000);
  return signToken(
    { iss: SIGNING.n8nIssuer, aud: SIGNING.convexAudience, scope, iat, exp: iat + 300, data },
    secret,
  );
}

async function post(t: T, path: string, token: string) {
  const response = await t.fetch(path, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
  return { status: response.status, body: await response.json() };
}

/** Maya lends a drill to Jonah; the loan was due back two days ago. */
async function overdueLoan(t: T) {
  const { as: maya } = await signIn(t, "Maya");
  const { as: jonah } = await signIn(t, "Jonah");
  const toolId = await listTool(maya);
  const loanId = await jonah.mutation(api.loans.request, {
    toolId,
    startDate: isoDate(0),
    endDate: isoDate(1),
    message: "private note to Maya",
  });
  await maya.mutation(api.loans.approve, { loanId });
  await t.run((ctx) =>
    ctx.db.patch("loans", loanId, { startDate: isoDate(-5), endDate: isoDate(-2) }),
  );
  return { loanId, maya, jonah };
}

describe("GET /n8n/overdue-loans", () => {
  test("rejects missing, forged, wrong-scope and wrong-secret tokens", async () => {
    const t = newTest();
    expect((await t.fetch("/n8n/overdue-loans")).status).toBe(401);
    const forged = (await n8nToken(SIGNING.scopes.overdueRead)).slice(0, -3) + "AAA";
    const wrongScope = await n8nToken(SIGNING.scopes.automationWrite);
    const wrongSecret = await n8nToken(SIGNING.scopes.overdueRead, undefined, SECRETS.convexToN8n);
    for (const token of [forged, wrongScope, wrongSecret]) {
      const response = await t.fetch("/n8n/overdue-loans", {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "unauthorized" });
    }
  });

  test("returns overdue loans with only the fields a reminder needs", async () => {
    const t = newTest();
    const { loanId } = await overdueLoan(t);
    const response = await t.fetch("/n8n/overdue-loans", {
      headers: { authorization: `Bearer ${await n8nToken(SIGNING.scopes.overdueRead)}` },
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.loans).toEqual([
      {
        loanId,
        reminderKey: `overdue_reminder:${loanId}:${isoDate(0)}`,
        borrower: { email: "jonah@example.com", firstName: "Jonah" },
        tool: { name: "Cordless drill" },
        dueDate: isoDate(-2),
        daysOverdue: 2,
        link: "http://localhost:3000/requests",
      },
    ]);
    expect(JSON.stringify(body)).not.toContain("maya");
    expect(JSON.stringify(body)).not.toContain("private note");
  });
});

describe("POST /n8n/automation-events (idempotent write-back)", () => {
  test("retries of the same report never create duplicate records", async () => {
    const t = newTest();
    const { loanId, jonah } = await overdueLoan(t);
    const key = `overdue_reminder:${loanId}:${isoDate(0)}`;
    const report = (status: "sent" | "failed") =>
      n8nToken(SIGNING.scopes.automationWrite, {
        key,
        loanId,
        kind: "overdue_reminder",
        status,
        channel: "email",
        executionId: "42",
        detail: null, // n8n often sends null: treated as absent
      });

    expect(await post(t, "/n8n/automation-events", await report("failed"))).toEqual({
      status: 200,
      body: { result: "created" },
    });
    expect((await post(t, "/n8n/automation-events", await report("failed"))).body.result).toBe(
      "duplicate",
    );
    expect((await post(t, "/n8n/automation-events", await report("sent"))).body.result).toBe(
      "updated",
    );
    expect((await post(t, "/n8n/automation-events", await report("sent"))).body.result).toBe(
      "duplicate",
    );
    // A late "failed" from an older retry cannot overwrite "sent".
    expect((await post(t, "/n8n/automation-events", await report("failed"))).body.result).toBe(
      "duplicate",
    );

    const rows = await t.run((ctx) => ctx.db.query("automationEvents").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "sent", reports: 5 });

    // Today's reminder is done, so a second run of the workflow skips this loan...
    const again = await t.fetch("/n8n/overdue-loans", {
      headers: { authorization: `Bearer ${await n8nToken(SIGNING.scopes.overdueRead)}` },
    });
    expect(await again.json()).toMatchObject({ count: 0, skipped: { alreadyReminded: 1 } });

    // ...and the borrower sees the activity on the loan.
    const [mine] = await jonah.query(api.loans.myRequests, {});
    expect(mine.activity).toMatchObject([{ kind: "overdue_reminder", status: "sent" }]);
  });

  test("rejects keys that do not belong to the loan, and malformed payloads", async () => {
    const t = newTest();
    const { loanId, maya } = await overdueLoan(t);
    const { as: priya } = await signIn(t, "Priya");
    const otherLoanId = await priya.mutation(api.loans.request, {
      toolId: await listTool(maya, "Ladder"),
      startDate: isoDate(1),
      endDate: isoDate(2),
    });
    const bad = [
      { key: `overdue_reminder:${otherLoanId}:${isoDate(0)}`, loanId },
      { key: `overdue_reminder:${loanId}:not-a-date`, loanId },
      { key: "request_notification:nope", loanId, kind: "request_notification" },
    ];
    for (const payload of bad) {
      const token = await n8nToken(SIGNING.scopes.automationWrite, {
        kind: "overdue_reminder",
        status: "sent",
        channel: "email",
        ...payload,
      });
      expect((await post(t, "/n8n/automation-events", token)).status).toBe(400);
    }
    const token = await n8nToken(SIGNING.scopes.automationWrite, { key: "x", extra: true });
    expect((await post(t, "/n8n/automation-events", token)).status).toBe(400);
  });
});

describe("POST /n8n/workflow-failures", () => {
  test("records each failed execution once and drops unsafe links", async () => {
    const t = newTest();
    const token = await n8nToken(SIGNING.scopes.automationWrite, {
      workflowName: "LendLoop · Overdue reminders",
      executionId: "77",
      executionUrl: "javascript:alert(1)",
      failedNode: "Send reminder email",
      message: "SMTP connection refused",
    });
    expect((await post(t, "/n8n/workflow-failures", token)).body.result).toBe("created");
    expect((await post(t, "/n8n/workflow-failures", token)).body.result).toBe("duplicate");
    const [row] = await t.run((ctx) => ctx.db.query("workflowFailures").collect());
    expect(row.executionUrl).toBeUndefined();
  });
});

describe("Convex -> n8n delivery", () => {
  async function requestAndCapture(t: T, respond: () => Response | Promise<Response>) {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return respond();
      }),
    );
    vi.useFakeTimers();
    const { as: maya } = await signIn(t, "Maya");
    const { as: jonah } = await signIn(t, "Jonah");
    const toolId = await listTool(maya);
    const loanId = await jonah.mutation(api.loans.request, {
      toolId,
      startDate: isoDate(1),
      endDate: isoDate(2),
      message: "private note to Maya",
    });
    // Run only the delivery that is due now (not future retries).
    vi.runOnlyPendingTimers();
    await t.finishInProgressScheduledFunctions();
    const [row] = await t.run((ctx) => ctx.db.query("webhookOutbox").collect());
    return { calls, row, loanId };
  }

  test("signs a minimal payload the n8n credential can verify", async () => {
    const t = newTest();
    const { calls, row, loanId } = await requestAndCapture(t, () => new Response("{}", { status: 200 }));
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://n8n.test/webhook/lendloop/request-events");

    const auth = new Headers(calls[0].init.headers).get("authorization")!;
    const verified = await verifyToken(auth.replace("Bearer ", ""), SECRETS.convexToN8n, {
      issuer: SIGNING.convexIssuer,
      audience: SIGNING.n8nAudience,
      scope: SIGNING.scopes.requestEvents,
    });
    expect(verified.ok).toBe(true);
    if (!verified.ok) return;
    expect(verified.claims.jti).toBe(row._id);
    expect(verified.claims.data).toEqual({
      eventId: row._id,
      type: "request.created",
      occurredAt: expect.any(String),
      recipient: { email: "maya@example.com", firstName: "Maya", role: "lender" },
      counterpart: { firstName: "Jonah" },
      tool: { name: "Cordless drill" },
      loan: { id: loanId as Id<"loans">, startDate: isoDate(1), endDate: isoDate(2), note: null },
      link: "http://localhost:3000/incoming",
    });
    // The borrower's free-text message and the borrower's email never leave Convex.
    expect(auth).not.toContain("private");
    expect(JSON.stringify(verified.claims)).not.toContain("jonah@example.com");
    expect(row).toMatchObject({ status: "delivered", attempts: 1 });
  });

  test("5xx is retried later with backoff", async () => {
    const t = newTest();
    const { row } = await requestAndCapture(t, () => new Response("down", { status: 503 }));
    expect(row).toMatchObject({ status: "pending", attempts: 1, lastError: "n8n responded 503" });
    expect(row.nextAttemptAt).toBeGreaterThan(Date.now());
  });

  test("a rejected signature (4xx) is dead-lettered and can be retried by an admin", async () => {
    const t = newTest();
    const { row } = await requestAndCapture(t, () => new Response("no", { status: 403 }));
    expect(row).toMatchObject({ status: "failed", attempts: 1 });

    const { as: admin } = await signIn(t, "Ada", { admin: true });
    const health = await admin.query(api.admin.automationHealth, {});
    expect(health.counts.failed).toBe(1);
    expect(health.failedDeliveries[0].lastError).toMatch(/HTTP 403/);

    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    await admin.mutation(api.admin.retryDelivery, { outboxId: row._id });
    vi.runOnlyPendingTimers();
    await t.finishInProgressScheduledFunctions();
    const after = await t.run((ctx) => ctx.db.get("webhookOutbox", row._id));
    expect(after?.status).toBe("delivered");
  });

  test("a failed email is resent as a new event, once, by an admin only", async () => {
    const t = newTest();
    const { row, loanId } = await requestAndCapture(t, () => new Response("{}", { status: 200 }));
    // n8n accepted the event, but the email failed, and n8n reported that back.
    const key = `request_notification:${row._id}`;
    const report = await n8nToken(SIGNING.scopes.automationWrite, {
      key,
      loanId,
      kind: "request_notification",
      status: "failed",
      channel: "email",
      detail: "The host is unreachable",
    });
    expect((await post(t, "/n8n/automation-events", report)).body.result).toBe("created");

    const { as: admin } = await signIn(t, "Ada", { admin: true });
    const [failed] = (await admin.query(api.admin.automationHealth, {})).failedEvents;
    expect(failed).toMatchObject({ kind: "request_notification", eventType: "request.created" });

    const { as: jonah } = await signIn(t, "Jonah");
    await expectAppError(jonah.mutation(api.admin.resendNotification, { eventId: failed._id }), "FORBIDDEN");

    const resentId = await admin.mutation(api.admin.resendNotification, { eventId: failed._id });
    // A new id, so n8n (which drops event ids it has seen) sends it again.
    expect(resentId).not.toBe(row._id);
    const resent = await t.run((ctx) => ctx.db.get("webhookOutbox", resentId));
    expect(resent).toMatchObject({ type: "request.created", recipientId: row.recipientId, loanId });
    expect((await admin.query(api.admin.automationHealth, {})).failedEvents).toHaveLength(0);
    await expectAppError(admin.mutation(api.admin.resendNotification, { eventId: failed._id }), "CONFLICT");
  });

  test("network errors are retried, and give up after the last attempt", async () => {
    const t = newTest();
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("ECONNREFUSED"))));
    vi.useFakeTimers();
    const { as: maya } = await signIn(t, "Maya");
    const { as: jonah } = await signIn(t, "Jonah");
    const toolId = await listTool(maya);
    await jonah.mutation(api.loans.request, { toolId, startDate: isoDate(1), endDate: isoDate(2) });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const [row] = await t.run((ctx) => ctx.db.query("webhookOutbox").collect());
    expect(row.status).toBe("failed");
    expect(row.attempts).toBe(6);
    expect(row.lastError).toMatch(/ECONNREFUSED.*gave up after 6 attempts/);
  });
});
