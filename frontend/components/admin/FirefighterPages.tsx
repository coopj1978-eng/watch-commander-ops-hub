import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  BarChart3, BookMarked, Calendar, CheckSquare, ClipboardList, FileCheck, FileText, Flame, GraduationCap, Link2,
  ListChecks, Loader2, Megaphone, Phone, Target, Truck, Users, type LucideIcon,
} from "lucide-react";
import backend from "@/lib/backend";
import { SETTINGS_KEY, useFeatureFlags, type FeatureFlags } from "@/lib/feature-flags";
import { didntLoad } from "@/lib/loads";
import type { settings } from "@/client";
import { DidntLoad } from "@/components/DidntLoad";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/use-toast";

// What firefighters (FF and RO) can open, phased in (John, 8 Nov 2026).
// Home, My profile and Settings are always on; WC and CC see everything.
type Page = { key: keyof FeatureFlags; label: string; about: string; icon: LucideIcon };
const PHASES: { title: string; pages: Page[] }[] = [
  {
    title: "Phase 1: first release",
    pages: [
      { key: "calendar", label: "Calendar", about: "Their own calendar first, then the watch's. They log TOIL and orange days here, and ask for a flexi or H4H.", icon: Calendar },
      { key: "handover", label: "Crewing", about: "The crewing board to look at, handover notes to read, and the detachment and canteen rotas.", icon: ClipboardList },
      { key: "tasks", label: "Tasks", about: "Today's shift board: tick checks and add a job.", icon: CheckSquare },
      { key: "requests", label: "Flexi & H4H", about: "Their own flexi and H4H, kept as a record. They go straight on the calendar.", icon: FileCheck },
      // Targets moved up from Phase 3 (John, 9 Nov 2026): see this month's and
      // quarter's progress, and fill in their own watch's HFSV visits.
      { key: "targets", label: "Targets", about: "The watch's progress this month and quarter. They can fill in HFSV visits.", icon: Target },
      { key: "equipment", label: "J4 Checks", about: "Appliance checks, and the J4 board of missing and defective kit.", icon: Truck },
      { key: "contacts", label: "Contacts", about: "The station's regular phone numbers: Control, staffing and other stations.", icon: Phone },
      { key: "links", label: "Links", about: "The systems and sites the station uses, one tap away. In the Library.", icon: Link2 },
    ],
  },
  {
    title: "Phase 2: information",
    pages: [
      { key: "guides", label: "Guides", about: "How-to guides for station processes, written for WC and CC so far. In the Library.", icon: ListChecks },
      { key: "bulletins", label: "Bulletins", about: "News and announcements.", icon: Megaphone },
      { key: "training", label: "Training", about: "Training sessions and records.", icon: GraduationCap },
      { key: "policies", label: "Documents", about: "Policies, procedures, handbooks and forms. They don't see the notes saved from the assistant. In the Library.", icon: FileText },
    ],
  },
  {
    title: "Phase 3: station work",
    pages: [
      { key: "hydrants", label: "Hydrants", about: "Hydrant routes and faults.", icon: Flame },
      { key: "references", label: "Watch references", about: "The watch's station references, and Our reference on Home.", icon: BookMarked },
    ],
  },
  {
    title: "Watch and Crew Commanders' tools",
    pages: [
      { key: "people", label: "People", about: "Everyone's profiles.", icon: Users },
      { key: "reports", label: "Reports", about: "Quarterly reports.", icon: BarChart3 },
    ],
  },
];

/** Admin → What firefighters see: a switch for each page, saved together. */
export function FirefighterPages() {
  const { flags, asked } = useFeatureFlags();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  // Saving sends every switch, so there's nothing to move until they're in.
  const known = !!asked?.data;
  // Only the switches moved since the last save.
  const [moved, setMoved] = useState<Partial<FeatureFlags>>({});
  const [saving, setSaving] = useState(false);
  const isOn = (key: keyof FeatureFlags) => moved[key] ?? flags[key] ?? false;
  const put = (key: keyof FeatureFlags, on: boolean) => setMoved((m) => {
    const { [key]: _was, ...rest } = m;
    return on === (flags[key] ?? false) ? rest : { ...rest, [key]: on };
  });
  const changes = Object.keys(moved).length;

  const save = async () => {
    setSaving(true);
    try {
      const feature_flags = { ...flags, ...moved };
      await backend.settings.updateFeatureFlags({ feature_flags });
      // What was sent is what's on now, whether or not it can be asked for again.
      queryClient.setQueryData<settings.SystemSettings>(SETTINGS_KEY, (was) => was && { ...was, feature_flags });
      void queryClient.invalidateQueries({ queryKey: SETTINGS_KEY });
      setMoved({});
      toast({ title: "Saved", description: "Firefighters see the change the next time they open the app." });
    } catch (e) {
      toast({ title: "That didn't save", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  if (asked && didntLoad(asked)) return <DidntLoad what="What's switched on" of={asked} variant="card" />;
  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-muted-foreground">
        Turn a page off and it's gone from firefighters' menus, Home and search, and a link to it won't open. Home,
        My profile and Settings are always on, and Watch and Crew Commanders always see everything.
      </p>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        {PHASES.map((phase) => {
          const on = phase.pages.filter((p) => isOn(p.key)).length;
          return (
            <section key={phase.title} className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card">
              <header className="flex min-h-[3.75rem] items-center justify-between gap-3 px-4 py-3 sm:px-5">
                <div>
                  <h2 className="text-sm font-semibold">{phase.title}</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">{!known ? "Loading…" : on === phase.pages.length ? "All on" : on === 0 ? "All off" : `${on} of ${phase.pages.length} on`}</p>
                </div>
                {known && on < phase.pages.length && (
                  <Button variant="outline" size="sm" disabled={saving} onClick={() => phase.pages.forEach((p) => put(p.key, true))}>Turn all on</Button>
                )}
              </header>
              <ul className="divide-y divide-border/60 border-t border-border/60">
                {phase.pages.map(({ key, label, about, icon: Icon }) => (
                  <li key={key}>
                    <label className="flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/40 sm:px-5">
                      <Icon className="h-[1.125rem] w-[1.125rem] shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">{label}</span>
                        <span className="block text-xs leading-relaxed text-muted-foreground">{about}</span>
                      </span>
                      {known
                        ? <Switch checked={isOn(key)} disabled={saving} onCheckedChange={(v) => put(key, v)} />
                        : <Skeleton className="h-5 w-9 shrink-0 rounded-full" />}
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      {changes > 0 && (
        <div role="status" className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-10 flex items-center gap-2 rounded-2xl border border-border-strong bg-raised px-4 py-2.5 shadow-lg md:bottom-5">
          <p className="min-w-0 flex-1 text-sm font-medium">{changes === 1 ? "1 page" : `${changes} pages`} changed, not saved yet</p>
          <Button variant="ghost" disabled={saving} onClick={() => setMoved({})}>Undo</Button>
          <Button disabled={saving} onClick={save}>{saving && <Loader2 className="animate-spin" />}Save</Button>
        </div>
      )}
    </div>
  );
}
