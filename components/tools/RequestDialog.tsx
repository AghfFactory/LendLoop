"use client";

import { useMutation } from "convex/react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button, Dialog, Field, inputClass } from "@/components/ui";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { LIMITS } from "@/convex/lib/constants";
import { errorMessage, formatRange, localToday } from "@/lib/format";

export type RequestTarget = {
  _id: Id<"tools">;
  name: string;
  owner: { firstName: string };
  bookedRanges: { startDate: string; endDate: string }[];
};

export function RequestDialog({ tool, onClose }: { tool: RequestTarget | null; onClose: () => void }) {
  return (
    <Dialog open={tool !== null} onClose={onClose} title={tool ? `Borrow the ${tool.name}` : ""}>
      {tool && <RequestForm key={tool._id} tool={tool} onDone={onClose} />}
    </Dialog>
  );
}

function RequestForm({ tool, onDone }: { tool: RequestTarget; onDone: () => void }) {
  const requestLoan = useMutation(api.loans.request);
  const [startDate, setStartDate] = useState(localToday(1));
  const [endDate, setEndDate] = useState(localToday(3));
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await requestLoan({ toolId: tool._id, startDate, endDate, message: message || undefined });
      toast.success(`Request sent to ${tool.owner.firstName}`);
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {tool.bookedRanges.length > 0 && (
        <div className="rounded-md bg-loaned/8 px-3 py-2 text-sm">
          <span className="font-semibold">Already booked: </span>
          {tool.bookedRanges.map((r) => formatRange(r.startDate, r.endDate)).join(", ")}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="From">
          <input
            type="date"
            required
            className={inputClass}
            value={startDate}
            min={localToday()}
            max={localToday(LIMITS.maxLeadDays)}
            onChange={(e) => {
              setStartDate(e.target.value);
              if (endDate < e.target.value) setEndDate(e.target.value);
            }}
          />
        </Field>
        <Field label="Until">
          <input
            type="date"
            required
            className={inputClass}
            value={endDate}
            min={startDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </Field>
      </div>
      <Field
        label="Message (optional)"
        hint={`Only ${tool.owner.firstName} sees this. ${LIMITS.requestMessage.max} characters max.`}
      >
        <textarea
          className={`${inputClass} min-h-20`}
          maxLength={LIMITS.requestMessage.max}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="What it's for, and when you can pick it up"
        />
      </Field>
      {error && (
        <p role="alert" className="text-sm text-overdue">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2 pt-2">
        <Button variant="quiet" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? "Sending…" : "Send request"}
        </Button>
      </div>
    </form>
  );
}
