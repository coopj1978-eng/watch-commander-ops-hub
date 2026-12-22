import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { needsName } from "@/lib/targets";

// Adding a community engagement asks for its name first (Dec 2026): the old
// one-tap "Add" saved blank engagements that ended up called "1", "2", "3".

export function AddEngagementForm({ busy, onAdd, onCancel }: {
  busy: boolean;
  onAdd: (title: string, tap: boolean) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [tap, setTap] = useState(false);
  const typed = name.trim().length > 0;
  const ok = typed && !needsName(name);

  return (
    <form
      className="flex w-full flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok && !busy) onAdd(name.trim(), tap);
      }}
    >
      <Field label="What was the engagement?" error={typed && !ok ? "Give it a name people will recognise, not just a number." : undefined}>
        <Input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); onCancel(); } }}
          placeholder="e.g. Fire safety talk, Springburn Library"
        />
      </Field>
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
