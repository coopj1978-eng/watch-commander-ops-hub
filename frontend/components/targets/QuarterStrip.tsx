import { useEffect, useRef } from "react";
import { useQueries } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import backend from "@/lib/backend";
import type { activity, inspection_plans } from "@/client";
import { didntLoad } from "@/lib/loads";
import { cn } from "@/lib/utils";
import { COMMUNITY_TAP_MIN, COMMUNITY_TARGET_Q, HFSV_TARGET_Q } from "@/lib/targets";
import { currentFyQuarter, fyLabel, fyQuarter, multiStoryPeriod, pace, quarterTime, type QuarterNo } from "@/lib/quarters";
import { BAR_COLOUR } from "./TargetParts";

// The year as four quarter tiles: each shows HFSV, community and multi-storey
// progress, and picking one switches the cards below to that quarter. Replaces
// the old Year at a Glance table and Period Selection card. Uses the same
// query keys as the cards, so the selected quarter costs nothing extra.

const QS: QuarterNo[] = [1, 2, 3, 4];

export function QuarterStrip({
  watch, fy, selected, onSelect, onFy,
}: {
  watch: string; fy: number; selected: QuarterNo; onSelect: (q: QuarterNo) => void; onFy: (fy: number) => void;
}) {
  const now = currentFyQuarter();

  // On a phone the four tiles are a strip you swipe along. Bring the picked
  // quarter into view — it opened on Q1 whatever the time of year, so in
  // October "this quarter" was two swipes away. Sideways only: the page
  // itself doesn't move.
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = strip.current;
    const tile = el?.querySelector<HTMLElement>(`[data-q="${selected}"]`);
    if (!el || !tile || el.scrollWidth <= el.clientWidth) return;
    el.scrollTo({ left: tile.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft - 16 });
  }, [selected, fy]);

  const results = useQueries({
    queries: QS.flatMap((q) => [
      {
        queryKey: ["activities", "hfsv", watch, fy, q],
        queryFn: () => backend.activity.list({ type: "hfsv", watch: watch || undefined, financial_year: fy, quarter: q }),
        enabled: !!watch,
      },
      {
        queryKey: ["activities", "community", watch, fy, q],
        queryFn: () => backend.activity.list({ type: "community", watch: watch || undefined, financial_year: fy, quarter: q }),
        enabled: !!watch,
      },
      {
        queryKey: ["assignments", "multistory", watch, fy, q],
        queryFn: () => backend.inspection_plans.listAssignments({ plan_type: "multistory", watch: watch || undefined, ...multiStoryPeriod(fyQuarter(fy, q)) }),
        enabled: !!watch,
      },
    ]),
  });

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <div className="text-sm font-medium text-muted-foreground">Financial year</div>
        <div className="flex items-center gap-1">
          <button onClick={() => onFy(fy - 1)} className="grid h-7 w-7 pointer-coarse:h-11 pointer-coarse:w-11 place-items-center rounded-md hover:bg-muted" aria-label="Previous year">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[64px] text-center font-mono text-sm font-semibold tabular-nums">{fyLabel(fy)}</span>
          <button
            onClick={() => onFy(fy + 1)}
            disabled={fy >= now.fy}
            className="grid h-7 w-7 pointer-coarse:h-11 pointer-coarse:w-11 place-items-center rounded-md hover:bg-muted disabled:opacity-30"
            aria-label="Next year"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div ref={strip} className="-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-4 sm:overflow-visible sm:px-0 [scrollbar-width:none]">
        {QS.map((q, i) => {
          const fq = fyQuarter(fy, q);
          const time = quarterTime(fq);
          const [hfQ, cmQ, msQ] = results.slice(i * 3, i * 3 + 3);
          const hf = hfQ.data as activity.ListActivitiesResponse | undefined;
          const cm = cmQ.data as activity.ListActivitiesResponse | undefined;
          const ms = msQ.data as inspection_plans.ListAssignmentsResponse | undefined;
          const msDone = ms?.totals?.complete ?? 0;
          const msTotal = msDone + (ms?.totals?.pending ?? 0);
          const rows = [
            { k: "HFSV", q: hfQ, done: hf?.total_completed ?? 0, target: HFSV_TARGET_Q, extra: true },
            { k: "Community", q: cmQ, done: cm?.total_completed ?? 0, target: COMMUNITY_TARGET_Q, extra: (cm?.total_tap_completed ?? 0) >= COMMUNITY_TAP_MIN },
            { k: "Multi-storey", q: msQ, done: msDone, target: msTotal, extra: true },
          ];
          const isNow = fy === now.fy && q === now.q;
          const isSel = q === selected;
          return (
            <button
              key={q}
              type="button"
              data-q={q}
              onClick={() => onSelect(q)}
              aria-pressed={isSel}
              className={cn(
                "group @container min-w-[220px] snap-start rounded-2xl border bg-card p-4 text-left transition sm:min-w-0",
                isSel ? "border-brand shadow-md ring-1 ring-brand" : "border-border/70 hover:border-brand/40 hover:shadow-sm",
              )}
            >
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <span className="text-lg font-semibold">Q{q}</span>
                  {/* On its own line in a narrow card (a tablet), rather than split in two. */}
                  <span className="ml-2 whitespace-nowrap text-sm text-muted-foreground @max-[10rem]:ml-0 @max-[10rem]:block">{fq.months}</span>
                </div>
                {isNow ? (
                  <span className="rounded-full bg-brand px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-brand-foreground">Now</span>
                ) : time.phase === "future" ? (
                  <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Upcoming</span>
                ) : null}
              </div>
              <div className="mt-3 space-y-2">
                {rows.map((r) => {
                  const known = r.q.data !== undefined;
                  const p = pace(r.done, known ? r.target : 0, time.elapsed, time.phase, r.extra);
                  const pct = r.target > 0 ? Math.min(100, (r.done / r.target) * 100) : 0;
                  return (
                    <div key={r.k}>
                      <div className="flex items-baseline justify-between text-[11px]">
                        <span className="text-muted-foreground">{r.k}</span>
                        <span className="font-mono tabular-nums">
                          {didntLoad(r.q) ? <span className="font-sans text-muted-foreground">Didn't load</span>
                            : !known ? <span className="text-muted-foreground">…</span>
                              : r.target === 0 ? <span className="text-muted-foreground">—</span> : `${r.done}/${r.target}`}
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                        <div className={cn("h-full rounded-full transition-[width] duration-700", BAR_COLOUR[p.state])} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
