"use client";

import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";
import { ConfirmDialog, type Confirmation } from "@/components/ConfirmDialog";
import { AvailabilityTag } from "@/components/tools/Availability";
import { EMPTY_TOOL, ToolFormDialog, type ToolDraft } from "@/components/tools/ToolFormDialog";
import { Button, EmptyState, Loading, PageHeader } from "@/components/ui";
import { api } from "@/convex/_generated/api";
import { CATEGORY_LABELS, CONDITION_LABELS } from "@/convex/lib/constants";

export default function ListingsPage() {
  const tools = useQuery(api.tools.myListings);
  const removeTool = useMutation(api.tools.remove);
  const [draft, setDraft] = useState<ToolDraft | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);

  return (
    <>
      <PageHeader
        title="My listings"
        description="Tools you're lending. Neighbors see the name, category, condition, description and your first name."
        action={
          <Button variant="primary" onClick={() => setDraft(EMPTY_TOOL)}>
            List a tool
          </Button>
        }
      />

      {tools === undefined ? (
        <Loading label="Loading your listings" />
      ) : tools.length === 0 ? (
        <EmptyState
          action={
            <Button variant="primary" onClick={() => setDraft(EMPTY_TOOL)}>
              List a tool
            </Button>
          }
        >
          You haven&apos;t listed anything yet. Start with something you use a few times a year: a
          ladder, a tent, a pressure washer.
        </EmptyState>
      ) : (
        <ul className="mt-4 divide-y divide-rule">
          {tools.map((tool) => (
            <li key={tool._id} className="flex flex-col gap-4 py-5 sm:flex-row sm:justify-between">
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
                {tool.pendingRequests > 0 && (
                  <Link
                    href="/incoming"
                    className="mt-2 inline-block text-sm font-semibold text-pending underline underline-offset-4"
                  >
                    {tool.pendingRequests === 1
                      ? "1 request waiting for you"
                      : `${tool.pendingRequests} requests waiting for you`}
                  </Link>
                )}
              </div>
              <div className="flex shrink-0 gap-2">
                <Button size="sm" onClick={() => setDraft(tool)}>
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() =>
                    setConfirmation({
                      title: `Remove ${tool.name}?`,
                      body: "It comes off the board straight away. Open requests and future bookings are cancelled and the borrowers are told. A loan that is already underway stays, so you can still mark it returned.",
                      confirmLabel: "Remove listing",
                      doneMessage: "Listing removed",
                      run: () => removeTool({ toolId: tool._id }),
                    })
                  }
                >
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <ToolFormDialog draft={draft} onClose={() => setDraft(null)} />
      <ConfirmDialog confirmation={confirmation} onClose={() => setConfirmation(null)} />
    </>
  );
}
