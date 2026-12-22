import { useEffect, useRef, type FormEvent, type ReactNode } from "react";
import { Check, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { emptyFirstBox, onTouchScreen } from "@/lib/touchPopupFocus";
import { cn } from "@/lib/utils";

// A card on a person's profile that's edited where it sits (Nov 2026): its
// own Edit, then Save / Cancel in its header, instead of one Edit Profile
// button that opened every field on the page at once. While it's being changed
// it's a form like any other: a label over each box, and Enter saves. Its Save
// stays in view all the way down.

export function ProfileSection({
  id, title, description, editable, editing, saving, onEdit, onCancel, onSave, className, children,
}: {
  id?: string;
  title: string;
  description?: ReactNode;
  editable?: boolean;
  editing?: boolean;
  saving?: boolean;
  onEdit?: () => void;
  onCancel?: () => void;
  onSave?: () => void;
  className?: string;
  children: ReactNode;
}) {
  const card = useRef<HTMLElement>(null);
  const boxes = useRef<HTMLDivElement>(null);
  const was = useRef(!!editing);
  useEffect(() => {
    if (was.current === !!editing) return;
    was.current = !!editing;
    if (editing) {
      // The Edit button that was pressed has gone: the keyboard goes to the boxes.
      (emptyFirstBox(boxes.current) ?? boxes.current)?.focus({ preventScroll: true });
      return;
    }
    // Saved from half-way down a long form: back up to what was saved.
    if ((card.current?.getBoundingClientRect().top ?? 0) < 0) card.current?.scrollIntoView({ block: "start" });
    // Save and Cancel have gone too, so back to Edit (not if you've moved on).
    if (!onTouchScreen() && document.activeElement === document.body) card.current?.querySelector<HTMLElement>("[data-edit]")?.focus({ preventScroll: true });
  }, [editing]);

  const Inside = editing ? "form" : "div";
  return (
    <section ref={card} id={id} className={cn("scroll-mt-[calc(var(--topbar)+1rem)] rounded-2xl border bg-card shadow-card", editing ? "border-brand/50 ring-1 ring-brand/20" : "border-border/70", className)}>
      <Inside {...(editing ? { onSubmit: (e: FormEvent) => { e.preventDefault(); if (!saving) onSave?.(); } } : {})}>
        <header className={cn("flex gap-3 px-4 sm:px-5", description ? "items-start" : "items-center", editing ? "sticky top-[var(--topbar)] z-10 rounded-t-2xl border-b border-border/60 bg-card py-3 max-sm:items-center" : "pb-2 pt-4")}>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold">{title}</h2>
            {description && <p className={cn("mt-0.5 text-xs text-muted-foreground", editing && "max-sm:hidden")}>{description}</p>}
          </div>
          {editing ? (
            <div className="flex shrink-0 gap-1.5">
              <Button type="button" variant="outline" size="sm" onClick={onCancel}>Cancel</Button>
              <Button type="submit" size="sm" disabled={saving}><Check />{saving ? "Saving…" : "Save"}</Button>
            </div>
          ) : editable ? (
            <Button data-edit variant="outline" size="sm" onClick={onEdit} aria-label={`Edit ${title.toLowerCase()}`}><Pencil />Edit</Button>
          ) : null}
        </header>
        {/* web-design-ok: takes the keyboard only so Tab starts at the first box */}
        <div ref={boxes} tabIndex={editing ? -1 : undefined} className={cn("px-4 outline-none sm:px-5", editing ? "space-y-4 pb-5 pt-4" : "pb-4")}>{children}</div>
      </Inside>
    </section>
  );
}

/** A line in a profile section: what it's called, and what it says. */
export function DetailLine({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-[40px] items-center justify-between gap-4 border-b border-border/50 py-2 last:border-0">
      <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
      <div className="min-w-0 text-right text-sm font-medium [overflow-wrap:anywhere]">{children}</div>
    </div>
  );
}
