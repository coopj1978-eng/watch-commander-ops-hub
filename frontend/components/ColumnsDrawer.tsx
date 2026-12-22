import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";

/** Every column but the name, which always shows. */
const COLUMNS = [
  ["watch", "Watch"],
  ["phone", "Phone"],
  ["email", "Email"],
  ["rank", "Rank"],
  ["staffNumber", "Staff number"],
  ["niNumber", "NI number"],
  ["skills", "Skills"],
  ["driverPathway", "Driver pathway"],
  ["absence", "Absence, last 6 months"],
  ["lastConversation", "Last conversation"],
] as const;

/** Which columns show in the People table. */
export default function ColumnsDrawer({ isOpen, onClose, visibleColumns, setVisibleColumns }: {
  isOpen: boolean;
  onClose: () => void;
  visibleColumns: Record<string, boolean>;
  setVisibleColumns: (cols: Record<string, boolean>) => void;
}) {
  const all = COLUMNS.every(([key]) => visibleColumns[key]);
  const showAll = () => setVisibleColumns({ name: true, ...Object.fromEntries(COLUMNS.map(([key]) => [key, true])) });

  return (
    <Dialog open={isOpen} onOpenChange={(o) => !o && onClose()}>
      <DialogContent pinned className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Columns</DialogTitle>
          <DialogDescription>What shows beside each name in the table.</DialogDescription>
        </DialogHeader>
        <DialogBody className="p-0">
          <ul className="divide-y divide-border/60">
            {COLUMNS.map(([key, label]) => (
              <li key={key}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 px-5 py-2 text-sm hover:bg-muted/50">
                  <Checkbox
                    checked={!!visibleColumns[key]}
                    onCheckedChange={(on) => setVisibleColumns({ ...visibleColumns, [key]: on === true })}
                  />
                  {label}
                </label>
              </li>
            ))}
          </ul>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={showAll} disabled={all}>Show all</Button>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
