import { useState } from "react";
import { WatchPerson, useWatchRoster } from "@/components/WatchPerson";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";

type Add = (userId: string | undefined, name: string | undefined, isCoS: boolean, fromWatch?: string) => void;

/**
 * Crew who aren't on this watch. Someone from another watch covers as a change
 * of shift, linked to their profile; anyone who isn't in the hub is just a name.
 */
export function AddToBoardDialog({ open, currentWatch, onAdd, onClose }: {
  open: boolean;
  currentWatch: string;
  onAdd: Add;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent pinned className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>External or change of shift</DialogTitle>
          <DialogDescription>Add them here, then tap a seat to put them in it.</DialogDescription>
        </DialogHeader>
        <AddForm currentWatch={currentWatch} onAdd={onAdd} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}

function AddForm({ currentWatch, onAdd, onClose }: { currentWatch: string; onAdd: Add; onClose: () => void }) {
  const [how, setHow] = useState<"watch" | "name">("watch");
  const [watch, setWatch] = useState("");
  const [person, setPerson] = useState("");
  const [name, setName] = useState("");
  const members = useWatchRoster(watch).data?.members;
  const valid = how === "watch" ? !!person : !!name.trim();
  const add = () => {
    if (how === "watch") onAdd(person, members?.find((m) => m.id === person)?.name, true, watch);
    else onAdd(undefined, name.trim(), false);
  };

  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); if (valid) add(); }}>
      <DialogBody>
        <Segmented
          label="Who are you adding?"
          value={how}
          onChange={setHow}
          options={[{ value: "watch", label: "From another watch" }, { value: "name", label: "Type a name" }]}
        />
        {how === "watch" ? (
          <Field label="Who" group hint="They cover as a change of shift, on their own profile.">
            <WatchPerson label="Who" watch={watch} onWatch={setWatch} person={person} onPerson={setPerson} without={currentWatch} />
          </Field>
        ) : (
          <Field label="Name" hint="For another station or agency staff, who aren't in the hub.">
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. FF Jones, Maryhill" autoComplete="off" />
          </Field>
        )}
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={!valid}>Add to the board</Button>
      </DialogFooter>
    </form>
  );
}
