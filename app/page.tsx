import Link from "next/link";
import { Suspense } from "react";
import { Show, SignInButton } from "@clerk/nextjs";
import { Logo } from "@/components/Logo";
import { PublicBoard } from "@/components/landing/PublicBoard";

const STEPS = [
  "List a tool you only use now and then.",
  "A neighbor asks to borrow it for a few days.",
  "You approve, and they pick it up.",
  "They bring it back. If they forget, LendLoop sends a reminder.",
];

function ctaClasses(size: "lg" | "sm") {
  return size === "lg"
    ? "inline-flex h-12 items-center rounded-md bg-ink px-6 text-[1.05rem] font-semibold text-paper hover:bg-ink/85"
    : "inline-flex h-9 items-center rounded-md border border-ink/25 px-4 text-sm font-medium hover:border-ink/60";
}

function SignInCta({ size }: { size: "lg" | "sm" }) {
  return (
    <SignInButton mode="modal" forceRedirectUrl="/browse" signUpForceRedirectUrl="/browse">
      <button type="button" className={ctaClasses(size)}>
        Sign in to lend or borrow
      </button>
    </SignInButton>
  );
}

/** Reads the session, so it streams in behind Suspense; the static shell shows the sign-in button. */
function AuthCta({ size = "lg" }: { size?: "lg" | "sm" }) {
  return (
    <Suspense fallback={<SignInCta size={size} />}>
      <Show when="signed-out">
        <SignInCta size={size} />
      </Show>
      <Show when="signed-in">
        <Link href="/browse" className={ctaClasses(size)}>
          Open your board
        </Link>
      </Show>
    </Suspense>
  );
}

export default function Home() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Logo />
        <AuthCta size="sm" />
      </header>

      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-12 px-5 pt-6 pb-16 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16 lg:pt-14">
        <section className="flex flex-col">
          <h1 className="font-expanded text-[clamp(2.5rem,5.4vw,4.3rem)] leading-[1.02] font-[780] tracking-[-0.025em]">
            Borrow what you need. Lend what you don&apos;t.
          </h1>
          <p className="mt-6 max-w-md text-lg leading-relaxed text-graphite">
            LendLoop is a shared tool shelf for your neighborhood. Put up the ladder you use twice a
            year, borrow a drill for an afternoon, and get a nudge when something is due back.
          </p>
          <div className="mt-8">
            <AuthCta />
          </div>

          <ol className="mt-12 max-w-md space-y-3 border-t border-rule pt-6">
            {STEPS.map((step, i) => (
              <li key={step} className="grid grid-cols-[1.75rem_1fr] text-[0.95rem]">
                <span className="font-condensed font-semibold text-graphite">{i + 1}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </section>

        <PublicBoard />
      </main>

      <footer className="mx-auto w-full max-w-6xl px-5 py-6 text-sm text-graphite sm:px-8">
        Visitors see tool names only. Signed-in neighbors see each other&apos;s first names, never
        contact details.
      </footer>
    </div>
  );
}
