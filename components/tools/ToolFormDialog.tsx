"use client";

import { useMutation } from "convex/react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button, Dialog, Field, inputClass } from "@/components/ui";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  CATEGORIES,
  CATEGORY_LABELS,
  CONDITIONS,
  CONDITION_LABELS,
  LIMITS,
  type Category,
  type Condition,
} from "@/convex/lib/constants";
import { errorMessage } from "@/lib/format";

export type ToolDraft = {
  _id?: Id<"tools">;
  name: string;
  category: Category;
  condition: Condition;
  description: string;
};

export const EMPTY_TOOL: ToolDraft = {
  name: "",
  category: "power_tools",
  condition: "good",
  description: "",
};

export function ToolFormDialog({ draft, onClose }: { draft: ToolDraft | null; onClose: () => void }) {
  return (
    <Dialog
      open={draft !== null}
      onClose={onClose}
      title={draft?._id ? "Edit listing" : "List a tool"}
    >
      {draft && <ToolForm key={draft._id ?? "new"} draft={draft} onDone={onClose} />}
    </Dialog>
  );
}

function ToolForm({ draft, onDone }: { draft: ToolDraft; onDone: () => void }) {
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const [values, setValues] = useState(draft);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof ToolDraft>(key: K, value: ToolDraft[K]) =>
    setValues((v) => ({ ...v, [key]: value }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const fields = {
      name: values.name,
      category: values.category,
      condition: values.condition,
      description: values.description,
    };
    try {
      if (draft._id) {
        await update({ toolId: draft._id, ...fields });
        toast.success("Listing saved");
      } else {
        await create(fields);
        toast.success(`${fields.name.trim()} is on the board`);
      }
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Name">
        <input
          className={inputClass}
          required
          minLength={LIMITS.toolName.min}
          maxLength={LIMITS.toolName.max}
          value={values.name}
          onChange={(e) => set("name", e.target.value)}
          placeholder="e.g. Cordless drill"
          autoFocus
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Category">
          <select
            className={inputClass}
            value={values.category}
            onChange={(e) => set("category", e.target.value as Category)}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Condition">
          <select
            className={inputClass}
            value={values.condition}
            onChange={(e) => set("condition", e.target.value as Condition)}
          >
            {CONDITIONS.map((c) => (
              <option key={c} value={c}>
                {CONDITION_LABELS[c]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field
        label="Short description"
        hint={`What's included, and anything a borrower should know. ${values.description.length}/${LIMITS.description.max}`}
      >
        <textarea
          className={`${inputClass} min-h-24`}
          maxLength={LIMITS.description.max}
          value={values.description}
          onChange={(e) => set("description", e.target.value)}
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
          {busy ? "Saving…" : draft._id ? "Save changes" : "List tool"}
        </Button>
      </div>
    </form>
  );
}
