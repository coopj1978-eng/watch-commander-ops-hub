import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { DEFAULT_PEOPLE_COLUMNS, PEOPLE_COLUMNS, type PeopleColumns } from "@/lib/peopleColumns";

/** Which columns show in the People table. */
export default function ColumnsDrawer({ isOpen, onClose, visibleColumns, setVisibleColumns }: {
  isOpen: boolean;
  onClose: () => void;
  visibleColumns: PeopleColumns;
  setVisibleColumns: (cols: PeopleColumns) => void;
}) {
  const all = PEOPLE_COLUMNS.every(([key]) => visibleColumns[key]);
  const showAll = () => setVisibleColumns(PEOPLE_COLUMNS.reduce((cols, [key]) => ({ ...cols, [key]: true }), DEFAULT_PEOPLE_COLUMNS));

  return (
    <Dialog open={isOpen} onOpenChange={(o) => !o && onClose()}>
      <DialogContent pinned className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Columns</DialogTitle>
          <DialogDescription>What shows beside each name in the table. Kept for next time.</DialogDescription>
        </DialogHeader>
        <DialogBody className="p-0">
          <ul className="divide-y divide-border/60">
            {PEOPLE_COLUMNS.map(([key, label]) => (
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
