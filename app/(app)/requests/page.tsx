"use client";

import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";
import { ConfirmDialog, type Confirmation } from "@/components/ConfirmDialog";
import { LoanRow, OwnerName, type LoanView } from "@/components/loans/LoanRow";
import { Button, EmptyState, Loading, PageHeader, SectionTitle } from "@/components/ui";
import { api } from "@/convex/_generated/api";

const OPEN = new Set(["pending", "upcoming", "on_loan", "overdue"]);

export default function MyRequestsPage() {
  const loans = useQuery(api.loans.myRequests);
  const cancel = useMutation(api.loans.cancel);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);

  const open = loans?.filter((loan) => OPEN.has(loan.phase)) ?? [];
  const past = loans?.filter((loan) => !OPEN.has(loan.phase)) ?? [];

  const actionsFor = (loan: LoanView) =>
    loan.phase === "pending" || loan.phase === "upcoming" ? (
      <Button
        size="sm"
        onClick={() =>
          setConfirmation({
            title: loan.phase === "pending" ? "Withdraw this request?" : "Cancel this loan?",
            body: `${loan.owner?.firstName ?? "The owner"} will get an email saying you no longer need the ${loan.tool.name}.`,
            confirmLabel: loan.phase === "pending" ? "Withdraw request" : "Cancel loan",
            doneMessage: loan.phase === "pending" ? "Request withdrawn" : "Loan cancelled",
            run: () => cancel({ loanId: loan._id }),
          })
        }
      >
        {loan.phase === "pending" ? "Withdraw" : "Cancel"}
      </Button>
    ) : undefined;

  return (
    <>
      <PageHeader
        title="My requests"
        description="Tools you've asked to borrow. You'll get an email when the owner answers, and a reminder if something is overdue."
      />
      {loans === undefined ? (
        <Loading label="Loading your requests" />
      ) : loans.length === 0 ? (
        <EmptyState
          action={
            <Link href="/browse" className="font-semibold text-ink underline underline-offset-4">
              Browse tools
            </Link>
          }
        >
          You haven&apos;t asked to borrow anything yet.
        </EmptyState>
      ) : (
        <>
          <SectionTitle count={open.length}>Open</SectionTitle>
          {open.length === 0 ? (
            <p className="py-4 text-graphite">Nothing open right now.</p>
          ) : (
            <ul className="divide-y divide-rule">
              {open.map((loan) => (
                <LoanRow
                  key={loan._id}
                  loan={loan}
                  counterpart={<OwnerName owner={loan.owner} />}
                  actions={actionsFor(loan)}
                />
              ))}
            </ul>
          )}
          {past.length > 0 && (
            <>
              <SectionTitle count={past.length}>History</SectionTitle>
              <ul className="divide-y divide-rule">
                {past.map((loan) => (
                  <LoanRow key={loan._id} loan={loan} counterpart={<OwnerName owner={loan.owner} />} />
                ))}
              </ul>
            </>
          )}
        </>
      )}
      <ConfirmDialog confirmation={confirmation} onClose={() => setConfirmation(null)} />
    </>
  );
}
