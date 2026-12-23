import { useQueries } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import backend from "@/lib/backend";
import type { activity, hydrants, inspection_plans } from "@/client";
import { useAuth } from "@/App";
import { DidntLoad } from "@/components/DidntLoad";
import { didntLoad, type Asked } from "@/lib/loads";
import { COMMUNITY_TAP_MIN, COMMUNITY_TARGET_Q, HFSV_TARGET_Q } from "@/lib/targets";
import { PACE_LABEL, currentFyQuarter, multiStoryPeriod, pace, quarterTime, type Pace } from "@/lib/quarters";
import { PACE_TEXT, PaceTick, TargetRing, showsPaceTick } from "@/components/targets/TargetParts";
import { cn } from "@/lib/utils";

// The watch's four targets as rings (Nov 2026) — the dashboard's at-a-glance
// version of the Targets page, with the same pace tick: HFSV and community for
// the financial quarter, multi-storey for the same months on its own programme,
// hydrants for the calendar year.
// Replaces the Performance Summary card and the HFSV tile. Same queries as the
// Targets page, so the two always agree.

function yearTime(year: number) {
  const now = Date.now();
  const s = new Date(year, 0, 1).getTime();
  const e = new Date(year, 11, 31).getTime();
  return now < s ? { elapsed: 0, phase: "future" as const } : now > e ? { elapsed: 1, phase: "past" as const } : { elapsed: (now - s) / (e - s), phase: "now" as const };
}

function Ring({ q, label, done, target, p, note, to }: { q: Asked; label: string; done: number; target: number; p: Pace; note?: string; to: string }) {
  // Nothing in it until its count is in: "0 of 36, 32 behind" isn't so while it loads.
  if (q.data === undefined) {
    return (
      <Link to={to} className="flex min-w-0 flex-col items-center gap-1.5 rounded-xl p-1 text-center transition-colors hover:bg-muted/50">
        <TargetRing actual={0} target={0} pace={pace(0, 0, 0, "now")} size={68} stroke={6}>
          <span className="font-mono text-sm font-semibold leading-none text-muted-foreground">–</span>
        </TargetRing>
        <span className="text-xs font-semibold">{label}</span>
        <span className="text-[11px] leading-tight text-muted-foreground">{didntLoad(q) ? "Didn't load" : "Loading…"}</span>
      </Link>
    );
  }
  const word =
    p.state === "behind" || p.state === "late" ? `${p.behindBy} behind`
      : p.state === "none" ? "No target" : PACE_LABEL[p.state];
  return (
    <Link to={to} className="group flex min-w-0 flex-col items-center gap-1.5 rounded-xl p-1 text-center transition-colors hover:bg-muted/50">
      <TargetRing actual={done} target={target} pace={p} size={68} stroke={6}>
        <span className="font-mono text-sm font-semibold tabular-nums leading-none">
          {done}<span className="text-muted-foreground">/{target}</span>
        </span>
      </TargetRing>
      <span className="text-xs font-semibold">{label}</span>
      <span className={cn("text-[11px] leading-tight", PACE_TEXT[p.state], p.state !== "upcoming" && p.state !== "none" && "font-semibold")}>
        {word}
      </span>
      {note && <span className="text-[10.5px] text-muted-foreground">{note}</span>}
    </Link>
  );
}

export function TargetRings() {
  const { user } = useAuth();
  const watch = user?.watch_unit ?? "";
  const fq = currentFyQuarter();
  const t = quarterTime(fq);
  const year = new Date().getFullYear();
  const yt = yearTime(year);

  const asked = useQueries({
    queries: [
      { queryKey: ["activities", "hfsv", watch, fq.fy, fq.q], queryFn: () => backend.activity.list({ type: "hfsv", watch, financial_year: fq.fy, quarter: fq.q }), enabled: !!watch },
      { queryKey: ["activities", "community", watch, fq.fy, fq.q], queryFn: () => backend.activity.list({ type: "community", watch, financial_year: fq.fy, quarter: fq.q }), enabled: !!watch },
      { queryKey: ["assignments", "multistory", watch, fq.fy, fq.q], queryFn: () => backend.inspection_plans.listAssignments({ plan_type: "multistory", watch, ...multiStoryPeriod(fq) }), enabled: !!watch },
      { queryKey: ["hydrants", "summary", year], queryFn: () => backend.hydrants.getHydrantSummary({ year }), enabled: !!watch },
    ],
  });
  if (!watch) return null;
  const [hf, cm, ms, hy] = asked;

  const hfDone = (hf.data as activity.ListActivitiesResponse | undefined)?.total_completed ?? 0;
  const cmData = cm.data as activity.ListActivitiesResponse | undefined;
  const cmDone = cmData?.total_completed ?? 0;
  const tap = cmData?.total_tap_completed ?? 0;
  const msData = ms.data as inspection_plans.ListAssignmentsResponse | undefined;
  const msDone = msData?.totals?.complete ?? 0;
  const msTotal = msDone + (msData?.totals?.pending ?? 0);
  const hyMine = (hy.data as hydrants.HydrantSummaryResponse | undefined)?.watches.find((w) => w.watch.toLowerCase() === watch.toLowerCase());
  const hyDone = hyMine?.done ?? 0;
  const hyTotal = hyMine?.total ?? 0;
  const hfP = pace(hfDone, HFSV_TARGET_Q, t.elapsed, t.phase);
  const cmP = pace(cmDone, COMMUNITY_TARGET_Q, t.elapsed, t.phase, tap >= COMMUNITY_TAP_MIN);
  const msP = pace(msDone, msTotal, t.elapsed, t.phase);
  const hyP = pace(hyDone, hyTotal, yt.elapsed, yt.phase);
  const anyTick = (!!hf.data && showsPaceTick(hfP, HFSV_TARGET_Q)) || (!!cm.data && showsPaceTick(cmP, COMMUNITY_TARGET_Q))
    || (!!ms.data && showsPaceTick(msP, msTotal)) || (!!hy.data && showsPaceTick(hyP, hyTotal));

  return (
    <section aria-label="Targets" className="@container rounded-2xl border border-border/70 bg-card shadow-card p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">Targets</h2>
        <Link to="/targets" className="tap text-xs text-muted-foreground hover:text-foreground">
          {fq.label} · day {t.dayOf} of {t.totalDays} →
        </Link>
      </div>
      {/* Four across when the card is wide enough, two by two in a narrow column. */}
      <div className="mt-3 grid grid-cols-2 gap-y-3 @[19rem]:grid-cols-4">
        <Ring q={hf} label="HFSV" done={hfDone} target={HFSV_TARGET_Q} p={hfP} to="/targets" />
        <Ring q={cm} label="Community" done={cmDone} target={COMMUNITY_TARGET_Q} p={cmP} to="/targets" note={`TAP ${tap}/${COMMUNITY_TAP_MIN}`} />
        <Ring q={ms} label="Multi-storey" done={msDone} target={msTotal} p={msP} to="/targets" />
        <Ring q={hy} label="Hydrants" done={hyDone} target={hyTotal} p={hyP} to="/hydrants" note={`${year} route`} />
      </div>
      {didntLoad(...asked) && (
        <DidntLoad what={asked.every((q) => didntLoad(q)) ? "The targets" : "Some of the targets"} of={asked} className="mt-3 border-t border-border/60 pt-2.5" />
      )}
      {anyTick && (
        <p className="mt-3 flex items-center gap-1.5 border-t border-border/60 pt-2.5 text-[11px] text-muted-foreground">
          <PaceTick /> The tick on a ring is where we should be by today
        </p>
      )}
    </section>
  );
}
