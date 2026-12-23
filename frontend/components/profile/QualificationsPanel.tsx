import { Check, ChevronRight } from "lucide-react";
import { DidntLoad } from "@/components/DidntLoad";
import { didntLoad, type Asked } from "@/lib/loads";
import { cn } from "@/lib/utils";
import { QUALIFICATIONS, drivingSkill, qualificationForSkill, type QualificationKey } from "@/lib/qualifications";

// Qualifications and skills in one place (Nov 2026). The crewing
// qualifications are tiles — held or not, and amber / red when the skill
// behind them is expiring or has expired — and every other skill is listed
// underneath. Ticking a tile adds the skill; unticking removes it (the server
// keeps the two in step). Driving is one tile set from the driver pathway:
// Driver once ERD is passed, with ERD's refresher date.

export interface SkillLite {
  id: number;
  skill_name: string;
  expiry_date?: string | Date | null;
  status?: "valid" | "warning" | "expired";
}

const short = (d?: string | Date | null) =>
  d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : null;

function expiryNote(s?: SkillLite): { text: string; tone: "warning" | "critical" } | null {
  if (!s?.status || s.status === "valid") return null;
  const when = short(s.expiry_date);
  return s.status === "expired"
    ? { text: when ? `Expired ${when}` : "Expired", tone: "critical" }
    : { text: when ? `Expires ${when}` : "Due soon", tone: "warning" };
}

export function QualificationsPanel({
  held, driving, skills, asked, editing, onToggle, onOpenSkills,
}: {
  held: Record<QualificationKey, boolean>;
  driving: { lgv: boolean; erd: boolean };
  skills: SkillLite[];
  /** Where the skills come from: until they're in, "None recorded" would be wrong. */
  asked: Asked;
  editing: boolean;
  onToggle: (key: QualificationKey) => void;
  onOpenSkills: () => void;
}) {
  const skillFor = (key: QualificationKey) => skills.find((s) => qualificationForSkill(s.skill_name) === key);
  const others = skills
    .filter((s) => !qualificationForSkill(s.skill_name) && !drivingSkill(s.skill_name))
    .sort((a, b) => a.skill_name.localeCompare(b.skill_name));
  const driver = driving.lgv && driving.erd;
  const erdNote = driver ? expiryNote(skills.find((s) => drivingSkill(s.skill_name) === "erd")) : null;
  const tiles = [...QUALIFICATIONS.slice(0, 2), null, ...QUALIFICATIONS.slice(2)];

  return (
    <div className="@container flex flex-col gap-4">
      {/* Six across only where "Hooklift" and its tick fit on a tile; otherwise two rows of three. */}
      <div className="grid grid-cols-2 gap-2 min-[360px]:grid-cols-3 @[42.5rem]:grid-cols-6">
        {tiles.map((q) => {
          if (!q) {
            const on = driver;
            return (
              <div
                key="driving"
                title="Set on the driver pathway"
                className={cn(
                  "relative flex min-h-[76px] flex-col justify-between rounded-xl border p-2.5 text-left",
                  on ? "border-brand/25 bg-brand-soft" : "border-dashed border-border-strong text-muted-foreground",
                  erdNote?.tone === "critical" && "border-red-500 bg-red-500/5",
                  erdNote?.tone === "warning" && "border-amber-500 bg-amber-500/5"
                )}
              >
                <span className="flex items-center justify-between gap-1">
                  <span className={cn("text-base font-semibold tracking-tight", on && "text-foreground")}>Driver</span>
                  {on && (
                    <span aria-hidden className="grid h-4 w-4 place-items-center rounded-full bg-brand text-brand-foreground">
                      <Check className="h-2.5 w-2.5" strokeWidth={3} />
                    </span>
                  )}
                </span>
                <span
                  className={cn(
                    "text-[11px] leading-tight",
                    erdNote?.tone === "critical" ? "font-medium text-destructive"
                      : erdNote?.tone === "warning" ? "font-medium text-warning"
                      : "text-muted-foreground"
                  )}
                >
                  {erdNote ? `ERD ${erdNote.text.replace(/^E/, "e")}`
                    : driver ? "Passed ERD (blue lights)"
                    : driving.lgv ? "Passed LGV. A Driver once ERD is passed"
                    : editing ? "Set on the driver pathway" : "Not held"}
                </span>
              </div>
            );
          }
          const on = held[q.key];
          const note = on ? expiryNote(skillFor(q.key)) : null;
          const Tile = editing ? "button" : "div";
          return (
            <Tile
              key={q.key}
              {...(editing ? { type: "button" as const, onClick: () => onToggle(q.key), "aria-pressed": on } : {})}
              title={q.label}
              className={cn(
                "relative flex min-h-[76px] flex-col justify-between rounded-xl border p-2.5 text-left transition-colors",
                on ? "border-brand/25 bg-brand-soft" : "border-dashed border-border-strong text-muted-foreground",
                note?.tone === "critical" && "border-red-500 bg-red-500/5",
                note?.tone === "warning" && "border-amber-500 bg-amber-500/5",
                editing && "cursor-pointer hover:border-brand"
              )}
            >
              <span className="flex items-center justify-between gap-1">
                <span className={cn("text-base font-semibold tracking-tight", on && "text-foreground")}>{q.short}</span>
                {on && (
                  <span aria-hidden className="grid h-4 w-4 place-items-center rounded-full bg-brand text-brand-foreground">
                    <Check className="h-2.5 w-2.5" strokeWidth={3} />
                  </span>
                )}
              </span>
              <span
                className={cn(
                  "text-[11px] leading-tight",
                  note?.tone === "critical" ? "font-medium text-destructive"
                    : note?.tone === "warning" ? "font-medium text-warning"
                    : "text-muted-foreground"
                )}
              >
                {/* A soft hyphen: "decontamination" is wider than a narrow tile. */}
                {note ? note.text : on ? q.label.replace("decontamination", "decon\u00adtamination") : editing ? "Tap to add" : "Not held"}
              </span>
            </Tile>
          );
        })}
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Other skills</h3>
          <button type="button" onClick={onOpenSkills} className="tap inline-flex items-center gap-0.5 text-xs font-medium text-muted-foreground hover:text-foreground">
            Dates & renewals <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
        {didntLoad(asked) ? (
          <DidntLoad what="Their skills" so="so a date that's running out won't show above" of={asked} className="text-xs" />
        ) : others.length ? (
          <ul className="flex flex-wrap gap-1.5">
            {others.map((s) => {
              const note = expiryNote(s);
              return (
                <li
                  key={s.id}
                  className={cn(
                    "rounded-lg border px-2 py-1 text-xs font-medium",
                    note?.tone === "critical" ? "border-red-500/40 bg-red-500/5 text-destructive"
                      : note?.tone === "warning" ? "border-amber-500/40 bg-amber-500/5 text-warning"
                      : "border-border/70"
                  )}
                  title={note?.text}
                >
                  {s.skill_name}
                  {note && <span className="font-normal">, {note.text.charAt(0).toLowerCase() + note.text.slice(1)}</span>}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">{asked.data ? "None recorded." : "Loading…"}</p>
        )}
      </div>
      {editing && (
        <p className="text-[13px] text-muted-foreground">
          The crewing board uses these. Each one is also a skill: adding one puts it on their Skills tab, and removing it takes the skill (and its dates) off. Driving is set on the driver pathway below.
        </p>
      )}
    </div>
  );
}
