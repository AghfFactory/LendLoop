"use client";

import {
  useEffect,
  useRef,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";

type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";

const buttonStyles: Record<ButtonVariant, string> = {
  primary: "bg-ink text-paper hover:bg-ink/85",
  secondary: "border border-ink/25 bg-surface text-ink hover:border-ink/60",
  quiet: "text-graphite hover:text-ink hover:bg-ink/5",
  danger: "border border-overdue/40 text-overdue hover:bg-overdue/8",
};

export function Button({
  variant = "secondary",
  size = "md",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: "sm" | "md";
}) {
  const sizing = size === "sm" ? "h-8 px-3 text-sm" : "h-10 px-4 text-[0.95rem]";
  return (
    <button
      type="button"
      className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-md font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${sizing} ${buttonStyles[variant]} ${className}`}
      {...props}
    />
  );
}

export type Tone = "available" | "loaned" | "overdue" | "pending" | "muted";

const toneStyles: Record<Tone, string> = {
  available: "text-available bg-available/10",
  loaned: "text-loaned bg-loaned/10",
  overdue: "text-overdue bg-overdue/10",
  pending: "text-pending bg-pending/10",
  muted: "text-graphite bg-ink/6",
};

/** A small status tag: color and words together, never color alone. */
export function StatusTag({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className={`font-condensed inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 text-[0.82rem] font-semibold whitespace-nowrap ${toneStyles[tone]}`}
    >
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

export function TrustedBadge() {
  return (
    <span
      title="Marked as a Trusted Lender by the LendLoop admins"
      className="font-condensed inline-flex items-center gap-1 rounded-sm bg-manila px-1.5 py-px text-[0.78rem] font-semibold text-ink"
    >
      <svg aria-hidden viewBox="0 0 12 12" className="size-3">
        <path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="1.8" />
      </svg>
      Trusted Lender
    </span>
  );
}

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-rule pb-6">
      <div className="max-w-2xl">
        <h1 className="font-expanded text-3xl font-[750] tracking-tight sm:text-4xl">{title}</h1>
        {description && <p className="mt-2 text-graphite">{description}</p>}
      </div>
      {action}
    </header>
  );
}

export function SectionTitle({ children, count }: { children: ReactNode; count?: number }) {
  return (
    <h2 className="mt-10 mb-1 flex items-baseline gap-2 text-lg font-semibold">
      {children}
      {count !== undefined && <span className="text-base font-normal text-graphite">{count}</span>}
    </h2>
  );
}

export function EmptyState({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mt-6 rounded-md border border-dashed border-ink/20 px-6 py-10 text-center text-graphite">
      <p className="mx-auto max-w-md">{children}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <p role="status" className="mt-8 text-graphite">
      {label}…
    </p>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-sm font-semibold">{label}</span>
      <div className="mt-1.5">{children}</div>
      {hint && <span className="mt-1 block text-sm text-graphite">{hint}</span>}
    </label>
  );
}

export const inputClass =
  "w-full rounded-md border border-ink/20 bg-surface px-3 py-2 text-ink placeholder:text-graphite/70 focus:border-loaned focus:outline-none focus:ring-2 focus:ring-loaned/20";

/** Native <dialog>: focus trapping, Escape and the backdrop come from the browser. */
export function Dialog({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="dialog-title"
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-lg bg-paper p-0 text-ink shadow-2xl"
    >
      {open && (
        <div className="p-6">
          <div className="flex items-start justify-between gap-4">
            <h2 id="dialog-title" className="font-expanded text-xl font-bold">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="-mt-1 -mr-2 rounded p-1.5 text-graphite hover:bg-ink/5 hover:text-ink"
            >
              <svg aria-hidden viewBox="0 0 16 16" className="size-4">
                <path d="M3 3l10 10M13 3 3 13" stroke="currentColor" strokeWidth="1.6" />
              </svg>
            </button>
          </div>
          <div className="mt-5">{children}</div>
        </div>
      )}
    </dialog>
  );
}
