import { describe, expect, test } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { expectAppError, isoDate, listTool, newTest, signIn } from "./setup";

describe("public page", () => {
  test("the public list shows name and category only", async () => {
    const t = newTest();
    const { as: maya } = await signIn(t, "Maya");
    await listTool(maya);
    const list = await t.query(api.tools.listPublic, {});
    expect(list).toHaveLength(1);
    expect(Object.keys(list[0]).sort()).toEqual(["_id", "category", "name"]);
  });

  test("signed-out callers cannot use the signed-in API", async () => {
    const t = newTest();
    await expectAppError(t.query(api.tools.browse, {}), "UNAUTHENTICATED");
    await expectAppError(
      t.mutation(api.tools.create, {
        name: "Drill",
        category: "power_tools",
        condition: "good",
        description: "",
      }),
      "UNAUTHENTICATED",
    );
  });
});

describe("listings: users act only on their own", () => {
  test("owner can edit and remove; others cannot", async () => {
    const t = newTest();
    const { as: maya } = await signIn(t, "Maya");
    const { as: jonah } = await signIn(t, "Jonah");
    const toolId = await listTool(maya);

    const edit = { toolId, name: "Hacked", category: "garden", condition: "fair", description: "" } as const;
    await expectAppError(jonah.mutation(api.tools.update, edit), "FORBIDDEN");
    await expectAppError(jonah.mutation(api.tools.remove, { toolId }), "FORBIDDEN");

    await maya.mutation(api.tools.update, { ...edit, name: "Drill v2" });
    await maya.mutation(api.tools.remove, { toolId });
    expect(await t.query(api.tools.listPublic, {})).toEqual([]);
  });

  test("the owner comes from the session, not from the request", async () => {
    const t = newTest();
    const { as: maya } = await signIn(t, "Maya");
    const { userId: jonahId } = await signIn(t, "Jonah");
    await expect(
      maya.mutation(api.tools.create, {
        name: "Drill",
        category: "power_tools",
        condition: "good",
        description: "",
        // @ts-expect-error ownerId is not an accepted argument
        ownerId: jonahId,
      }),
    ).rejects.toThrow(/extra field|Validator/i);
  });

  test("input is validated on the server", async () => {
    const t = newTest();
    const { as: maya } = await signIn(t, "Maya");
    await expectAppError(
      maya.mutation(api.tools.create, { name: " x ", category: "garden", condition: "good", description: "" }),
      "INVALID",
    );
    await expectAppError(
      maya.mutation(api.tools.create, {
        name: "Rake",
        category: "garden",
        condition: "good",
        description: "y".repeat(501),
      }),
      "INVALID",
    );
  });
});

describe("admin role", () => {
  test("admins can remove any listing but cannot edit it", async () => {
    const t = newTest();
    const { as: maya } = await signIn(t, "Maya");
    const { as: admin } = await signIn(t, "Ada", { admin: true });
    const toolId = await listTool(maya);

    await expectAppError(
      admin.mutation(api.tools.update, {
        toolId,
        name: "Edited by admin",
        category: "garden",
        condition: "good",
        description: "",
      }),
      "FORBIDDEN",
    );
    await admin.mutation(api.tools.remove, { toolId });
    const audit = await t.run((ctx) => ctx.db.query("auditLog").collect());
    expect(audit.map((entry) => entry.action)).toContain("tool.removed_by_admin");
  });

  test("admin-only functions refuse regular users", async () => {
    const t = newTest();
    const { as: maya, userId: mayaId } = await signIn(t, "Maya");
    await expectAppError(maya.query(api.admin.allLoans, {}), "FORBIDDEN");
    await expectAppError(maya.query(api.admin.members, {}), "FORBIDDEN");
    await expectAppError(maya.query(api.admin.automationHealth, {}), "FORBIDDEN");
    await expectAppError(
      maya.mutation(api.admin.setTrustedLender, { userId: mayaId, trusted: true }),
      "FORBIDDEN",
    );
  });

  test("admins can mark a Trusted Lender, and neighbors see the badge", async () => {
    const t = newTest();
    const { as: maya, userId: mayaId } = await signIn(t, "Maya");
    const { as: jonah } = await signIn(t, "Jonah");
    const { as: admin } = await signIn(t, "Ada", { admin: true });
    await listTool(maya);

    await admin.mutation(api.admin.setTrustedLender, { userId: mayaId, trusted: true });
    const [tool] = await jonah.query(api.tools.browse, {});
    expect(tool.owner).toEqual({ firstName: "Maya", trustedLender: true });
    // No contact details cross to other users.
    expect(JSON.stringify(tool)).not.toContain("@");
  });

  test("roles cannot be self-assigned: new users are always 'user'", async () => {
    const t = newTest();
    const { as: maya } = await signIn(t, "Maya");
    expect((await maya.query(api.users.me, {}))?.role).toBe("user");
    // setRole is internal: only callable from the CLI / server.
    expect("setRole" in api.users).toBe(false);
    await t.mutation(internal.users.setRole, { email: "maya@example.com", role: "admin" });
    expect((await maya.query(api.users.me, {}))?.role).toBe("admin");
  });
});

