import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { needsName } from "@/lib/targets";

// Adding a community engagement asks for its name first (Dec 2026): the old
// one-tap "Add" saved blank engagements that ended up called "1", "2", "3".

export function AddEngagementForm({
  busy, onAdd, onCancel, id = "new-engagement",
}: {
  busy: boolean;
  onAdd: (title: string, tap: boolean) => void;
  onCancel: () => void;
  id?: string;
}) {
  const [name, setName] = useState("");
  const [tap, setTap] = useState(false);
  const typed = name.trim().length > 0;
  const ok = typed && !needsName(name);

  return (
    <form
      className="flex w-full flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok && !busy) onAdd(name.trim(), tap);
      }}
    >
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">What was the engagement?</label>
      <Input
        id={id}
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); onCancel(); } }}
        placeholder="e.g. Fire safety talk, Springburn Library"
        className="h-9 text-base sm:text-sm"
        aria-describedby={typed && !ok ? `${id}-hint` : undefined}
      />
      {typed && !ok && (
        <p id={`${id}-hint`} className="text-xs text-amber-700 dark:text-amber-400">
          Give it a name people will recognise, not just a number.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex cursor-pointer items-center gap-2 text-sm pointer-coarse:min-h-11">
          <Checkbox checked={tap} onCheckedChange={(v) => setTap(v === true)} />
          TAP engagement
        </label>
        <div className="ml-auto flex gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
          <Button type="submit" size="sm" disabled={!ok || busy}>{busy ? "Adding…" : "Add"}</Button>
        </div>
      </div>
    </form>
  );
}
