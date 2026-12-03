"use client";

import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";
import { LoanRow, type LoanView } from "@/components/loans/LoanRow";
import { Button, EmptyState, Loading, PageHeader, SectionTitle } from "@/components/ui";
import { api } from "@/convex/_generated/api";
import { runWithToast } from "@/lib/run";

export default function IncomingPage() {
  const loans = useQuery(api.loans.incoming);
  const approve = useMutation(api.loans.approve);
  const decline = useMutation(api.loans.decline);
  const markReturned = useMutation(api.loans.markReturned);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function act(loan: LoanView, run: () => Promise<unknown>, done: string) {
    setBusyId(loan._id);
    await runWithToast(run, done);
    setBusyId(null);
  }

  const waiting = loans?.filter((l) => l.phase === "pending") ?? [];
  const out = loans?.filter((l) => ["upcoming", "on_loan", "overdue"].includes(l.phase)) ?? [];
  const past = loans?.filter((l) => ["returned", "declined", "cancelled"].includes(l.phase)) ?? [];

  const borrower = (loan: LoanView) => <span>for {loan.borrower?.firstName ?? "a neighbor"}</span>;

  return (
    <>
      <PageHeader
        title="Incoming requests"
        description="Neighbors asking to borrow your tools. Approving books the dates and declines any other request for the same days."
      />
      {loans === undefined ? (
        <Loading label="Loading requests" />
      ) : loans.length === 0 ? (
        <EmptyState
          action={
            <Link href="/listings" className="font-semibold text-ink underline underline-offset-4">
              Go to my listings
            </Link>
          }
        >
          No requests yet. They show up here as soon as someone asks to borrow one of your tools.
        </EmptyState>
      ) : (
        <>
          <SectionTitle count={waiting.length}>Waiting for your answer</SectionTitle>
          {waiting.length === 0 ? (
            <p className="py-4 text-graphite">You&apos;re all caught up.</p>
          ) : (
            <ul className="divide-y divide-rule">
              {waiting.map((loan) => (
                <LoanRow
                  key={loan._id}
                  loan={loan}
                  counterpart={borrower(loan)}
                  actions={
                    <>
                      <Button
                        size="sm"
                        disabled={busyId === loan._id}
                        onClick={() => act(loan, () => decline({ loanId: loan._id }), "Request declined")}
                      >
                        Decline
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={busyId === loan._id}
                        onClick={() => act(loan, () => approve({ loanId: loan._id }), "Request approved")}
                      >
                        Approve
                      </Button>
                    </>
                  }
                />
              ))}
            </ul>
          )}

          {out.length > 0 && (
            <>
              <SectionTitle count={out.length}>Lent out</SectionTitle>
              <ul className="divide-y divide-rule">
                {out.map((loan) => (
                  <LoanRow
                    key={loan._id}
                    loan={loan}
                    counterpart={borrower(loan)}
                    actions={
                      loan.phase === "upcoming" ? undefined : (
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={busyId === loan._id}
                          onClick={() =>
                            act(loan, () => markReturned({ loanId: loan._id }), "Marked as returned")
                          }
                        >
                          Mark returned
                        </Button>
                      )
                    }
                  />
                ))}
              </ul>
            </>
          )}

          {past.length > 0 && (
            <>
              <SectionTitle count={past.length}>History</SectionTitle>
              <ul className="divide-y divide-rule">
                {past.map((loan) => (
                  <LoanRow key={loan._id} loan={loan} counterpart={borrower(loan)} />
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </>
  );
}
