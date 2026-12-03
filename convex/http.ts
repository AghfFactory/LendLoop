// HTTP endpoints for n8n. Every request must carry a token signed with
// N8N_TO_CONVEX_SIGNING_SECRET, issued by n8n for this deployment and for the
// endpoint's scope. Payloads are read from the verified claims only.

import { httpRouter } from "convex/server";
import { ConvexError, v } from "convex/values";
import { validate } from "convex-helpers/validators";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { SIGNING } from "./lib/constants";
import { todayIn } from "./lib/dates";
import { readBearerToken, verifyToken, type TokenClaims } from "./lib/signing";
import { vAutomationKind, vAutomationStatus } from "./lib/validators";

const http = httpRouter();

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

type Authorized = { ok: true; claims: TokenClaims } | { ok: false; response: Response };

async function authorize(request: Request, scope: string): Promise<Authorized> {
  const token = readBearerToken(request.headers.get("authorization"));
  if (!token) return { ok: false, response: json(401, { error: "unauthorized" }) };
  const result = await verifyToken(token, process.env.N8N_TO_CONVEX_SIGNING_SECRET, {
    issuer: SIGNING.n8nIssuer,
    audience: SIGNING.convexAudience,
    scope,
  });
  if (!result.ok) {
    // The reason is logged here, never returned to the caller.
    console.warn(`Rejected n8n request to ${new URL(request.url).pathname}: ${result.reason}`);
    const status = result.reason === "receiver secret not configured" ? 503 : 401;
    return { ok: false, response: json(status, { error: "unauthorized" }) };
  }
  return { ok: true, claims: result.claims };
}

/** n8n expressions often produce null for "no value": treat it as absent. */
function withoutNulls(data: unknown): unknown {
  if (!data || typeof data !== "object" || Array.isArray(data)) return data;
  return Object.fromEntries(Object.entries(data).filter(([, value]) => value !== null));
}

/** ConvexError = a bad payload (400). Anything else is our fault (500, so n8n retries). */
function errorResponse(error: unknown) {
  if (error instanceof ConvexError) {
    return json(400, { error: "invalid_payload", message: error.data?.message });
  }
  console.error(error);
  return json(500, { error: "internal_error" });
}

const vAutomationEventPayload = v.object({
  key: v.string(),
  loanId: v.string(),
  kind: vAutomationKind,
  status: vAutomationStatus,
  channel: v.string(),
  detail: v.optional(v.string()),
  executionId: v.optional(v.string()),
});

const vWorkflowFailurePayload = v.object({
  workflowName: v.string(),
  executionId: v.optional(v.string()),
  executionUrl: v.optional(v.string()),
  failedNode: v.optional(v.string()),
  message: v.string(),
});

/** Daily overdue-reminder workflow: which borrowers need a reminder today? */
http.route({
  path: "/n8n/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const auth = await authorize(request, SIGNING.scopes.overdueRead);
    if (!auth.ok) return auth.response;
    try {
      const result = await ctx.runQuery(internal.automation.overdueForReminders, {
        today: todayIn(),
        limit: 200,
      });
      return json(200, result);
    } catch (error) {
      return errorResponse(error);
    }
  }),
});

/** Write-back from both workflows: a notification or reminder was sent or failed. */
http.route({
  path: "/n8n/automation-events",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const auth = await authorize(request, SIGNING.scopes.automationWrite);
    if (!auth.ok) return auth.response;
    const data = withoutNulls(auth.claims.data);
    if (!validate(vAutomationEventPayload, data)) {
      return json(400, { error: "invalid_payload" });
    }
    try {
      const result = await ctx.runMutation(internal.automation.recordEvent, data);
      return json(200, { result });
    } catch (error) {
      return errorResponse(error);
    }
  }),
});

/** Error workflow: a run failed after its retries. Shown in Admin > Automation. */
http.route({
  path: "/n8n/workflow-failures",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const auth = await authorize(request, SIGNING.scopes.automationWrite);
    if (!auth.ok) return auth.response;
    const data = withoutNulls(auth.claims.data);
    if (!validate(vWorkflowFailurePayload, data)) {
      return json(400, { error: "invalid_payload" });
    }
    try {
      const result = await ctx.runMutation(internal.automation.recordWorkflowFailure, data);
      return json(200, { result });
    } catch (error) {
      return errorResponse(error);
    }
  }),
});

export default http;
