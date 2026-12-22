import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Download, Loader2, Mail } from "lucide-react";
import backend from "@/lib/backend";
import type { hydrants } from "@/client";
import { ACTION_CODES, INSPECTION_CODES, isFault } from "@/lib/hydrantCodes";
import { ReferenceHolder } from "@/components/references/ReferenceHolder";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Segmented } from "@/components/ui/segmented";
import { useToast } from "@/components/ui/use-toast";

// The fault report (John, Nov 2026): every hydrant on the route that isn't
// fully functional, written out to be emailed away — the app opens a new
// email with it in, or it can be copied or downloaded for an attachment.
// Once it's sent, a WC/CC marks those hydrants reported, so the next report
// only has new ones.

const STATION = "B10 Springburn";
// mailto bodies much longer than this get cut off by some mail apps.
const MAILTO_SAFE = 1800;

type Row = hydrants.RouteHydrant & { inspection: hydrants.HydrantInspection };

const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const yn = (v: boolean | null) => (v === null ? "–" : v ? "Y" : "N");
const codeList = (codes: number[], names: Record<number, string>) => codes.map((c) => `${c} ${names[c] ?? ""}`.trim()).join("; ");

function reportText(rows: Row[], watch: string, label: string, year: number): string {
  const lines = [
    `Hydrant fault report — ${STATION}, ${watch} Watch`,
    `Route ${label} · ${year} · ${rows.length} hydrant${rows.length === 1 ? "" : "s"} not fully functional`,
    "",
  ];
  rows.forEach((h, n) => {
    const i = h.inspection;
    lines.push(`${n + 1}. SP ${h.route} #${h.seq} — ${h.street}${h.location ? `, ${h.location}` : ""}${h.ref ? ` (ID ${h.ref})` : ""}`);
    lines.push(`   Inspection: ${codeList(i.inspection_codes, INSPECTION_CODES)}`);
    lines.push(`   Action: ${codeList(i.action_codes, ACTION_CODES) || "–"}`);
    lines.push(`   Lid secured and level: ${yn(i.lid_ok)} · Trip hazard: ${yn(i.trip_hazard)}`);
    if (i.comment) lines.push(`   Comment: ${i.comment}`);
    lines.push(`   Inspected ${date(i.inspected_at)}${i.inspected_by_name ? ` by ${i.inspected_by_name}` : ""}`);
    lines.push("");
  });
  return lines.join("\n");
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function reportCsv(rows: Row[]): string {
  const head = ["Route", "Hydrant", "ID", "Street", "Location", "Inspection codes", "Inspection", "Action codes", "Action",
    "Lid secured", "Trip hazard", "Comment", "Inspected", "Inspected by"];
  const body = rows.map((h) => {
    const i = h.inspection;
    return [
      `SP ${h.route}`, h.seq, h.ref, h.street, h.location,
      i.inspection_codes.join(" "), codeList(i.inspection_codes, INSPECTION_CODES),
      i.action_codes.join(" "), codeList(i.action_codes, ACTION_CODES),
      yn(i.lid_ok), yn(i.trip_hazard), i.comment, date(i.inspected_at), i.inspected_by_name,
    ].map(csvCell).join(",");
  });
  return [head.join(","), ...body].join("\r\n");
}

export function HydrantReport({ open, onOpenChange, data, canMark }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: hydrants.HydrantRouteResponse;
  canMark: boolean;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const faults = useMemo(
    () => data.routes.flatMap((r) => r.hydrants).filter((h): h is Row => !!h.inspection && h.in_use && isFault(h.inspection)),
    [data],
  );
  const fresh = faults.filter((h) => !h.inspection.reported_at);
  const [which, setWhich] = useState<"new" | "all">(fresh.length ? "new" : "all");
  const rows = which === "new" ? fresh : faults;
  const label = data.label ?? "";
  const text = reportText(rows, data.watch, label, data.year);
  const subject = `Hydrant fault report — ${STATION}, ${data.watch} Watch, ${label}, ${data.year}`;

  const mark = useMutation({
    mutationFn: () => backend.hydrants.markHydrantsReported({ year: data.year, hydrant_ids: fresh.map((h) => h.id) }),
    onSuccess: (r) => {
      toast({ title: `Marked ${r.marked} hydrant${r.marked === 1 ? "" : "s"} as reported` });
      qc.invalidateQueries({ queryKey: ["hydrants"] });
      onOpenChange(false);
    },
    onError: (err) => toast({ title: "Couldn't mark them reported", description: err instanceof Error ? err.message : undefined, variant: "destructive" }),
  });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: "Report copied", description: "Paste it into your email." });
    } catch {
      toast({ title: "It wouldn't copy", description: "Select the text and copy it instead.", variant: "destructive" });
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([reportCsv(rows)], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `Hydrant faults ${data.watch} ${label.replace(/\s+/g, "")} ${data.year}.csv` });
    a.click();
    URL.revokeObjectURL(url);
  };
  const mailto = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
  const toMark = canMark && fresh.length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent pinned className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Hydrant fault report</DialogTitle>
          <DialogDescription>
            Every hydrant on {data.watch} Watch's {data.year} route{label && ` (${label})`} that isn't fully functional, written out to email.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Segmented
            label="Which hydrants"
            value={which}
            onChange={setWhich}
            options={[
              { value: "new", label: `Not reported yet (${fresh.length})` },
              { value: "all", label: `All ${data.year} (${faults.length})` },
            ]}
          />
          {rows.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border-strong px-4 py-6 text-center text-sm text-muted-foreground">
              {which === "new" ? "Nothing new to send. Every fault has been reported." : "No faults on this route this year."}
            </p>
          ) : (
            <>
              <pre className="whitespace-pre-wrap rounded-xl border border-border/70 bg-muted/40 p-3.5 font-mono text-xs leading-relaxed [overflow-wrap:anywhere]">{text}</pre>
              {text.length > MAILTO_SAFE && (
                <p className="text-[13px] text-muted-foreground">
                  It's a long one. If your email arrives cut short, use Copy and paste it in, or attach the download.
                </p>
              )}
            </>
          )}
          <p className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
            Hydrant defects are a Reference 2 duty. <ReferenceHolder refNo={2} />
          </p>
        </DialogBody>
        {(rows.length > 0 || toMark) && (
          <DialogFooter>
            {toMark && (
              <div className="flex items-center justify-between gap-3 text-sm max-sm:basis-full! sm:mr-auto">
                <span className="text-muted-foreground">Sent it?</span>
                <Button variant="outline" onClick={() => mark.mutate()} disabled={mark.isPending}>
                  {mark.isPending ? <Loader2 className="animate-spin" /> : <Check />}
                  Mark {fresh.length} as reported
                </Button>
              </div>
            )}
            {rows.length > 0 && (
              <>
                <Button variant="outline" onClick={download} aria-label="Download as a spreadsheet file (.csv)"><Download />.csv</Button>
                <Button variant="outline" onClick={copy}><Copy />Copy</Button>
                <Button asChild><a href={mailto}><Mail />Email it</a></Button>
              </>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
