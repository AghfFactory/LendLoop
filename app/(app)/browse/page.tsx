"use client";

import { useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";
import { AvailabilityTag } from "@/components/tools/Availability";
import { RequestDialog, type RequestTarget } from "@/components/tools/RequestDialog";
import { Button, EmptyState, Loading, PageHeader, TrustedBadge } from "@/components/ui";
import { api } from "@/convex/_generated/api";
import {
  CATEGORIES,
  CATEGORY_LABELS,
  CONDITION_LABELS,
  type Category,
} from "@/convex/lib/constants";

export default function BrowsePage() {
  const [category, setCategory] = useState<Category | undefined>();
  const [requesting, setRequesting] = useState<RequestTarget | null>(null);
  const tools = useQuery(api.tools.browse, { category });

  return (
    <>
      <PageHeader
        title="Browse tools"
        description="Everything your neighbors are lending. Ask for the dates you need and the owner will approve or decline."
      />

      <div role="group" aria-label="Filter by category" className="mt-6 flex flex-wrap gap-2">
        {[undefined, ...CATEGORIES].map((value) => {
          const selected = category === value;
          return (
            <button
              key={value ?? "all"}
              type="button"
              aria-pressed={selected}
              onClick={() => setCategory(value)}
              className={`h-8 rounded-full px-3.5 text-sm transition-colors ${
                selected
                  ? "bg-ink text-paper"
                  : "border border-ink/15 bg-surface text-graphite hover:border-ink/40 hover:text-ink"
              }`}
            >
              {value ? CATEGORY_LABELS[value] : "All"}
            </button>
          );
        })}
      </div>

      {tools === undefined ? (
        <Loading label="Loading tools" />
      ) : tools.length === 0 ? (
        <EmptyState
          action={
            <Link href="/listings" className="font-semibold text-ink underline underline-offset-4">
              List a tool
            </Link>
          }
        >
          {category
            ? `No ${CATEGORY_LABELS[category].toLowerCase()} listed yet.`
            : "Nobody has listed a tool yet. Yours could be the first."}
        </EmptyState>
      ) : (
        <ul className="mt-4 divide-y divide-rule">
          {tools.map((tool) => (
            <li
              key={tool._id}
              className="grid gap-4 py-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h3 className="text-lg font-semibold">{tool.name}</h3>
                  <AvailabilityTag availability={tool.availability} />
                </div>
                <p className="mt-1 flex flex-wrap gap-x-4 text-sm text-graphite">
                  <span>{CATEGORY_LABELS[tool.category]}</span>
                  <span>Condition: {CONDITION_LABELS[tool.condition].toLowerCase()}</span>
                </p>
                {tool.description && <p className="mt-2 max-w-prose">{tool.description}</p>}
                <p className="mt-2 flex items-center gap-2 text-sm text-graphite">
                  {tool.isMine ? "Your listing" : `Lent by ${tool.owner.firstName}`}
                  {!tool.isMine && tool.owner.trustedLender && <TrustedBadge />}
                </p>
              </div>
              <div className="sm:pt-0.5">
                {tool.isMine ? (
                  <Link href="/listings" className="text-sm text-graphite underline underline-offset-4">
                    Manage
                  </Link>
                ) : tool.myPendingRequest ? (
                  <Link href="/requests" className="text-sm text-graphite underline underline-offset-4">
                    Request sent
                  </Link>
                ) : (
                  <Button variant="primary" onClick={() => setRequesting(tool)}>
                    Request to borrow
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <RequestDialog tool={requesting} onClose={() => setRequesting(null)} />
    </>
  );
}
