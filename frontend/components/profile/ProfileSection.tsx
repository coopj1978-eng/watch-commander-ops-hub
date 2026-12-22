import type { ReactNode } from "react";
import { Check, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// A card on a person's profile that's edited where it sits (Nov 2026): its
// own Edit, then Save / Cancel in its header — instead of one Edit Profile
// button that opened every field on the page at once.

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
  return (
    <section id={id} className={cn("rounded-2xl border bg-card shadow-card", editing ? "border-brand/50 ring-1 ring-brand/20" : "border-border/70", className)}>
      <header className="flex items-start gap-3 px-4 pb-2 pt-4 sm:px-5">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">{title}</h2>
          {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
        </div>
        {editing ? (
          <div className="flex shrink-0 gap-1.5">
            <Button variant="outline" size="sm" onClick={onCancel}>Cancel</Button>
            <Button size="sm" onClick={onSave} disabled={saving}><Check />{saving ? "Saving…" : "Save"}</Button>
          </div>
        ) : editable ? (
          <Button variant="outline" size="sm" onClick={onEdit} aria-label={`Edit ${title.toLowerCase()}`}><Pencil />Edit</Button>
        ) : null}
      </header>
      <div className="px-4 pb-4 sm:px-5">{children}</div>
    </section>
  );
}

/** A label / value row inside a profile section. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-[40px] items-center justify-between gap-4 border-b border-border/50 py-2 last:border-0">
      <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
      <div className="min-w-0 text-right text-sm font-medium [overflow-wrap:anywhere]">{children}</div>
    </div>
  );
}
