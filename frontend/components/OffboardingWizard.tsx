import { useState, useEffect } from "react";
import backend from "@/lib/backend";
import type { User } from "~backend/user/types";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";
import { AlertCircle, ChevronRight, ChevronLeft, Info } from "lucide-react";
import { ukDate } from "@/lib/ukDate";

// Someone has left the station: their last day and why, then confirm. There
// is no replacement to pick (John, Dec 2026: "just remove the need for a
// replacement, any handover can be done manually and verbally") — if they
// still have open work, it's listed so you know what to hand over yourself.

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
  const [step, setStep] = useState(1);
  const [deactivationDate, setDeactivationDate] = useState(
    new Date().toISOString().split("T")[0]
  );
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
        title: "Done",
        description: `${user.name} is marked as having left the station, and is off the crewing boards from that date.`,
      });

      onComplete();
    } catch (error) {
      console.error("Failed to deactivate user:", error);
      toast({
        variant: "destructive",
        title: "Error",
        description: error instanceof Error ? error.message : "That didn't save. Please try again.",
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
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{user.name} has left the station</DialogTitle>
        </DialogHeader>

        {step === 1 && (
          <div className="min-w-0 space-y-4">
            <div>
              <Label htmlFor="deactivationDate">Last day at the station</Label>
              <Input
                id="deactivationDate"
                type="date"
                value={deactivationDate}
                onChange={(e) => setDeactivationDate(e.target.value)}
                className="mt-1"
              />
            </div>

            <div>
              <Label htmlFor="reason">Reason (Optional)</Label>
              <Textarea
                id="reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="E.g., Resignation, Retirement, Transfer..."
                className="mt-1"
                rows={3}
              />
            </div>

            {openItems.length > 0 && (
              <div className="bg-muted/60 border border-border rounded-lg p-4 flex gap-3">
                <Info className="w-5 h-5 text-muted-foreground mt-0.5 shrink-0" />
                <div className="flex-1 text-sm">
                  <p className="font-medium">Still open — hand these over yourself:</p>
                  <ul className="mt-1 space-y-0.5 text-muted-foreground">
                    {openItems.map((item) => <li key={item}>• {item}</li>)}
                  </ul>
                </div>
              </div>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="min-w-0 space-y-4">
            <p className="text-sm text-muted-foreground">
              Check the details before confirming:
            </p>

            <div className="bg-muted rounded-lg p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">User:</span>
                <span className="font-medium">{user.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Last day at the station:</span>
                <span className="font-medium">
                  {ukDate(deactivationDate)}
                </span>
              </div>
              {reason && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Reason:</span>
                  <span className="font-medium">{reason}</span>
                </div>
              )}
            </div>

            <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-4 flex gap-3">
              <AlertCircle className="w-5 h-5 text-destructive mt-0.5" />
              <p className="text-sm">
                They come off the watch, the crewing boards and the rotas from that date, and can no longer sign in. Their records are kept. You can bring them back from Admin → Users.
              </p>
            </div>
          </div>
        )}

        <DialogFooter className="flex justify-between">
          <div>
            {step > 1 && (
              <Button variant="outline" onClick={() => setStep(1)}>
                <ChevronLeft className="w-4 h-4 mr-1" />
                Back
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            {step === 1 ? (
              <Button onClick={() => setStep(2)}>
                Next
                <ChevronRight className="w-4 h-4 ml-1" />
              </Button>
            ) : (
              <Button variant="destructive" onClick={handleConfirm} disabled={loading}>
                {loading ? "Saving…" : "Confirm they've left"}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
