import Link from "next/link";

/** Wordmark: a small inventory tag and the name. */
export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2.5 rounded-sm" aria-label="LendLoop home">
      <svg aria-hidden viewBox="0 0 32 20" className="h-5 w-8">
        <path
          d="M7 1h23a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7L1 13V7z"
          fill="var(--color-manila)"
          stroke="var(--color-ink)"
          strokeWidth="1.5"
        />
        <circle cx="8" cy="10" r="2.2" fill="var(--color-paper)" stroke="var(--color-ink)" strokeWidth="1.5" />
      </svg>
      <span className="font-expanded text-lg font-[800] tracking-tight">LendLoop</span>
    </Link>
  );
}
