import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Plus, Users } from "lucide-react";
import backend from "@/lib/backend";
import type { activity } from "@/client";
import { didntLoad } from "@/lib/loads";
import { cn } from "@/lib/utils";
import { invalidateTargetViews } from "@/lib/targetsCache";
import { COMMUNITY_TAP_MIN, COMMUNITY_TARGET_Q, needsName, thisMonth } from "@/lib/targets";
import { pace as paceOf, quarterTime, type FyQuarter } from "@/lib/quarters";
import { DidntLoad } from "@/components/DidntLoad";
import { useToast } from "@/components/ui/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ActivityDrawer } from "./ActivityDrawer";
import { AddEngagementForm } from "./AddEngagementForm";
import { MonthLine, PaceLines, PacePill, RingCount, TargetCard, TargetList, TargetRing } from "./TargetParts";

// Community engagement: 6 a quarter, at least 3 of them TAP. The card lists
// the quarter's engagements with a one-tap "done" tick. Whoever logs targets
// can rename one by tapping its name, and adding one asks for its name first
// (Dec 2026 — the old one-tap add left engagements called "1", "2", "3").
// Date, TAP and notes are edited in the drawer.

type Engagement = activity.ActivityRecord;

/** Tap a name to change it: Enter or tapping away saves, Esc puts it back. */
function RenameInput({ item, onSave, onDone }: { item: Engagement; onSave: (title: string) => void; onDone: () => void }) {
  const cancelled = useRef(false);
  return (
    <Input
      autoFocus
      aria-label="Engagement name"
      defaultValue={needsName(item.title) ? "" : item.title}
      placeholder="e.g. Talk at the library"
      className="h-8 min-w-0 flex-1 text-base sm:text-sm"
      onKeyDown={(e) => {
        if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
        if (e.key === "Escape") { e.preventDefault(); cancelled.current = true; e.currentTarget.blur(); }
      }}
      onBlur={(e) => {
        const next = e.currentTarget.value.trim();
        if (!cancelled.current && next && !needsName(next) && next !== item.title) onSave(next);
        onDone();
      }}
    />
  );
}