describe("names", () => {
  test("a name is never taken from the email address", async () => {
    const t = newTest();
    // Clerk sign-ups by email alone carry no name claims.
    const nameless = t.withIdentity({
      subject: "sam",
      issuer: "https://clerk.test",
      tokenIdentifier: "https://clerk.test|sam",
      email: "sam.rivera.1987@example.com",
      emailVerified: true,
    });
    await nameless.mutation(api.users.ensureCurrentUser, {});
    expect(await nameless.query(api.users.me, {})).toMatchObject({
      firstName: "Neighbor",
      needsName: true,
    });

    // Neighbors see the placeholder, never part of the email.
    const toolId = await listTool(nameless, "Hedge trimmer");
    const { as: jonah } = await signIn(t, "Jonah");
    const [tool] = await jonah.query(api.tools.browse, {});
    expect(tool._id).toBe(toolId);
    expect(JSON.stringify(tool)).not.toContain("sam.rivera");

    await expectAppError(
      nameless.mutation(api.users.setFirstName, { firstName: "sam@example.com" }),
      "INVALID",
    );
    await expectAppError(nameless.mutation(api.users.setFirstName, { firstName: "   " }), "INVALID");
    await nameless.mutation(api.users.setFirstName, { firstName: "  Sam  " });
    expect(await nameless.query(api.users.me, {})).toMatchObject({ firstName: "Sam", needsName: false });

    // Signing in again keeps the name they chose.
    await nameless.mutation(api.users.ensureCurrentUser, {});
    expect((await nameless.query(api.users.me, {}))?.firstName).toBe("Sam");
    expect((await jonah.query(api.tools.browse, {}))[0].owner.firstName).toBe("Sam");
  });

  test("a name in the Clerk profile is used as is", async () => {
    const t = newTest();
    const { as: maya } = await signIn(t, "Maya");
    expect(await maya.query(api.users.me, {})).toMatchObject({ firstName: "Maya", needsName: false });
  });
});

describe("requests: only the right side can act", () => {
  test("owner approves/declines/returns; borrower cancels; nobody else", async () => {
    const t = newTest();
    const { as: maya } = await signIn(t, "Maya");
    const { as: jonah } = await signIn(t, "Jonah");
    const { as: priya } = await signIn(t, "Priya");
    const { as: admin } = await signIn(t, "Ada", { admin: true });
    const toolId = await listTool(maya);

    await expectAppError(
      maya.mutation(api.loans.request, { toolId, startDate: isoDate(1), endDate: isoDate(2) }),
      "INVALID",
    );

    const loanId = await jonah.mutation(api.loans.request, {
      toolId,
      startDate: isoDate(0),
      endDate: isoDate(2),
    });

    for (const outsider of [priya, jonah, admin]) {
      await expectAppError(outsider.mutation(api.loans.approve, { loanId }), "FORBIDDEN");
      await expectAppError(outsider.mutation(api.loans.decline, { loanId }), "FORBIDDEN");
    }
    await expectAppError(maya.mutation(api.loans.cancel, { loanId }), "FORBIDDEN");
    await expectAppError(priya.mutation(api.loans.cancel, { loanId }), "FORBIDDEN");

    await maya.mutation(api.loans.approve, { loanId });
    await expectAppError(jonah.mutation(api.loans.markReturned, { loanId }), "FORBIDDEN");
    await maya.mutation(api.loans.markReturned, { loanId });

    const [mine] = await jonah.query(api.loans.myRequests, {});
    expect(mine.status).toBe("returned");
    // Each side sees the other's first name only.
    expect(mine.owner).toEqual({ firstName: "Maya", trustedLender: false });
    expect(mine.borrower).toBeNull();
    expect(await priya.query(api.loans.myRequests, {})).toEqual([]);
    expect(await priya.query(api.loans.incoming, {})).toEqual([]);
  });
});
