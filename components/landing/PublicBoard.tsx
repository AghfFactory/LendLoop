"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { CATEGORY_LABELS } from "@/convex/lib/constants";

const TILTS = [-2.5, 1.5, -1, 3, -3, 0.5, 2, -1.5, 1];

/** The public list of available tools, hung on a pegboard. Name and category only. */
export function PublicBoard() {
  const tools = useQuery(api.tools.listPublic);

  return (
    <section aria-labelledby="board-title" className="flex flex-col">
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <h2 id="board-title" className="font-semibold">
          On the board now
        </h2>
        {tools && (
          <p className="text-sm text-graphite">
            {tools.length === 1 ? "1 tool" : `${tools.length} tools`} ready to borrow
          </p>
        )}
      </div>

      <div className="pegboard min-h-[22rem] flex-1 rounded-lg p-5 shadow-[inset_0_1px_0_rgb(255_255_255/0.35),inset_0_-2px_0_rgb(0_0_0/0.06)] sm:p-7">
        {tools === undefined ? (
          <p role="status" className="rounded bg-paper/80 px-3 py-2 text-graphite">
            Loading the board…
          </p>
        ) : tools.length === 0 ? (
          <p className="max-w-xs rounded bg-paper/85 px-4 py-3 text-graphite">
            The board is empty. Sign in and hang up the first tool.
          </p>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(11.5rem,1fr))] gap-x-5 gap-y-6">
            {tools.map((tool, i) => (
              <li
                key={tool._id}
                className="hanging-tag relative"
                style={
                  {
                    "--tilt": `${TILTS[i % TILTS.length]}deg`,
                    "--delay": `${Math.min(i, 14) * 45}ms`,
                  } as React.CSSProperties
                }
              >
                {/* the peg the tag hangs from */}
                <span
                  aria-hidden
                  className="absolute top-1/2 left-[16px] z-10 size-[11px] -translate-y-1/2 rounded-full bg-[#5d675a] shadow-[inset_1px_1px_0_rgb(255_255_255/0.35)]"
                />
                <div className="tag-shape relative flex min-h-[4.25rem] flex-col justify-center bg-manila py-2.5 pr-3 pl-10 shadow-[0_2px_0_var(--color-manila-edge)]">
                  <span
                    aria-hidden
                    className="absolute top-1/2 left-[12px] size-[19px] -translate-y-1/2 rounded-full border-2 border-manila-edge bg-peg"
                  />
                  <span className="font-condensed leading-tight font-semibold text-ink">{tool.name}</span>
                  <span className="mt-0.5 text-[0.8rem] text-ink/65">{CATEGORY_LABELS[tool.category]}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
