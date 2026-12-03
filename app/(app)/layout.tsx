"use client";

import { useAuth, UserButton } from "@clerk/nextjs";
import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { Logo } from "@/components/Logo";
import { CurrentUserProvider, useProvisionedUser, type Me } from "@/components/providers/CurrentUser";
import { Button, Field, inputClass } from "@/components/ui";
import { api } from "@/convex/_generated/api";
import { errorMessage } from "@/lib/format";

function NavLink({ href, children }: { href: string; children: ReactNode }) {
  const pathname = usePathname();
  const active = pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`relative inline-flex h-11 items-center gap-1.5 px-1 text-[0.95rem] whitespace-nowrap transition-colors ${
        active
          ? "font-semibold text-ink after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-ink"
          : "text-graphite hover:text-ink"
      }`}
    >
      {children}
    </Link>
  );
}

function PendingCount() {
  const incoming = useQuery(api.loans.incoming);
  const pending = incoming?.filter((loan) => loan.status === "pending").length ?? 0;
  if (!pending) return null;
  return (
    <span className="font-condensed rounded-full bg-pending px-1.5 text-xs leading-5 font-semibold text-paper">
      {pending}
      <span className="sr-only"> waiting for you</span>
    </span>
  );
}

function Shell({ me, children }: { me: Me; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b border-rule bg-surface/70">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 pt-4 sm:px-8">
          <Logo href="/browse" />
          <div className="flex items-center gap-3">
            {me.trustedLender && (
              <span className="hidden text-sm text-graphite sm:inline">Trusted Lender</span>
            )}
            {me.role === "admin" && (
              <span className="font-condensed rounded-sm bg-ink px-1.5 text-xs leading-5 font-semibold text-paper">
                Admin
              </span>
            )}
            <UserButton />
          </div>
        </div>
        <nav aria-label="Main" className="mx-auto max-w-6xl overflow-x-auto px-5 sm:px-8">
          <div className="flex gap-6">
            <NavLink href="/browse">Browse</NavLink>
            <NavLink href="/listings">My listings</NavLink>
            <NavLink href="/requests">My requests</NavLink>
            <NavLink href="/incoming">
              Incoming requests <PendingCount />
            </NavLink>
            {me.role === "admin" && <NavLink href="/admin">Admin</NavLink>}
          </div>
        </nav>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-10 sm:px-8">{children}</main>
    </div>
  );
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto max-w-lg flex-1 px-5 py-24">
      <Logo />
      <h1 className="font-expanded mt-10 text-2xl font-bold">{title}</h1>
      <div className="mt-3 text-graphite">{children}</div>
    </main>
  );
}

/** Shown once to people whose sign-in carried no name: neighbors need something to call them. */
function NamePrompt() {
  const setFirstName = useMutation(api.users.setFirstName);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await setFirstName({ firstName: name });
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
    }
  }

  return (
    <Notice title="What should neighbors call you?">
      <p>Your first name is enough. It&apos;s all other neighbors see: never your email address.</p>
      <form onSubmit={save} className="mt-6 space-y-4 text-ink">
        <Field label="First name">
          <input
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={40}
            autoComplete="given-name"
            required
            autoFocus
          />
        </Field>
        {error && (
          <p role="alert" className="text-sm text-overdue">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" disabled={saving || !name.trim()}>
          Save name
        </Button>
      </form>
    </Notice>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  const state = useProvisionedUser();
  const { isSignedIn } = useAuth();

  if (state.status === "ready" && state.me.needsName) return <NamePrompt />;
  if (state.status === "ready") {
    return (
      <CurrentUserProvider me={state.me}>
        <Shell me={state.me}>{children}</Shell>
      </CurrentUserProvider>
    );
  }
  if (state.status === "error") return <Notice title="Something went wrong">{state.message}</Notice>;
  if (state.status === "signed-out" && isSignedIn) {
    return (
      <Notice title="Your session didn't reach the database">
        You&apos;re signed in, but Convex rejected the session token. Check that the Clerk
        &ldquo;convex&rdquo; JWT template exists and that CLERK_JWT_ISSUER_DOMAIN is set on the
        Convex deployment (see the README).
      </Notice>
    );
  }
  if (state.status === "signed-out") {
    return (
      <Notice title="You're signed out">
        <Link href="/" className="underline">
          Go to the home page
        </Link>{" "}
        to sign in.
      </Notice>
    );
  }
  return (
    <main className="flex flex-1 items-center justify-center text-graphite" role="status">
      Loading your board…
    </main>
  );
}
