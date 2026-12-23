import { useId, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useKept } from "@/lib/useKept";

// Contacts, Links and Guides are lines filed under headings, and a heading is
// only the section its lines share (Nov 2026). Their boxes are the same: what
// they have in common is here (Dec 2026). The assistant's shortcuts use the form too.

/** The form in the box: a heading, the fields, then Remove, Cancel and Save. */
export function LineForm({ title, about, valid, busy, yes, onSave, onRemove, onClose, children }: {
  title: string;
  about: ReactNode;
  valid: boolean;
  busy: boolean;
  /** The main button, named after what it does. */
  yes: string;
  onSave: () => void;
  /** Left out for a new one: there's nothing to remove yet. */
  onRemove?: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); if (valid && !busy) onSave(); }}>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{about}</DialogDescription>
      </DialogHeader>
      <DialogBody>{children}</DialogBody>
      <DialogFooter>
        {onRemove && <Button type="button" variant="destructive-ghost" className="sm:mr-auto" disabled={busy} onClick={onRemove}>Remove</Button>}
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={!valid || busy}>{busy && <Loader2 className="animate-spin" />}{yes}</Button>
      </DialogFooter>
    </form>
  );
}

/** Which section it goes under. The ones in use are offered as it's typed; a new name starts a new one. */
export function SectionField({ value, onChange, headings, starting = false, hint, placeholder }: {
  value: string;
  onChange: (section: string) => void;
  headings: string[];
  /** Starting a new section, so nothing is offered. */
  starting?: boolean;
  hint?: ReactNode;
  placeholder: string;
}) {
  const list = useId();
  return (
    <>
      <Field label={starting ? "Section name" : "Section"} hint={hint}>
        <Input list={starting ? undefined : list} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} maxLength={60} autoComplete="off" />
      </Field>
      {!starting && <datalist id={list}>{headings.map((h) => <option key={h} value={h} />)}</datalist>}
    </>
  );
}

/** Rename a section. `section` is the one being renamed, or null when the box is shut. */
export function RenameSection({ section, about, busy, onSave, onClose }: {
  section: string | null;
  about: string;
  busy: boolean;
  onSave: (to: string) => void;
  onClose: () => void;
}) {
  const shown = useKept(section);
  return (
    <Dialog open={section !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent pinned className="sm:max-w-sm">
        {shown !== null && <RenameForm from={shown} about={about} busy={busy} onSave={onSave} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function RenameForm({ from, about, busy, onSave, onClose }: { from: string; about: string; busy: boolean; onSave: (to: string) => void; onClose: () => void }) {
  const [to, setTo] = useState(from);
  const name = to.trim();
  return (
    <LineForm title={`Rename ${from}`} about={about} valid={name !== "" && name !== from} busy={busy} yes="Save" onSave={() => onSave(name)} onClose={onClose}>
      <Field label="New name">
        <Input value={to} onChange={(e) => setTo(e.target.value)} maxLength={60} autoComplete="off" />
      </Field>
    </LineForm>
  );
}
