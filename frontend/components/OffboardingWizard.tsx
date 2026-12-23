import { useState, useEffect } from "react";
import backend from "@/lib/backend";
import type { User } from "~backend/user/types";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/use-toast";
import { Loader2 } from "lucide-react";
import { localTodayIso } from "@/lib/absences";

// Someone has left the station: their last day and why. There is no
// replacement to pick (Dec 2026: "just remove the need for a replacement, any
// handover can be done manually and verbally"). If they still have open work,
// it's listed so you know what to hand over yourself.

interface OffboardingWizardProps {
  user: User;
  open: boolean;
  onClose: () => void;
  onComplete: () => void;
}

interface OpenWork {
  taskCount: number;
  inspectionCount: number;
  absenceCount: number;
}

export function OffboardingWizard({ user, open, onClose, onComplete }: OffboardingWizardProps) {
  const [deactivationDate, setDeactivationDate] = useState(localTodayIso());
  const [reason, setReason] = useState("");
  const [openWork, setOpenWork] = useState<OpenWork | null>(null);
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();

  // What they still have open — shown only so you can hand it over yourself.
  useEffect(() => {
    if (!open) return;
    backend.admin.getReassignmentPreview(user.id)
      .then(setOpenWork)
      .catch((error) => console.error("Failed to load their open work:", error));
  }, [open, user.id]);

  const handleConfirm = async () => {
    setLoading(true);
    try {
      await backend.admin.deactivateUser(user.id, {
        // The server takes a date-time, not a bare date ("2026-11-24" was
        // refused: "invalid datetime"). Midday UTC keeps it on the day picked.
        deactivationDate: `${deactivationDate}T12:00:00.000Z`,
        reason: reason || undefined,
      });

      toast({
        title: `${user.name} is marked as left`,
        description: "They're off the crewing boards from that date.",
      });

      onComplete();
    } catch (error) {
      console.error("Failed to deactivate user:", error);
      toast({
        variant: "destructive",
        title: "That didn't save",
        description: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setLoading(false);
    }
  };

  const openItems = [
    (openWork?.taskCount ?? 0) > 0 && `${openWork!.taskCount} open task${openWork!.taskCount === 1 ? "" : "s"}`,
    (openWork?.inspectionCount ?? 0) > 0 && `${openWork!.inspectionCount} assigned inspection${openWork!.inspectionCount === 1 ? "" : "s"}`,
    (openWork?.absenceCount ?? 0) > 0 && `${openWork!.absenceCount} approval${openWork!.absenceCount === 1 ? "" : "s"} waiting on them`,
  ].filter(Boolean) as string[];

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent pinned className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{user.name} has left the station</DialogTitle>
          <DialogDescription>
            They come off the watch, the crewing boards and the rotas from their last day, and can no longer sign in. Their records are kept, and you can bring them back from Admin.
          </DialogDescription>
        </DialogHeader>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); if (deactivationDate && !loading) handleConfirm(); }}>
          <DialogBody>
            <Field label="Last day at the station">
              <Input type="date" value={deactivationDate} onChange={(e) => setDeactivationDate(e.target.value)} />
            </Field>
            <Field label="Why they left" optional>
              <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Retired, or moved station" />
            </Field>
            {openItems.length > 0 && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-sm">
                <p className="font-medium">Hand these over yourself</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
                  {openItems.map((item) => <li key={item}>{item}</li>)}
                </ul>
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="destructive" disabled={!deactivationDate || loading}>
              {loading && <Loader2 className="animate-spin" />}
              {loading ? "Saving…" : "Mark as left"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