export function CommunityCard({ watch, fq, canEdit, id }: { watch: string; fq: FyQuarter; canEdit: boolean; id?: string }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [drawer, setDrawer] = useState(false);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<number | null>(null);

  const engagementsQ = useQuery({
    queryKey: ["activities", "community", watch, fq.fy, fq.q],
    queryFn: () => backend.activity.list({ type: "community", watch: watch || undefined, financial_year: fq.fy, quarter: fq.q }),
    enabled: !!watch,
  });
  const data = engagementsQ.data;
  const items = data?.items ?? [];
  const done = data?.total_completed ?? items.filter((i) => i.completed).length;
  const tap = data?.total_tap_completed ?? items.filter((i) => i.completed && i.is_tap).length;
  const unnamed = items.filter((i) => needsName(i.title)).length;

  const time = quarterTime(fq);
  // No pace until the count is in, or 6 to do reads as "behind".
  const p = paceOf(done, data ? COMMUNITY_TARGET_Q : 0, time.elapsed, time.phase, tap >= COMMUNITY_TAP_MIN);

  const toggle = useMutation({
    mutationFn: (id: number) => backend.activity.toggle(id),
    onSuccess: () => invalidateTargetViews(qc),
    onError: () => toast({ title: "Couldn't update the engagement", variant: "destructive" }),
  });
  const add = useMutation({
    mutationFn: async ({ title, isTap }: { title: string; isTap: boolean }) => {
      const rec = await backend.activity.create({ type: "community", watch, financial_year: fq.fy, quarter: fq.q, title });
      if (isTap) await backend.activity.update(rec.id, { is_tap: true });
      return rec;
    },
    onSuccess: () => { invalidateTargetViews(qc); setAdding(false); },
    onError: () => toast({ title: "Couldn't add the engagement", variant: "destructive" }),
  });
  const rename = useMutation({
    mutationFn: ({ id, title }: { id: number; title: string }) => backend.activity.update(id, { title }),
    onSuccess: () => invalidateTargetViews(qc),
    onError: () => toast({ title: "Couldn't rename the engagement", variant: "destructive" }),
  });

  return (
    <>
      <TargetCard
        id={id}
        reference={5}
        icon={<Users className="h-[18px] w-[18px]" />}
        title="Community engagement"
        subtitle={`${COMMUNITY_TARGET_Q} a quarter, at least ${COMMUNITY_TAP_MIN} TAP, ${fq.months}`}
        pill={data && <PacePill state={p.state} label={p.state === "done" ? "Done" : done >= COMMUNITY_TARGET_Q && tap < COMMUNITY_TAP_MIN ? "Needs TAP" : undefined} />}
        ring={
          <TargetRing actual={done} target={COMMUNITY_TARGET_Q} pace={p}>
            <RingCount of={engagementsQ} done={done} target={COMMUNITY_TARGET_Q} />
          </TargetRing>
        }
        footer={
          adding ? (
            <AddEngagementForm
              busy={add.isPending}
              onCancel={() => setAdding(false)}
              onAdd={(title, isTap) => add.mutate({ title, isTap })}
            />
          ) : (
            <>
              {canEdit && time.phase !== "future" && (
                <Button size="sm" variant="outline" onClick={() => setAdding(true)}><Plus />Add engagement</Button>
              )}
              <button onClick={() => setDrawer(true)} className="tap ml-auto text-xs font-medium text-muted-foreground hover:text-foreground">
                Details →
              </button>
            </>
          )
        }
      >
        {didntLoad(engagementsQ) && <DidntLoad what="The engagements" of={engagementsQ} />}
        {/* TAP minimum as three pips */}
        {data && <div className="mb-3 flex items-center gap-2 text-xs">
          <span className="text-muted-foreground">TAP</span>
          {Array.from({ length: COMMUNITY_TAP_MIN }, (_, i) => (
            <span
              key={i}
              className={cn(
                "h-2.5 w-2.5 rounded-full",
                i < tap ? "bg-emerald-500" : time.phase === "past" ? "bg-red-400" : "border border-muted-foreground/40",
              )}
            />
          ))}
          <span className="font-mono tabular-nums text-muted-foreground">{tap}/{COMMUNITY_TAP_MIN}</span>
        </div>}
        {data && time.phase === "now" && (
          <MonthLine
            {...thisMonth(items.filter((i) => i.completed).map((i) => i.engagement_date ?? i.completed_at), COMMUNITY_TARGET_Q)}
            noun={["engagement", "engagements"]}
          />
        )}
        <PaceLines pace={p} noun="engagements" shifts={null} watch={watch} />
        {canEdit && unnamed > 0 && (
          <p className="mt-2 text-sm text-warning">
            {unnamed === 1 ? "1 engagement has" : `${unnamed} engagements have`} no proper name yet. Tap a name to change it.
          </p>
        )}
        {items.length > 0 && (
          <TargetList finished={p.state === "done" && items.every((i) => i.completed)} count={items.length} noun="engagements">
            <ul className="space-y-1">
              {items.slice(0, 6).map((it) => {
                const unnamedItem = needsName(it.title);
                const name = unnamedItem
                  ? <span className="italic text-muted-foreground">No name yet</span>
                  : it.title;
                return (
                  <li key={it.id} className="flex items-center gap-2.5 text-sm pointer-coarse:min-h-11">
                    <button /* web-design-ok: 20 px box with clear space round it (WCAG 2.5.8 spacing); .tap makes it 44 px on touch */
                      type="button"
                      disabled={!canEdit || toggle.isPending}
                      onClick={() => toggle.mutate(it.id)}
                      aria-label={it.completed ? "Mark not done" : "Mark done"}
                      className={cn(
                        "tap grid h-5 w-5 shrink-0 place-items-center rounded-sm border transition-colors",
                        it.completed ? "border-emerald-600 bg-emerald-600 text-white" : "border-input hover:border-foreground",
                      )}
                    >
                      {it.completed && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                    </button>
                    {renaming === it.id ? (
                      <RenameInput item={it} onSave={(title) => rename.mutate({ id: it.id, title })} onDone={() => setRenaming(null)} />
                    ) : canEdit ? (
                      <button
                        type="button"
                        onClick={() => setRenaming(it.id)}
                        title="Change the name"
                        className={cn(
                          "min-w-0 flex-1 truncate rounded text-left decoration-muted-foreground/50 underline-offset-2 hover:underline pointer-coarse:min-h-11",
                          it.completed && !unnamedItem && "text-muted-foreground",
                        )}
                      >
                        {name}
                        {unnamedItem && <span className="ml-1.5 text-xs font-medium not-italic text-brand">Name it</span>}
                      </button>
                    ) : (
                      <span className={cn("min-w-0 flex-1 truncate", it.completed && "text-muted-foreground")}>{name}</span>
                    )}
                    {it.is_tap && <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-success">TAP</span>}
                    {it.engagement_date && (
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {new Date(it.engagement_date).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </TargetList>
        )}
      </TargetCard>
      {drawer && (
        <ActivityDrawer type="community" watch={watch} financial_year={fq.fy} quarter={fq.q} open={drawer} onClose={() => setDrawer(false)} />
      )}
    </>
  );
}
