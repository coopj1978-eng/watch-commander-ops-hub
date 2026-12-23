import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useBackend, useCanEditProfiles } from "@/lib/rbac";
import type { SkillRenewal } from "~backend/skill/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import { useConfirm } from "@/components/ConfirmBox";
import { DidntLoad } from "@/components/DidntLoad";
import { EmptyState } from "@/components/EmptyState";
import { Award, Loader2, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { didntLoad } from "@/lib/loads";
import { drivingSkill } from "@/lib/qualifications";
import { ukDate } from "@/lib/ukDate";

// Skills and certifications on a profile (Dec 2026): a name each, with its
// dates under it. Most never run out, so only one that has, or is about to,
// carries a tag. It used to be a table with a green "Valid" on every line.

interface SkillsTabProps {
  profileId: number;
  userId?: string;
}

/** What the form holds, as typed. `pick` is the list's choice, or "custom" for a name of their own. */
interface Draft { pick: string; name: string; acquired: string; expires: string; remind: string; notes: string }
const BLANK: Draft = { pick: "", name: "", acquired: "", expires: "", remind: "", notes: "" };

const isoDay = (d?: Date | string) => (d ? new Date(d).toISOString().split("T")[0] : "");

/** The reminder is filled in for 30 days before it runs out; it can be changed. */
function thirtyDaysBefore(iso: string): string {
  const d = new Date(iso);
  d.setDate(d.getDate() - 30);
  return isoDay(d);
}

/** "Acquired 2 Jan 2024, expires 2 Jan 2029, reminder 3 Dec 2028", or nothing. */
function datesLine(s: SkillRenewal): string {
  const line = [
    s.acquired_date && `acquired ${ukDate(s.acquired_date)}`,
    s.expiry_date && `expires ${ukDate(s.expiry_date)}`,
    s.reminder_date && `reminder ${ukDate(s.reminder_date)}`,
  ].filter(Boolean).join(", ");
  return line && line[0].toUpperCase() + line.slice(1);
}

/** "16 on record, all in date" or "16 on record, 1 out of date, 2 running out". */
function summary(skills: SkillRenewal[]): string {
  const out = skills.filter((s) => s.status === "expired").length;
  const soon = skills.filter((s) => s.status === "warning").length;
  return [`${skills.length} on record`, out && `${out} out of date`, soon && `${soon} running out`, !out && !soon && "all in date"].filter(Boolean).join(", ");
}

export default function SkillsTab({ profileId, userId }: SkillsTabProps) {
  const backend = useBackend();
  const { toast } = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const canEdit = useCanEditProfiles();

  // The form: closed, a new skill, or the one being changed.
  const [form, setForm] = useState<"new" | SkillRenewal | null>(null);
  // What the box shows, kept so its words stay put while it closes.
  const [shown, setShown] = useState<{ start: Draft; editing: SkillRenewal | null }>({ start: BLANK, editing: null });

  const skillsQ = useQuery({
    queryKey: ["skill-renewals", profileId],
    queryFn: async () => backend.skill.list({ profile_id: profileId }),
    enabled: !!profileId,
  });
  const { data: skillNames } = useQuery({
    queryKey: ["dictionaries", "skills"],
    queryFn: async () => backend.dictionary.list({ type: "skill" }),
  });
  const { data: certNames } = useQuery({
    queryKey: ["dictionaries", "certs"],
    queryFn: async () => backend.dictionary.list({ type: "cert" }),
  });

  // LGV and ERD are set on the driver pathway, so they aren't offered here.
  const skillChoices = (skillNames?.items || []).filter((s) => !drivingSkill(s.value));
  const certChoices = certNames?.items || [];
  const skills = (skillsQ.data?.skills || []) as unknown as SkillRenewal[];

  // A crewing qualification's skill also ticks it on Overview, and the People list shows skills.
  const invalidateSkills = () => {
    queryClient.invalidateQueries({ queryKey: ["skill-renewals", profileId] });
    queryClient.invalidateQueries({ queryKey: ["profile"] });
    queryClient.invalidateQueries({ queryKey: ["people"] });
  };
  const failed = (title: string) => (error: unknown) => {
    console.error(`${title}:`, error);
    toast({ title, description: error instanceof Error ? error.message : "Check your connection and try again.", variant: "destructive" });
  };

  const createSkill = useMutation({
    mutationFn: async (data: { skill_name: string; acquired_date?: string; expiry_date?: string; reminder_date?: string; notes?: string }) => {
      const result = await backend.skill.create({ profile_id: profileId, ...data });
      if (data.reminder_date && userId) {
        try {
          await backend.calendar.create({
            title: `Skill Renewal Reminder: ${data.skill_name}`,
            description: `Reminder to renew ${data.skill_name} skill. Expires on ${data.expiry_date || 'N/A'}.`,
            event_type: "training",
            start_time: data.reminder_date,
            end_time: data.reminder_date,
            all_day: true,
            user_id: userId,
            is_watch_event: false,
            created_by: userId,
          });
        } catch (error) {
          console.error("Failed to create calendar reminder:", error);
        }
      }
      return result;
    },
    onSuccess: () => { invalidateSkills(); toast({ title: "Skill added" }); close(); },
    onError: failed("Couldn't add the skill"),
  });

  const updateSkill = useMutation({
    mutationFn: async ({ id, ...updates }: { id: number; skill_name?: string; acquired_date?: string; expiry_date?: string; reminder_date?: string; notes?: string }) =>
      backend.skill.update(id, { ...updates }),
    onSuccess: () => { invalidateSkills(); toast({ title: "Skill updated" }); close(); },
    onError: failed("Couldn't update the skill"),
  });

  const deleteSkill = useMutation({
    mutationFn: async (id: number) => backend.skill.deleteSkillRenewal(id),
    onSuccess: () => { invalidateSkills(); toast({ title: "Skill deleted" }); },
    onError: failed("Couldn't delete the skill"),
  });

  const close = () => setForm(null);
  const startNew = () => { setShown({ start: BLANK, editing: null }); setForm("new"); };
  const startEdit = (s: SkillRenewal) => {
    const known = [...skillChoices, ...certChoices].some((c) => c.value === s.skill_name);
    setShown({ editing: s, start: {
      pick: known ? s.skill_name : "custom", name: known ? "" : s.skill_name,
      acquired: isoDay(s.acquired_date), expires: isoDay(s.expiry_date), remind: isoDay(s.reminder_date), notes: s.notes || "",
    } });
    setForm(s);
  };
  const remove = async (s: SkillRenewal) => {
    if (await confirm({ title: `Delete the skill “${s.skill_name}”?`, body: "Its dates and notes go with it.", yes: "Delete" })) deleteSkill.mutate(s.id);
  };

  const save = (draft: Draft) => {
    const skill_name = nameOf(draft);
    if (shown.editing) {
      // An empty box is sent as empty: that's what takes a date or a note off.
      updateSkill.mutate({ id: shown.editing.id, skill_name, acquired_date: draft.acquired, expiry_date: draft.expires, reminder_date: draft.remind, notes: draft.notes });
      return;
    }
    createSkill.mutate({
      skill_name,
      acquired_date: draft.acquired || undefined,
      expiry_date: draft.expires || undefined,
      reminder_date: draft.remind || undefined,
      notes: draft.notes || undefined,
    });
  };

  return (
    <>
      <section className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card">
        <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5">
          <div>
            <h2 className="text-sm font-semibold">Skills and certifications</h2>
            {skills.length > 0 && <p className="mt-0.5 text-xs text-muted-foreground">{summary(skills)}</p>}
          </div>
          {canEdit && <Button size="sm" onClick={startNew}><Plus />Add a skill</Button>}
        </header>

        {didntLoad(skillsQ) ? (
          <DidntLoad what="The skills" of={skillsQ} className="border-t border-border/60 px-4 py-8 text-center" />
        ) : !skillsQ.data ? (
          <div className="grid gap-2 border-t border-border/60 p-4 lg:grid-cols-2" aria-label="Loading skills">
            {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-10" />)}
          </div>
        ) : skills.length === 0 ? (
          <EmptyState variant="plain" icon={Award} title="No skills recorded" className="border-t border-border/60" />
        ) : (
          // Two columns on a computer. The 1px gaps over the border colour are the lines between them.
          <ul className="grid gap-px border-t border-border/60 bg-border/60 lg:grid-cols-2">
            {skills.map((s) => {
              const driving = drivingSkill(s.skill_name);
              const dates = datesLine(s);
              return (
                <li key={s.id} className="flex min-h-14 items-center gap-3 bg-card py-2.5 pl-4 pr-2 sm:pl-5 sm:pr-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{s.skill_name}</p>
                    {(dates || driving) && (
                      <p className="text-xs text-muted-foreground">{[driving && "Set on the driver pathway", dates].filter(Boolean).join(". ")}</p>
                    )}
                    {s.notes && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{s.notes}</p>}
                  </div>
                  {s.status === "expired" && <Badge variant="danger">Expired</Badge>}
                  {s.status === "warning" && (
                    <Badge variant="warning">
                      {!s.days_until_expiry ? "Expires today" : s.days_until_expiry === 1 ? "Expires tomorrow" : `Expires in ${s.days_until_expiry} days`}
                    </Badge>
                  )}
                  {canEdit && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="shrink-0 text-muted-foreground" aria-label={`Change or delete ${s.skill_name}`}><MoreHorizontal /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => startEdit(s)}><Pencil />Edit</DropdownMenuItem>
                        {!driving && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" onSelect={() => remove(s)}><Trash2 />Delete</DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </li>
              );
            })}
            {skills.length % 2 === 1 && <li aria-hidden="true" className="hidden bg-card lg:block" />}
          </ul>
        )}
      </section>

      <Dialog open={!!form} onOpenChange={(o) => { if (!o) close(); }}>
        <DialogContent pinned className="sm:max-w-md">
          <SkillForm
            start={shown.start}
            editing={shown.editing}
            skills={skillChoices.map((s) => s.value)}
            certs={certChoices.map((c) => c.value)}
            busy={createSkill.isPending || updateSkill.isPending}
            onSave={save}
            onClose={close}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The skill's name: picked from the list, or typed. */
const nameOf = (d: Draft) => (d.pick === "custom" ? d.name : d.pick).trim();

/** Add a skill, or change one's name, dates and notes. */
function SkillForm({ start, editing, skills, certs, busy, onSave, onClose }: {
  start: Draft;
  editing: SkillRenewal | null;
  skills: string[];
  certs: string[];
  busy: boolean;
  onSave: (draft: Draft) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(start);
  const set = (part: Partial<Draft>) => setDraft((d) => ({ ...d, ...part }));
  // LGV and ERD keep their name; the pathway decides whether they're held.
  const nameFixed = !!editing && !!drivingSkill(editing.skill_name);
  const valid = nameOf(draft) !== "";
  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); if (valid && !busy) onSave(draft); }}>
      <DialogHeader>
        <DialogTitle>{editing ? editing.skill_name : "Add a skill"}</DialogTitle>
        <DialogDescription>
          {nameFixed ? "Its dates and notes. Whether they hold it is set on the driver pathway." : "Dates are only needed if it has to be renewed."}
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        {!nameFixed && (
          <Field label="Skill or certification">
            <Select value={draft.pick} onValueChange={(pick) => set({ pick })}>
              <SelectTrigger><SelectValue placeholder="Pick one" /></SelectTrigger>
              <SelectContent>
                {skills.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>Skills</SelectLabel>
                    {skills.map((s) => <SelectItem key={`skill-${s}`} value={s}>{s}</SelectItem>)}
                  </SelectGroup>
                )}
                {certs.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>Certifications</SelectLabel>
                    {certs.map((c) => <SelectItem key={`cert-${c}`} value={c}>{c}</SelectItem>)}
                  </SelectGroup>
                )}
                {(skills.length > 0 || certs.length > 0) && <SelectSeparator />}
                <SelectItem value="custom">Something else</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        )}
        {!nameFixed && draft.pick === "custom" && (
          <Field label="Its name"><Input value={draft.name} onChange={(e) => set({ name: e.target.value })} autoComplete="off" /></Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Acquired"><Input type="date" value={draft.acquired} onChange={(e) => set({ acquired: e.target.value })} /></Field>
          <Field label="Expires">
            <Input type="date" value={draft.expires} onChange={(e) => set({ expires: e.target.value, remind: e.target.value ? thirtyDaysBefore(e.target.value) : "" })} />
          </Field>
        </div>
        <Field label="Reminder" hint={editing ? "Set to 30 days before it expires. Change it if you like." : "Set to 30 days before it expires, and put on their calendar. Change it if you like."}>
          <Input type="date" value={draft.remind} onChange={(e) => set({ remind: e.target.value })} />
        </Field>
        <Field label="Notes" optional><Textarea value={draft.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={!valid || busy}>{busy && <Loader2 className="animate-spin" />}{editing ? "Save" : "Add skill"}</Button>
      </DialogFooter>
    </form>
  );
}
