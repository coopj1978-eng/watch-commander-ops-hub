import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ExternalLink, Pencil } from "lucide-react";
import backend from "@/lib/backend";
import type { references } from "@/client";
import { useAuth } from "@/App";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DidntLoad } from "@/components/DidntLoad";
import { PageHeader } from "@/components/PageHeader";
import { WatchDot } from "@/components/WatchBadge";
import { useToast } from "@/components/ui/use-toast";
import { REFERENCE_START, REFERENCE_WATCHES, nextChangeYear, nextReferenceCard, periodLabel, referenceHolders, watchReferences } from "@/lib/referenceRota";
import { coverNow, useReferences } from "@/lib/references";
import { ReferenceHeader } from "@/components/tasks/RoutineHeader";
import { joinTypedLine, splitTypedLine } from "@/lib/lineLinks";
import { glide } from "@/lib/glide";
import { didntLoad } from "@/lib/loads";
import { sideScroll } from "@/lib/sideScroll";

// Station references (Nov 2026): the station standards' Appendix A (the five
// watch references and the duties for all watches) and Appendix B (the
// 10-year planner) in one place. Each watch holds a reference for two years
// and is secondary on the next one — covering it when the main watch is off.
// WCs and CCs can edit the wording; who holds what comes from the planner.
// Each reference also has monthly, quarterly and annual cards of checks that
// go on the holding watch's shift board (lib/referenceRota.ts on the server).
// On a phone each reference folds to its heading, all but your own watch's;
// a link to one ("#ref-3") opens it.

type Ref = references.StationReference;

/** "## Heading" lines and "- item" lines ⇄ sections, for the editor. */
const toText = (sections: references.ReferenceSection[]) =>
  sections.map((s) => [`## ${s.heading}`, ...s.items.map((i) => `- ${i}`)].join("\n")).join("\n\n");
function fromText(text: string): references.ReferenceSection[] {
  const out: references.ReferenceSection[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#")) out.push({ heading: line.replace(/^#+\s*/, ""), items: [] });
    else {
      if (!out.length) out.push({ heading: "", items: [] });
      out[out.length - 1].items.push(line.replace(/^[-•*]\s*/, ""));
    }
  }
  return out;
}

