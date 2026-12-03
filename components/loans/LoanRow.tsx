"use client";

import type { FunctionReturnType } from "convex/server";
import type { ReactNode } from "react";
import { StatusTag, TrustedBadge, type Tone } from "@/components/ui";
import type { api } from "@/convex/_generated/api";
import { formatDay, formatRange, timeAgo } from "@/lib/format";

export type LoanView = FunctionReturnType<typeof api.loans.myRequests>[number];
type Activity = LoanView["activity"][number];

export function phaseTag(loan: Pick<LoanView, "phase" | "startDate" | "endDate">): {
  tone: Tone;
  label: string;
} {
  switch (loan.phase) {
    case "pending":
      return { tone: "pending", label: "Pending" };
    case "upcoming":
      return { tone: "loaned", label: `Approved, starts ${formatDay(loan.startDate)}` };
    case "on_loan":
      return { tone: "loaned", label: `On loan until ${formatDay(loan.endDate)}` };
    case "overdue":
      return { tone: "overdue", label: `Overdue, was due ${formatDay(loan.endDate)}` };
    case "returned":
      return { tone: "available", label: "Returned" };
    case "declined":
      return { tone: "muted", label: "Declined" };
    case "cancelled":
      return { tone: "muted", label: "Cancelled" };
  }
}

const EVENT_NAMES: Record<string, string> = {
  "request.created": "New-request email",
  "request.approved": "Approval email",
  "request.declined": "Decline email",
  "request.cancelled": "Cancellation email",
  "loan.returned": "Return confirmation email",
};

function activityLabel(event: Activity) {
  const what =
    event.kind === "overdue_reminder"
      ? "Overdue reminder"
      : (EVENT_NAMES[event.eventType ?? ""] ?? "Notification");
  return `${what} ${event.status === "sent" ? "sent" : "failed"} ${timeAgo(event.at)}`;
}

/** n8n activity on a loan, e.g. "Overdue reminder sent 2 days ago". */
export function ActivityList({ activity }: { activity: Activity[] }) {
  if (!activity.length) return null;
  return (
    <ul className="mt-2 space-y-0.5 text-sm" aria-label="Automation activity">
      {activity.map((event) => (
        <li
          key={event._id}
          className={`flex items-center gap-2 ${event.status === "failed" ? "text-overdue" : "text-graphite"}`}
        >
          <svg aria-hidden viewBox="0 0 12 12" className="size-3 shrink-0">
            {event.status === "sent" ? (
              <path d="M1.5 3h9v6h-9zM1.5 3.2 6 6.6l4.5-3.4" fill="none" stroke="currentColor" strokeWidth="1.2" />
            ) : (
              <path d="M6 1.5v5.5M6 9v1.2" stroke="currentColor" strokeWidth="1.6" />
            )}
          </svg>
          {activityLabel(event)}
        </li>
      ))}
    </ul>
  );
}

export function LoanRow({
  loan,
  counterpart,
  actions,
}: {
  loan: LoanView;
  counterpart: ReactNode;
  actions?: ReactNode;
}) {
  const tag = phaseTag(loan);
  return (
    <li className="flex flex-col gap-4 py-5 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="text-lg font-semibold">
            {loan.tool.name}
            {loan.tool.removed && (
              <span className="ml-2 text-sm font-normal text-graphite">(listing removed)</span>
            )}
          </h3>
          <StatusTag tone={tag.tone}>{tag.label}</StatusTag>
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.95rem] text-graphite">
          <span>{formatRange(loan.startDate, loan.endDate)}</span>
          <span className="flex items-center gap-2">{counterpart}</span>
        </p>
        {loan.message && (
          <blockquote className="mt-2 max-w-prose border-l-2 border-manila-edge pl-3 text-[0.95rem]">
            {loan.message}
          </blockquote>
        )}
        {loan.statusNote && <p className="mt-1 text-sm text-graphite">{loan.statusNote}</p>}
        <ActivityList activity={loan.activity} />
      </div>
      {actions && <div className="flex shrink-0 gap-2 sm:pt-0.5">{actions}</div>}
    </li>
  );
}

export function OwnerName({ owner }: { owner: LoanView["owner"] }) {
  if (!owner) return null;
  return (
    <>
      <span>from {owner.firstName}</span>
      {owner.trustedLender && <TrustedBadge />}
    </>
  );
}
