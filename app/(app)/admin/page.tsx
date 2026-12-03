"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { ConfirmDialog, type Confirmation } from "@/components/ConfirmDialog";
import { ActivityList, phaseTag } from "@/components/loans/LoanRow";
import { useMe } from "@/components/providers/CurrentUser";
import { AvailabilityTag } from "@/components/tools/Availability";
import {
  Button,
  EmptyState,
  Loading,
  PageHeader,
  SectionTitle,
  StatusTag,
  TrustedBadge,
} from "@/components/ui";
import { api } from "@/convex/_generated/api";
import { CATEGORY_LABELS, LOAN_STATUSES, type LoanStatus } from "@/convex/lib/constants";
import { formatDay, formatRange, timeAgo } from "@/lib/format";
import { runWithToast } from "@/lib/run";

const TABS = ["Loans", "Listings", "Members", "Automation"] as const;
type Tab = (typeof TABS)[number];

export default function AdminPage() {
  const me = useMe();
  const [tab, setTab] = useState<Tab>("Loans");

  if (me.role !== "admin") {
    // The server refuses these queries anyway; this just avoids an error screen.
    return <EmptyState>This page is for LendLoop admins.</EmptyState>;
  }

  return (
    <>
      <PageHeader
        title="Admin"
        description="Every loan, every listing and the health of the notification workflows."
      />
      <div role="tablist" aria-label="Admin sections" className="mt-6 flex gap-1 border-b border-rule">
        {TABS.map((name) => (
          <button
            key={name}
            role="tab"
            type="button"
            aria-selected={tab === name}
            onClick={() => setTab(name)}
            className={`-mb-px h-10 border-b-2 px-3 text-[0.95rem] ${
              tab === name
                ? "border-ink font-semibold"
                : "border-transparent text-graphite hover:text-ink"
            }`}
          >
            {name}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="pt-2">
        {tab === "Loans" && <LoansTab />}
        {tab === "Listings" && <ListingsTab />}
        {tab === "Members" && <MembersTab />}
        {tab === "Automation" && <AutomationTab />}
      </div>
    </>
  );
}

function LoansTab() {
  const [status, setStatus] = useState<LoanStatus | undefined>();
  const loans = useQuery(api.admin.allLoans, { status });
  return (
    <>
      <label className="mt-4 flex items-center gap-3 text-sm">
        <span className="font-semibold">Status</span>
        <select
          className="rounded-md border border-ink/20 bg-surface px-2 py-1.5"
          value={status ?? ""}
          onChange={(e) => setStatus((e.target.value || undefined) as LoanStatus | undefined)}
        >
          <option value="">All</option>
          {LOAN_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s[0].toUpperCase() + s.slice(1)}
            </option>
          ))}
        </select>
      </label>
      {loans === undefined ? (
        <Loading />
      ) : loans.length === 0 ? (
        <EmptyState>No loans match.</EmptyState>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[46rem] text-left text-[0.95rem]">
            <thead className="border-b border-rule text-sm text-graphite">
              <tr>
                <th className="py-2 pr-4 font-semibold">Tool</th>
                <th className="py-2 pr-4 font-semibold">Lender</th>
                <th className="py-2 pr-4 font-semibold">Borrower</th>
                <th className="py-2 pr-4 font-semibold">Dates</th>
                <th className="py-2 pr-4 font-semibold">Status</th>
                <th className="py-2 font-semibold">Automation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule align-top">
              {loans.map((loan) => {
                const tag = phaseTag(loan);
                return (
                  <tr key={loan._id}>
                    <td className="py-3 pr-4 font-semibold">
                      {loan.tool.name}
                      {loan.tool.removed && (
                        <span className="block text-sm font-normal text-graphite">listing removed</span>
                      )}
                    </td>
                    <td className="py-3 pr-4">{loan.owner?.firstName}</td>
                    <td className="py-3 pr-4">{loan.borrower?.firstName}</td>
                    <td className="py-3 pr-4 whitespace-nowrap">{formatRange(loan.startDate, loan.endDate)}</td>
                    <td className="py-3 pr-4">
                      <StatusTag tone={tag.tone}>{tag.label}</StatusTag>
                    </td>
                    <td className="py-3">
                      {loan.activity.length ? (
                        <ActivityList activity={loan.activity.slice(0, 2)} />
                      ) : (
                        <span className="text-sm text-graphite">None yet</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function ListingsTab() {
  const tools = useQuery(api.tools.browse, {});
  const removeTool = useMutation(api.tools.remove);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  if (tools === undefined) return <Loading />;
  if (tools.length === 0) return <EmptyState>No active listings.</EmptyState>;
  return (
    <>
      <ul className="mt-2 divide-y divide-rule">
        {tools.map((tool) => (
          <li key={tool._id} className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-semibold">{tool.name}</span>
                <AvailabilityTag availability={tool.availability} />
              </div>
              <p className="mt-0.5 flex items-center gap-3 text-sm text-graphite">
                <span>{CATEGORY_LABELS[tool.category]}</span>
                <span>Lent by {tool.isMine ? "you" : tool.owner.firstName}</span>
              </p>
            </div>
            <Button
              size="sm"
              variant="danger"
              onClick={() =>
                setConfirmation({
                  title: `Remove ${tool.name}?`,
                  body: `This takes ${tool.owner.firstName}'s listing off the board. Open requests and future bookings are cancelled and the borrowers are told. The removal is recorded in the audit log.`,
                  confirmLabel: "Remove listing",
                  doneMessage: "Listing removed",
                  run: () => removeTool({ toolId: tool._id }),
                })
              }
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
      <ConfirmDialog confirmation={confirmation} onClose={() => setConfirmation(null)} />
    </>
  );
}

function MembersTab() {
  const members = useQuery(api.admin.members);
  const setTrusted = useMutation(api.admin.setTrustedLender);
  if (members === undefined) return <Loading />;
  return (
    <ul className="mt-2 divide-y divide-rule">
      {members.map((member) => (
        <li key={member._id} className="flex flex-wrap items-center justify-between gap-3 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">
                {member.firstName}
                {member.isMe && <span className="font-normal text-graphite"> (you)</span>}
              </span>
              {member.role === "admin" && <StatusTag tone="muted">Admin</StatusTag>}
              {member.trustedLender && <TrustedBadge />}
            </div>
            <p className="mt-0.5 text-sm text-graphite">
              {member.activeListings === 1 ? "1 listing" : `${member.activeListings} listings`}, joined{" "}
              {timeAgo(member._creationTime)}
            </p>
          </div>
          <Button
            size="sm"
            variant={member.trustedLender ? "secondary" : "primary"}
            onClick={() =>
              runWithToast(
                () => setTrusted({ userId: member._id, trusted: !member.trustedLender }),
                member.trustedLender
                  ? `${member.firstName} is no longer a Trusted Lender`
                  : `${member.firstName} is now a Trusted Lender`,
              )
            }
          >
            {member.trustedLender ? "Remove Trusted Lender" : "Mark as Trusted Lender"}
          </Button>
        </li>
      ))}
    </ul>
  );
}

const EVENT_LABELS: Record<string, string> = {
  "request.created": "New request",
  "request.approved": "Request approved",
  "request.declined": "Request declined",
  "request.cancelled": "Request cancelled",
  "loan.returned": "Loan returned",
};

function AutomationTab() {
  const health = useQuery(api.admin.automationHealth);
  const retry = useMutation(api.admin.retryDelivery);
  const resend = useMutation(api.admin.resendNotification);
  if (health === undefined) return <Loading />;
  const allClear =
    health.failedDeliveries.length === 0 &&
    health.workflowFailures.length === 0 &&
    health.failedEvents.length === 0;

  return (
    <>
      <dl className="mt-6 grid max-w-xl grid-cols-3 gap-4">
        {(
          [
            ["Waiting to send", health.counts.pending + health.counts.sending, "muted"],
            ["Failed to reach n8n", health.counts.failed, health.counts.failed ? "overdue" : "muted"],
            ["Failed n8n runs", health.workflowFailures.length, health.workflowFailures.length ? "overdue" : "muted"],
          ] as const
        ).map(([label, value, tone]) => (
          <div key={label} className="rounded-md border border-rule bg-surface px-4 py-3">
            <dt className="text-sm text-graphite">{label}</dt>
            <dd className={`font-expanded mt-1 text-2xl font-bold ${tone === "overdue" ? "text-overdue" : ""}`}>
              {value}
            </dd>
          </div>
        ))}
      </dl>

      {allClear && (
        <p className="mt-6 text-available">
          No failures. Every notification and reminder reached n8n and was sent.
        </p>
      )}

      {health.failedDeliveries.length > 0 && (
        <>
          <SectionTitle>Events that never reached n8n</SectionTitle>
          <p className="text-sm text-graphite">
            Convex retried each one with backoff before giving up. Fix the cause, then retry.
          </p>
          <ul className="mt-2 divide-y divide-rule">
            {health.failedDeliveries.map((row) => (
              <li key={row._id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="text-[0.95rem]">
                  <span className="font-semibold">{EVENT_LABELS[row.type]}</span>{" "}
                  <span className="text-graphite">
                    {timeAgo(row._creationTime)}, {row.attempts} attempt{row.attempts === 1 ? "" : "s"}
                  </span>
                  <p className="text-sm text-overdue">{row.lastError}</p>
                </div>
                <Button
                  size="sm"
                  onClick={() => runWithToast(() => retry({ outboxId: row._id }), "Delivery queued again")}
                >
                  Retry
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}

      {health.workflowFailures.length > 0 && (
        <>
          <SectionTitle>Failed n8n runs</SectionTitle>
          <ul className="divide-y divide-rule">
            {health.workflowFailures.map((row) => (
              <li key={row._id} className="py-3 text-[0.95rem]">
                <span className="font-semibold">{row.workflowName}</span>{" "}
                <span className="text-graphite">{timeAgo(row.occurredAt)}</span>
                <p className="text-sm text-overdue">
                  {row.failedNode ? `${row.failedNode}: ` : ""}
                  {row.message}
                </p>
                {row.executionUrl && (
                  <a
                    href={row.executionUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="text-sm underline underline-offset-4"
                  >
                    Open the execution in n8n
                  </a>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {health.failedEvents.length > 0 && (
        <>
          <SectionTitle>Emails n8n could not send</SectionTitle>
          <ul className="divide-y divide-rule">
            {health.failedEvents.map((row) => (
              <li key={row._id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="text-[0.95rem]">
                  <span className="font-semibold">
                    {row.kind === "overdue_reminder"
                      ? "Overdue reminder"
                      : `${(row.eventType && EVENT_LABELS[row.eventType]) || "Notification"} email`}
                  </span>{" "}
                  <span className="text-graphite">{timeAgo(row.updatedAt)}</span>
                  {row.detail && <p className="text-sm text-overdue">{row.detail}</p>}
                  {row.kind === "overdue_reminder" && (
                    <p className="text-sm text-graphite">The next run of the daily workflow tries again.</p>
                  )}
                </div>
                {row.kind === "request_notification" && (
                  <Button
                    size="sm"
                    onClick={() => runWithToast(() => resend({ eventId: row._id }), "Email queued again")}
                  >
                    Resend
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      <SectionTitle>Audit log</SectionTitle>
      {health.audit.length === 0 ? (
        <p className="py-2 text-graphite">No admin actions yet.</p>
      ) : (
        <ul className="divide-y divide-rule text-[0.95rem]">
          {health.audit.map((entry) => (
            <li key={entry._id} className="flex flex-wrap gap-x-3 py-2">
              <span className="font-semibold">{entry.actor}</span>
              <span>{entry.action.replaceAll("_", " ").replace(".", ": ")}</span>
              {entry.detail && <span className="text-graphite">{entry.detail}</span>}
              <span className="ml-auto text-sm text-graphite">{timeAgo(entry._creationTime)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-6 text-sm text-graphite">Overdue is calculated against {formatDay(health.today, true)}.</p>
    </>
  );
}
