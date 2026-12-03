// Loans use calendar dates ("YYYY-MM-DD"), not timestamps: a neighbor borrows a
// ladder "from Saturday to Monday", not "from 09:00 UTC". "Today" is worked out
// in one configured timezone (APP_TIMEZONE, default UTC) so "overdue" means the
// same thing to the app, the HTTP endpoint and n8n.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

export function isValidDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function appTimezone(): string {
  return process.env.APP_TIMEZONE || "UTC";
}

/** Today's date in the app timezone. */
export function todayIn(timeZone: string = appTimezone(), now: number = Date.now()): string {
  try {
    // en-CA formats as YYYY-MM-DD.
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(now));
  } catch {
    return new Date(now).toISOString().slice(0, 10);
  }
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  return new Date(d.getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (to - from). */
export function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / DAY_MS);
}

/** Two inclusive date ranges overlap. */
export function rangesOverlap(
  a: { startDate: string; endDate: string },
  b: { startDate: string; endDate: string },
): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

export type LoanPhase =
  | "pending"
  | "upcoming"
  | "on_loan"
  | "overdue"
  | "declined"
  | "cancelled"
  | "returned";

/** The status a person should see, derived from the stored status and the dates. */
export function loanPhase(
  loan: { status: string; startDate: string; endDate: string },
  today: string,
): LoanPhase {
  if (loan.status !== "approved") return loan.status as LoanPhase;
  if (today < loan.startDate) return "upcoming";
  if (today > loan.endDate) return "overdue";
  return "on_loan";
}
