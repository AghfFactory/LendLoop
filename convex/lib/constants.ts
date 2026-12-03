// Shared, dependency-free constants. Imported by both Convex functions and the
// Next.js UI so labels and limits never drift apart.

export const CATEGORIES = [
  "power_tools",
  "hand_tools",
  "garden",
  "kitchen",
  "camping",
  "cleaning",
  "ladders",
  "other",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  power_tools: "Power tools",
  hand_tools: "Hand tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  cleaning: "Cleaning",
  ladders: "Ladders",
  other: "Other",
};

export const CONDITIONS = ["like_new", "good", "fair", "well_used"] as const;
export type Condition = (typeof CONDITIONS)[number];

export const CONDITION_LABELS: Record<Condition, string> = {
  like_new: "Like new",
  good: "Good",
  fair: "Fair",
  well_used: "Well used",
};

export const ROLES = ["user", "admin"] as const;
export type Role = (typeof ROLES)[number];

/**
 * Stored loan status. "Upcoming", "on loan" and "overdue" are derived from an
 * approved loan's dates at read time (see lib/dates.ts), so they never go stale.
 */
export const LOAN_STATUSES = [
  "pending",
  "approved",
  "declined",
  "cancelled",
  "returned",
] as const;
export type LoanStatus = (typeof LOAN_STATUSES)[number];

/** Events Convex sends to the n8n "request notification" webhook. */
export const LOAN_EVENT_TYPES = [
  "request.created",
  "request.approved",
  "request.declined",
  "request.cancelled",
  "loan.returned",
] as const;
export type LoanEventType = (typeof LOAN_EVENT_TYPES)[number];

export const LIMITS = {
  /** What neighbors call you. Shown to other neighbors, so never derived from an email. */
  firstName: { max: 40 },
  toolName: { min: 2, max: 80 },
  description: { max: 500 },
  requestMessage: { max: 300 },
  /** Longest loan a neighbor can ask for, in days (inclusive). */
  maxLoanDays: 30,
  /** How far ahead a loan can start, in days. */
  maxLeadDays: 180,
  /** Open (pending) requests one borrower can have at once. Basic abuse guard. */
  maxPendingRequestsPerBorrower: 10,
  /** Listings one neighbor can have at once. Basic abuse guard. */
  maxActiveListingsPerOwner: 50,
} as const;

/** Signed-token settings shared by both directions of the n8n integration. */
export const SIGNING = {
  convexIssuer: "lendloop-convex",
  n8nIssuer: "lendloop-n8n",
  convexAudience: "lendloop-convex",
  n8nAudience: "lendloop-n8n",
  scopes: {
    requestEvents: "request-events:deliver",
    overdueRead: "overdue-loans:read",
    automationWrite: "automation-events:write",
  },
} as const;
