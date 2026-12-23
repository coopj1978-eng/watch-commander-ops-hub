import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import backend from "@/lib/backend";
import type { shift_adjustments } from "@/client";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { FileUp, Loader2 } from "lucide-react";
import { refreshCalendar } from "@/lib/calendarQueries";
import { KIND_LABEL, parseScheduleCsv, type RosterKind, type ScheduleRow } from "@/lib/rosterDays";
import { ROSTER_DAYS_KEY } from "./RosterDayDialog";

// Admin: load a year's schedule (John, 25 Nov 2026). The file is one line per
// person per day — payroll number, date, code — holding only the days that
// differ from the watch's rota: orange days, purple shifts, courses, moved
// leave. It's checked first and nothing is saved until you say so. Sickness
// codes are never kept (the server drops them too).

type Result = shift_adjustments.ImportRosterDaysResponse;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Summary({ r }: { r: Result }) {
  const kinds = Object.entries(r.by_kind).sort((a, b) => b[1] - a[1]);
  const skipped = Object.entries(r.skipped).sort((a, b) => b[1] - a[1]);
  return (
    <div className="space-y-2 rounded-xl bg-muted/60 p-4 text-sm">
      <p className="font-medium text-foreground">
        {plural(r.days, "day")} for {plural(r.people, "person", "people")}
        {!r.dry_run && <>: {r.added} added{r.kept > 0 ? `, ${r.kept} left as they were (already confirmed or changed by hand)` : ""}</>}
      </p>
      {kinds.length > 0 && (
        <p className="text-muted-foreground">
          {kinds.map(([k, n]) => `${n} ${(KIND_LABEL[k as RosterKind] ?? k).toLowerCase()}`).join(", ")}
        </p>
      )}
      {r.unmatched.length > 0 && (
        <p className="text-warning">
          Nobody in the hub has {r.unmatched.length === 1 ? "this payroll number" : "these payroll numbers"}, so their days are left out:{" "}
          <span className="font-mono">{r.unmatched.join(", ")}</span>. Add the person (or their payroll number) and load the file again.
        </p>
      )}
      {skipped.length > 0 && (
        <p className="text-muted-foreground">Codes not kept: {skipped.map(([c, n]) => `${c} (${n})`).join(", ")}.</p>
      )}
      {r.bad > 0 && <p className="text-muted-foreground">{plural(r.bad, "line")} couldn't be read.</p>}
    </div>
  );
}

export function ScheduleImport() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<ScheduleRow[]>([]);
  const [unreadable, setUnreadable] = useState(0);
  const [checked, setChecked] = useState<Result | null>(null);
  const [loaded, setLoaded] = useState<Result | null>(null);

  const failed = (e: unknown) =>
    toast({ title: "That didn't work", description: e instanceof Error ? e.message : "Try again.", variant: "destructive" });
  const check = useMutation({
    mutationFn: (r: ScheduleRow[]) => backend.shift_adjustments.importRosterDays({ rows: r, dry_run: true }),
    onSuccess: setChecked,
    onError: failed,
  });
  const load = useMutation({
    mutationFn: () => backend.shift_adjustments.importRosterDays({ rows }),
    onSuccess: (r) => {
      setLoaded(r);
      setChecked(null);
      qc.invalidateQueries({ queryKey: [ROSTER_DAYS_KEY] });
      refreshCalendar(qc);
      toast({ title: "Schedule loaded", description: `${plural(r.added, "day")} added to ${plural(r.people, "calendar")}.` });
    },
    onError: failed,
  });

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setLoaded(null); setChecked(null);
    const parsed = parseScheduleCsv(await file.text());
    setFileName(file.name); setRows(parsed.rows); setUnreadable(parsed.bad);
    if (parsed.rows.length === 0) {
      toast({ title: "No days found in that file", description: "Each line needs a payroll number, a date and a code.", variant: "destructive" });
      return;
    }
    check.mutate(parsed.rows);
  };

  return (
    <section className="max-w-3xl space-y-4 rounded-2xl border border-border/70 bg-card p-4 shadow-card sm:p-5">
      <div>
        <h2 className="text-sm font-semibold">Load a year's schedule</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Puts each person's orange days and purple shifts for the year on their own calendar. Orange days show faint
          until the person or their WC/CC confirms them. Loading a year again replaces what was loaded before, but never
          a day someone has already confirmed or changed.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={input}
          type="file"
          accept=".csv,.txt,text/csv,text/plain"
          className="hidden"
          aria-label="Schedule file"
          onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }}
        />
        <Button variant="outline" onClick={() => input.current?.click()} disabled={check.isPending || load.isPending}>
          {check.isPending ? <Loader2 className="animate-spin" /> : <FileUp />}Choose the file
        </Button>
        <span className="min-w-0 break-words text-sm text-muted-foreground">
          {check.isPending
            ? "Checking the file…"
            : fileName
              ? `${fileName}: ${plural(rows.length, "line")}${unreadable ? `, ${unreadable} couldn't be read` : ""}`
              : "One line per day: payroll number, date, code"}
        </span>
      </div>
      {checked && (
        <>
          <Summary r={checked} />
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => load.mutate()} disabled={load.isPending || checked.days === 0}>
              {load.isPending && <Loader2 className="animate-spin" />}
              {load.isPending ? "Loading…" : `Put ${plural(checked.days, "day")} on ${plural(checked.people, "calendar")}`}
            </Button>
            <span className="text-sm text-muted-foreground">Nothing has been saved yet.</span>
          </div>
        </>
      )}
      {loaded && <Summary r={loaded} />}
    </section>
  );
}
