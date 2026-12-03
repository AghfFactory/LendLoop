"use client";

import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button, Dialog } from "@/components/ui";
import { errorMessage } from "@/lib/format";

export type Confirmation = {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  doneMessage: string;
  run: () => Promise<unknown>;
};

/** Confirms destructive actions. The confirm button names the action ("Remove listing"). */
export function ConfirmDialog({
  confirmation,
  onClose,
}: {
  confirmation: Confirmation | null;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  async function confirm() {
    if (!confirmation) return;
    setBusy(true);
    try {
      await confirmation.run();
      toast.success(confirmation.doneMessage);
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={confirmation !== null} onClose={onClose} title={confirmation?.title ?? ""}>
      <div className="text-graphite">{confirmation?.body}</div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="quiet" onClick={onClose}>
          Keep it
        </Button>
        <Button variant="danger" onClick={confirm} disabled={busy}>
          {busy ? "Working…" : confirmation?.confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