export default function References() {
  const { user } = useAuth();
  const { hash } = useLocation();
  const year = new Date().getFullYear();
  const watch = user?.watch_unit ?? "";
  const mine = watch ? watchReferences(watch, year) : null;
  const canEdit = user?.role === "WC" || user?.role === "CC";
  const refsQ = useReferences();
  const loading = !refsQ.data;
  const byRef = new Map((refsQ.data ?? []).map((r) => [r.ref, r]));

  useEffect(() => {
    if (!hash || loading) return;
    document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: glide(), block: "start" });
  }, [hash, loading]);

  const blocks = [0, 1, 2, 3, 4].map((i) => REFERENCE_START + i * 2 + 10 * Math.floor((year - REFERENCE_START) / 10));

  // On a phone the planner scrolls sideways: open it on the current two
  // years (it showed 2022–2025 and cut "now" off the edge), with the watch
  // names staying put down the left.
  const planner = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = planner.current;
    const now = el?.querySelector<HTMLElement>("[data-now]");
    const first = el?.querySelector<HTMLElement>("th");
    if (!el || !now || !first || el.scrollWidth <= el.clientWidth) return;
    el.scrollTo({ left: now.offsetLeft - first.offsetWidth });
  }, []);
  useEffect(() => sideScroll(planner.current), []);

  return (
    <div className="flex flex-col" style={{ gap: "var(--gap-section)" }}>
      <PageHeader title="Watch references">
        Each watch holds a reference for two years and covers the next one when its main watch is off.
        They all move on together on <span className="font-medium text-foreground">1 January {nextChangeYear(year)}</span>.
      </PageHeader>

      {/* ── The 10-year planner ─────────────────────────────────────────── */}
      <section aria-label="10-year planner" className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card">
        {/* Only the table scrolls sideways; the note under it stays put. */}
        <div ref={planner} className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-border/60 text-left">
              <th className="stays-left bg-card px-4 py-2.5 text-xs font-medium text-muted-foreground">Watch</th>
              {blocks.map((b) => (
                <th key={b} data-now={periodLabel(b) === periodLabel(year) ? "" : undefined} className={cn("whitespace-nowrap px-3 py-2.5 font-mono text-xs font-semibold", periodLabel(b) === periodLabel(year) ? "text-foreground" : "text-muted-foreground")}>
                  {periodLabel(b)}{periodLabel(b) === periodLabel(year) && <span className="ml-1.5 rounded-full bg-brand px-2 py-0.5 font-sans text-[11px] font-semibold text-brand-foreground">Now</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {REFERENCE_WATCHES.map((w) => (
              <tr key={w} className={cn("border-b border-border/40 last:border-0", w === watch && "bg-muted/40")}>
                <td className={cn("stays-left whitespace-nowrap px-4 py-2 font-medium", w === watch ? "bg-muted" : "bg-card")}><WatchDot watch={w} size="sm" /> <span className="ml-1.5">{w}</span>{w === watch && <span className="ml-1.5 text-xs text-muted-foreground">(you)</span>}</td>
                {blocks.map((b) => {
                  const r = watchReferences(w, b)!;
                  const now = periodLabel(b) === periodLabel(year);
                  return (
                    <td key={b} className={cn("whitespace-nowrap px-3 py-2", now && "bg-muted/60")}>
                      <span className={cn("font-semibold", !now && "text-muted-foreground")}>Ref {r.main}</span>
                      <span className="ml-1.5 text-xs text-muted-foreground">sec. {r.secondary}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <p className="border-t border-border/60 px-4 py-2 text-xs text-muted-foreground">Runs 1 January – 31 December; the ten-year cycle started in {REFERENCE_START} and repeats.</p>
      </section>

      {/* ── The references ────────────────────────────────────────────────
          Saving one replaces its duties, or its cards, with what's in the
          boxes, so there's no Edit until what it says now is in them. */}
      {didntLoad(refsQ) ? <DidntLoad what="What each reference covers" of={refsQ} variant="card" /> : <>
      <div className="grid gap-4 lg:grid-cols-2">
        {[1, 2, 3, 4, 5].map((n) => (
          <ReferenceCard
            key={n}
            n={n}
            data={byRef.get(n)}
            loading={loading}
            canEdit={canEdit && !loading}
            badge={mine?.main === n ? "Your watch" : mine?.secondary === n ? "Your secondary" : null}
          />
        ))}
      </div>
      <ReferenceCard n={0} data={byRef.get(0)} loading={loading} canEdit={canEdit && !loading} badge={null} />
      </>}
    </div>
  );
}

function ReferenceCard({ n, data, loading, canEdit, badge }: { n: number; data?: Ref; loading: boolean; canEdit: boolean; badge: string | null }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { hash, key: visit } = useLocation();
  const year = new Date().getFullYear();
  const linkedTo = hash === `#ref-${n}`;
  // null until this person folds or opens it themselves. Only a phone folds.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? (badge === "Your watch" || linkedTo);
  useEffect(() => { if (linkedTo) setChosen(true); }, [linkedTo, visit]);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const all = n === 0;
  const holders = all ? null : referenceHolders(n, year);
  const cover = all ? null : coverNow(n);

  const save = useMutation({
    mutationFn: () => backend.references.saveReference(n, { title: title.trim(), sections: fromText(text) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["references"] });
      setEditing(false);
      toast({ title: `${all ? "All watches" : `Reference ${n}`} saved` });
    },
    onError: (e) => toast({ title: "Couldn't save", description: (e as Error).message, variant: "destructive" }),
  });

  return (
    <section id={`ref-${n}`} className={cn("scroll-mt-24 rounded-2xl border bg-card shadow-card", badge === "Your watch" ? "border-brand/60 ring-1 ring-brand/25" : "border-border", all && "lg:col-span-2")}>
      <header className={cn("relative flex items-start gap-3 px-4 py-3.5 sm:px-5 md:border-b md:border-border/70", open && "border-b border-border/70")}>
        <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl font-mono text-lg font-semibold", all ? "bg-muted" : "bg-brand-soft text-brand-strong")}>{all ? "★" : n}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold">
              {/* On a phone the whole heading opens and folds it. */}
              <button
                type="button"
                aria-expanded={open}
                aria-controls={`ref-${n}-body`}
                onClick={() => setChosen(!open)}
                className="text-left outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-ring md:hidden"
              >
                {all ? "All watches" : `Reference ${n}`}
              </button>
              <span className="max-md:hidden">{all ? "All watches" : `Reference ${n}`}</span>
            </h2>
            {badge && (
              <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", badge === "Your watch" ? "bg-brand text-brand-foreground" : "bg-brand-soft text-brand-strong")}>{badge}</span>
            )}
          </div>
          <p className="text-sm text-muted-foreground">{data?.title ?? (loading ? "Loading…" : "Not written up yet")}</p>
          {holders && (
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <span className="inline-flex items-center gap-1.5"><span className="text-muted-foreground">Main</span> <WatchDot watch={holders.main} size="sm" /> <span className="font-medium">{holders.main}<span className="max-sm:sr-only"> Watch</span></span></span>
              <span className="inline-flex items-center gap-1.5"><span className="text-muted-foreground">Secondary</span> <WatchDot watch={holders.secondary} size="sm" /> <span className="font-medium">{holders.secondary}<span className="max-sm:sr-only"> Watch</span></span></span>
              <span className="text-muted-foreground">
                {cover?.as === "main" ? `${cover.watch} Watch is on duty now` : cover?.as === "secondary" ? `${holders.main} Watch is off, so ${cover.watch} Watch covers it now` : "Neither is on duty now"}
              </span>
            </div>
          )}
        </div>
        {canEdit && !editing && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => { setTitle(data?.title ?? ""); setText(toText(data?.sections ?? [])); setChosen(true); setEditing(true); }}
            className={cn("relative z-10 pointer-coarse:min-w-11", !open && "max-md:hidden")}
          >
            <Pencil /><span className="max-sm:sr-only">Edit</span>
          </Button>
        )}
        <ChevronDown aria-hidden="true" className={cn("mt-2.5 h-5 w-5 shrink-0 text-muted-foreground transition-transform md:hidden", open && "rotate-180")} />
      </header>

      <div id={`ref-${n}-body`} className={cn(!open && "max-md:hidden")}>
      <div className="px-4 py-3.5 sm:px-5">
        {editing ? (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!save.isPending && title.trim()) save.mutate(); }}>
            <Field label="Title">
              <Input value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            {/* Above the box, not under it: the box is as long as the duties. */}
            <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm">
              Start a line with "##" to make it a heading. Every other line is a duty.
            </p>
            <Field label="Duties">
              <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={14} className="leading-relaxed" />
            </Field>
            <div className="flex gap-2">
              <Button type="submit" disabled={save.isPending || !title.trim()}>{save.isPending ? "Saving…" : "Save"}</Button>
              <Button type="button" variant="outline" onClick={() => setEditing(false)}>Cancel</Button>
            </div>
          </form>
        ) : data?.sections.length ? (
          <div className={cn("grid gap-x-8 gap-y-4", all && "md:grid-cols-2")}>
            {data.sections.map((s, i) => (
              <div key={i}>
                {s.heading && <h3 className="text-sm font-semibold">{s.heading}</h3>}
                <ul className="mt-1.5 space-y-1.5">
                  {s.items.map((item, j) => (
                    <li key={j} className="flex gap-2 text-sm text-muted-foreground"><span aria-hidden className="mt-2 h-1 w-1 shrink-0 rounded-full bg-muted-foreground" /><span>{item}</span></li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{loading ? "Loading…" : canEdit ? "No duties written up yet. Press Edit to add them." : "No duties written up yet."}</p>
        )}
      </div>
      {!all && <ReferenceCards n={n} cards={data?.cards ?? []} canEdit={canEdit} holder={holders!.main} />}
      </div>
    </section>
  );
}

const CADENCES = [
  { key: "monthly", label: "Monthly", when: "Last tour of each month" },
  { key: "quarterly", label: "Quarterly", when: "Last tour of each quarter (Jun, Sep, Dec, Mar)" },
  { key: "annual", label: "Annual", when: "Last tour of the year" },
] as const;
const day = (d: Date) => d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

/** The reference's monthly / quarterly / annual cards of checks, as they go on the holding watch's board. */
function ReferenceCards({ n, cards, canEdit, holder }: { n: number; cards: references.ReferenceCard[]; canEdit: boolean; holder: string }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [links, setLinks] = useState<Record<string, string>>({});
  const card = (k: string) => cards.find((c) => c.cadence === k);
  const today = new Date();

  const save = useMutation({
    mutationFn: () => backend.references.saveReferenceCards(n, {
      cards: CADENCES.map((c) => {
        // A web address at the end of a line makes that check's wording a
        // link (John, 25 Nov 2026). The tick on the card still ticks.
        const lines = draft[c.key].split("\n").map(splitTypedLine).filter((l) => l.label);
        return {
          cadence: c.key,
          items: lines.map((l) => l.label),
          links: lines.flatMap((l) => (l.url ? [{ label: l.label, url: l.url }] : [])),
          link: links[c.key].trim() || null,
        };
      }),
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["references"] });
      qc.invalidateQueries({ queryKey: ["tasks"] });
      qc.invalidateQueries({ queryKey: ["task-templates"] });
      setEditing(false);
      toast({ title: `Reference ${n} cards saved` });
    },
    onError: (e) => toast({ title: "Couldn't save the cards", description: (e as Error).message, variant: "destructive" }),
  });
  const startEdit = () => {
    setDraft(Object.fromEntries(CADENCES.map((c) => {
      const cur = card(c.key);
      const urlOf = new Map((cur?.links ?? []).map((l) => [l.label, l.url]));
      return [c.key, (cur?.items ?? []).map((i) => joinTypedLine(i, urlOf.get(i))).join("\n")];
    })));
    setLinks(Object.fromEntries(CADENCES.map((c) => [c.key, card(c.key)?.link ?? ""])));
    setEditing(true);
  };

  return (
    <div className="border-t border-border/60 px-4 py-3.5 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Cards on {holder} Watch's board</h3>
        {canEdit && !editing && (
          <Button variant="outline" size="sm" onClick={startEdit}><Pencil />Edit cards</Button>
        )}
      </div>
      <p className="mt-0.5 text-xs text-muted-foreground">
        Each card comes up on the 1st day of the watch's last tour of the month, quarter or year, and is due by the end of that tour's 2nd night. If it isn't done by then, it stays on their board until it is.
        {canEdit && " The quarterly one is in Routines on the Tasks page too: it's the same card, so change it in either place."}
      </p>
      {editing && (
        <p className="mt-3 rounded-lg bg-muted/60 px-3 py-2 text-sm">
          To make a check open a web page, paste the address at the end of its line. The tick still ticks.
        </p>
      )}
      <form
        noValidate
        className={cn("mt-3 grid gap-3", !editing && "sm:grid-cols-3")}
        onSubmit={(e) => { e.preventDefault(); if (editing && !save.isPending) save.mutate(); }}
      >
        {CADENCES.map((c) => {
          const cur = card(c.key);
          const next = cur?.items.length ? nextReferenceCard(n, c.key, today) : null;
          return (
            <div key={c.key} className="flex flex-col gap-2 rounded-xl border border-border/60 p-2">
              <ReferenceHeader refNo={n} cadence={c.key} height={44} radius={9} />
              <div className="text-[11px] text-muted-foreground">
                {c.when}
                {next && <> · <span className="font-medium text-foreground">{next.date <= today ? `this tour, from ${day(next.date)}` : `next ${day(next.date)}`}{next.watch !== holder ? ` (${next.watch} Watch)` : ""}</span></>}
              </div>
              {editing ? (
                <div role="group" aria-label={`${c.label} card`} className="space-y-3 p-1">
                  <Field label="Checks, one per line">
                    <Textarea
                      value={draft[c.key]}
                      onChange={(e) => setDraft((d) => ({ ...d, [c.key]: e.target.value }))}
                      rows={5}
                      className="leading-relaxed"
                    />
                  </Field>
                  <Field label="Link on the card" optional>
                    <Input
                      type="url"
                      inputMode="url"
                      value={links[c.key]}
                      onChange={(e) => setLinks((l) => ({ ...l, [c.key]: e.target.value }))}
                      placeholder="https://…"
                    />
                  </Field>
                </div>
              ) : cur?.items.length ? (
                <>
                  <ul className="space-y-1">
                    {cur.items.map((i) => {
                      const url = cur.links?.find((l) => l.label === i)?.url;
                      return (
                        <li key={i} className="flex gap-2 text-xs">
                          <span aria-hidden className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-muted-foreground" />
                          {url
                            ? <a href={url} target="_blank" rel="noopener noreferrer" className="font-medium text-brand underline underline-offset-2">{i}<span className="sr-only"> (opens in a new tab)</span></a>
                            : i}
                        </li>
                      );
                    })}
                  </ul>
                  {cur.link && (
                    <a href={cur.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 self-start text-xs font-medium text-brand hover:underline">
                      <ExternalLink className="h-3 w-3" /> Link on the card
                    </a>
                  )}
                </>
              ) : (
                <p className="text-xs text-muted-foreground">No checks, so no card.</p>
              )}
            </div>
          );
        })}
        {editing && (
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save cards"}</Button>
            <Button type="button" variant="outline" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        )}
      </form>
    </div>
  );
}
