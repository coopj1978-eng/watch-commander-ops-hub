import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, BookmarkPlus, CalendarPlus, Check, Clock, FilePen, GraduationCap, Loader2, Repeat2, Sun, X } from "lucide-react";
import backend from "@/lib/backend";
import type { assistant, shift_adjustments } from "@/client";
import { useAuth } from "@/App";
import { didntLoad, useRefusal } from "@/lib/loads";
import { toilAfter } from "@/lib/toil";
import { DidntLoad } from "@/components/DidntLoad";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { FORM_FILE_KEY, FormDetails, FormFileActions, type FormCardPayload } from "./FormCard";

// A card the Station Assistant made: what it would add. Nothing happens until
// Confirm — then the card's request goes to the same place the normal form
// sends it, with your own login, so the hub's usual rules and checks apply.
// Notes and forms are confirmed by the assistant's own server: a note is
// saved; a form is filled in, ready to download or email.

const KIND: Record<string, { label: string; Icon: typeof CalendarPlus }> = {
  calendar: { label: "Calendar entry", Icon: CalendarPlus },
  h4h: { label: "Head for Head", Icon: Repeat2 },
  flexi: { label: "Flexi day", Icon: Sun },
  toil: { label: "TOIL", Icon: Clock },
  training: { label: "Training session", Icon: GraduationCap },
  note: { label: "Note", Icon: BookmarkPlus },
  form: { label: "Form to fill in", Icon: FilePen },
};

async function carryOut(p: assistant.ProposalView): Promise<string> {
  const body = p.payload as any;
  switch (p.kind) {
    case "calendar": {
      const e = await backend.calendar.create(body);
      return e?.id ? `Added to the calendar (entry ${e.id})` : "Added to the calendar";
    }
    case "h4h":
    case "flexi": {
      const r = await backend.shift_adjustments.createRequest(body);
      return r?.request?.id ? `Booked (record #${r.request.id})` : "Booked";
    }
    case "toil": {
      const a = await backend.shift_adjustments.create(body);
      return `Booked, and off the crewing board that shift (booking ${a.id})`;
    }
    case "training": {
      const t = await backend.training.create(body);
      return t?.id ? `Planned (training ${t.id})` : "Planned";
    }
  }
  throw new Error("Unknown card.");
}

const errText = (e: unknown) => (e instanceof Error ? e.message : "It didn't work.").replace(/^.*?:\s(?=[A-Z])/, "");

export function ProposalCard({ proposal, onChanged }: { proposal: assistant.ProposalView; onChanged: () => void }) {
  const qc = useQueryClient();
  const [p, setP] = useState(proposal);
  const [showNote, setShowNote] = useState(false);
  const meta = KIND[p.kind] ?? { label: "Suggestion", Icon: CalendarPlus };
  const isBooking = p.kind === "h4h" || p.kind === "flexi";

  // The hub's own Flexi / H4H checks, shown before Confirm.
  const preview = useQuery({
    queryKey: ["assistant-card-preview", p.id],
    queryFn: () => backend.shift_adjustments.previewRequest(p.payload as shift_adjustments.RequestDraft),
    enabled: isBooking && p.status === "pending",
    staleTime: 60_000,
  });
  const no = useRefusal(preview);
  // TOIL can be booked ahead of the hours being on the hub: say so first.
  const { user } = useAuth();
  const toil = p.kind === "toil" ? (p.payload as shift_adjustments.CreateShiftAdjustmentRequest) : null;
  const toilFor = toil?.for_user_id ?? user?.id;
  const year = new Date().getFullYear();
  const hours = useQuery({
    queryKey: ["toil-balance", toilFor, year],
    queryFn: () => backend.toil.balance({ user_id: toilFor!, year }),
    enabled: !!toil && !!toilFor && p.status === "pending",
  });
  const after = toil && hours.data
    ? toilAfter(hours.data.balances.find((b) => b.user_id === toilFor)?.balance ?? 0, Number(toil.toil_hours ?? 0), toil.for_user_id ? "they" : "you")
    : null;

  const warnings = [
    ...(no ? [{ key: "no", label: "The hub won't book this", detail: no.message }] : []),
    ...(preview.data?.checks ?? []).filter((c) => c.state === "warn" || c.state === "fail"),
    ...(after?.short ? [{ key: "toil_hours", label: "TOIL hours", detail: after.text }] : []),
  ];

  const confirm = useMutation({
    mutationFn: async () => {
      if (p.kind === "note" || p.kind === "form") return backend.assistant.decideProposal(p.id, { action: "confirm" });
      let result: string;
      try {
        result = await carryOut(p);
      } catch (e) {
        await backend.assistant.decideProposal(p.id, { action: "failed", result: errText(e) }).catch(() => undefined);
        throw e;
      }
      // It's in the hub now. Even if noting that on the card fails, never offer
      // "Try again" — that would book it twice.
      try {
        return await backend.assistant.decideProposal(p.id, { action: "done", result });
      } catch {
        return { ...p, status: "done", result };
      }
    },
    onSuccess: (next) => {
      setP(next);
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "assistant-chat" && q.queryKey[0] !== FORM_FILE_KEY });
      onChanged();
    },
    onError: (e) => {
      setP((cur) => ({ ...cur, status: "failed", result: errText(e) }));
      onChanged();
    },
  });
  const skip = useMutation({
    mutationFn: () => backend.assistant.decideProposal(p.id, { action: "skip" }),
    onSuccess: (next) => { setP(next); onChanged(); },
  });

  const busy = confirm.isPending || skip.isPending;
  const note = p.kind === "note" ? (p.payload as { title?: string; body?: string; source?: string }) : null;
  const form = p.kind === "form" ? (p.payload as FormCardPayload) : null;

  return (
    <div
      className={cn(
        "rounded-xl border p-3 text-sm",
        p.status === "done" ? "border-emerald-500/30 bg-emerald-500/5"
          : p.status === "skipped" ? "border-border/60 bg-muted/30 opacity-75"
          : p.status === "failed" ? "border-red-500/30 bg-red-500/5"
          : "border-brand/40 bg-card shadow-sm",
      )}
    >
      <div className="flex items-start gap-2.5">
        <meta.Icon className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{meta.label}</p>
          <p className="mt-0.5 break-words font-medium text-foreground">{p.summary}</p>
          {note && p.status !== "skipped" && <p className="mt-0.5 text-xs text-muted-foreground">Only you will see it.</p>}
          {note && (
            <button type="button" className="tap mt-1 text-xs text-brand hover:underline" onClick={() => setShowNote((v) => !v)}>
              {showNote ? "Hide the note" : "Show the note"}
            </button>
          )}
          {note && showNote && (
            <div className="mt-2 whitespace-pre-wrap rounded-lg bg-muted/50 p-2.5 text-xs leading-relaxed text-foreground">
              {note.body}
              {note.source ? `\n\nSource: ${note.source}` : ""}
            </div>
          )}
          {form && <FormDetails payload={form} folded={p.status === "done" || p.status === "skipped"} />}
          {p.status === "pending" && warnings.length > 0 && (
            <ul className="mt-2 space-y-1">
              {warnings.map((w) => (
                <li key={w.key} className="flex items-start gap-1.5 text-xs text-warning">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span><span className="font-medium">{w.label}:</span> {w.detail}</span>
                </li>
              ))}
            </ul>
          )}
          {p.status === "pending" && !no && didntLoad(preview, hours) && (
            <DidntLoad what={toil ? "The TOIL hours" : "The hub's checks on this"} so={toil ? "so check there are enough" : "so look it over before you confirm"} of={[preview, hours]} className="mt-1.5 text-xs" />
          )}
          {p.status === "done" && <p className="mt-1.5 flex items-center gap-1 text-xs font-medium text-success"><Check className="h-3.5 w-3.5" />{p.result || "Done"}</p>}
          {p.status === "skipped" && <p className="mt-1.5 text-xs text-muted-foreground">{form ? "Skipped, so it wasn't filled in." : "Skipped, so it wasn't added."}</p>}
          {p.status === "failed" && <p role="alert" className="mt-1.5 text-xs text-destructive">Didn't work: {p.result || "the hub said no."}</p>}
        </div>
      </div>
      {form && p.status === "done" && <FormFileActions id={p.id} payload={form} />}
      {(p.status === "pending" || p.status === "failed") && (
        <div className="mt-2.5 flex flex-wrap gap-2 pl-6">
          <Button type="button" size="sm" disabled={busy} onClick={() => confirm.mutate()}>
            {confirm.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Check className="mr-1.5 h-4 w-4" />}
            {p.status === "failed" ? "Try again" : p.kind === "note" ? "Save" : "Confirm"}
          </Button>
          {p.status === "pending" && (
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => skip.mutate()}>
              <X className="mr-1.5 h-4 w-4" />Skip
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
