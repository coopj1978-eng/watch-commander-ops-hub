import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import EmailTypoHint from "@/components/EmailTypoHint";
import { WatchDot } from "@/components/WatchBadge";
import { WATCHES } from "@/components/WatchPerson";
import { useBackend } from "@/lib/rbac";
import { STATION_OPTIONS } from "@/lib/constants";
import { DRIVER_LABEL, PATHWAY_STAGES } from "@/lib/driverPathway";

interface AddPersonModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const RANKS = ["Watch Commander", "Crew Commander", "Leading Firefighter", "Firefighter"];
/** Radix won't take an empty value, so "nothing picked" needs a name of its own. */
const NONE = "_none";
/** From here on they've passed LGV, so there's a date to ask for. */
const HAS_LGV = ["passed_LGV", "awaiting_ERD", "passed"];

export default function AddPersonModal({ isOpen, onClose }: AddPersonModalProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [watch, setWatch] = useState("");
  const [rank, setRank] = useState("");
  const [station, setStation] = useState("B10 Springburn");
  const [serviceNumber, setServiceNumber] = useState("");
  const [phone, setPhone] = useState("");
  const [niNumber, setNiNumber] = useState("");
  const [driverPathwayStatus, setDriverPathwayStatus] = useState("");
  const [tried, setTried] = useState(false);
  const [lgvPassedDate, setLgvPassedDate] = useState("");

  const { toast } = useToast();
  const queryClient = useQueryClient();
  const client = useBackend();

  const createPersonMutation = useMutation({
    mutationFn: async () => {
      return await client.profile.createPerson({
        name,
        email,
        service_number: serviceNumber || undefined,
        rank: rank || undefined,
        watch_unit: watch || undefined,
        phone: phone || undefined,
        station: station || undefined,
      });
    },
    onSuccess: async (data) => {
      if (driverPathwayStatus || niNumber) {
        try {
          const updateData: any = {};
          if (driverPathwayStatus) {
            updateData.driverPathway = {
              status: driverPathwayStatus,
              lgvPassedDate: lgvPassedDate || undefined,
            };
          }
          if (niNumber) {
            updateData.customFields = { niNumber };
          }

          if (data.profile?.id) {
            await client.profile.update(data.profile.id, updateData);
          }
        } catch (error) {
          console.error("Failed to update profile with additional fields:", error);
        }
      }

      queryClient.invalidateQueries({ queryKey: ["people"] });
      toast({
        title: `${name} is added`,
        description: "Send their invite from their profile when they're ready to sign in.",
      });
      handleClose();
    },
    onError: (error) => {
      console.error("Failed to create person:", error);
      toast({
        title: "Couldn't add them",
        description: error instanceof Error ? error.message : "Check your connection and try again.",
        variant: "destructive",
      });
    },
  });

  const handleClose = () => {
    setName("");
    setEmail("");
    setWatch("");
    setRank("");
    setStation("B10 Springburn");
    setServiceNumber("");
    setPhone("");
    setNiNumber("");
    setDriverPathwayStatus("");
    setLgvPassedDate("");
    setTried(false);
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // The browser asks for the empty boxes itself; it can't see the pick list.
    setTried(true);
    if (!name.trim() || !email.trim() || !rank || !serviceNumber.trim() || createPersonMutation.isPending) return;
    createPersonMutation.mutate();
  };

  return (
    <Dialog open={isOpen} onOpenChange={(o) => { if (!o) handleClose(); }}>
      <DialogContent pinned className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Add a person</DialogTitle>
          <DialogDescription>They show on their watch straight away. Skills and renewal dates go on their profile afterwards.</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <DialogBody>
            <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
              <Field label="Name">
                <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" required />
              </Field>
              <div className="space-y-2">
                <Field label="Email">
                  <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@firescotland.gov.uk" autoComplete="off" required />
                </Field>
                <EmailTypoHint email={email} onUse={setEmail} />
              </div>
              <Field label="Rank" error={tried && !rank ? "Pick their rank." : undefined}>
                <Select value={rank} onValueChange={setRank}>
                  <SelectTrigger><SelectValue placeholder="Pick a rank" /></SelectTrigger>
                  <SelectContent>{RANKS.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              <Field label="Staff number">
                <Input value={serviceNumber} onChange={(e) => setServiceNumber(e.target.value)} autoComplete="off" required />
              </Field>
              <Field label="Watch" optional>
                <Select value={watch || NONE} onValueChange={(w) => setWatch(w === NONE ? "" : w)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Not on a watch</SelectItem>
                    {WATCHES.map((w) => (
                      <SelectItem key={w} value={w}><span className="flex items-center gap-2"><WatchDot watch={w} size="sm" />{w}</span></SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Station or area">
                <Select value={station} onValueChange={setStation}>
                  <SelectTrigger><SelectValue placeholder="Pick a station or area" /></SelectTrigger>
                  <SelectContent>{STATION_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              <Field label="Phone number" optional>
                <Input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="off" />
              </Field>
              <Field label="NI number" optional>
                <Input value={niNumber} onChange={(e) => setNiNumber(e.target.value)} autoComplete="off" />
              </Field>
              <Field label="Driver pathway">
                <Select value={driverPathwayStatus || NONE} onValueChange={(v) => setDriverPathwayStatus(v === NONE ? "" : v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Not on the pathway</SelectItem>
                    {PATHWAY_STAGES.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                    <SelectItem value="passed">{DRIVER_LABEL}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              {HAS_LGV.includes(driverPathwayStatus) && (
                <Field label="Passed LGV on" optional>
                  <Input type="date" value={lgvPassedDate} onChange={(e) => setLgvPassedDate(e.target.value)} />
                </Field>
              )}
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={handleClose}>Cancel</Button>
            <Button type="submit" disabled={createPersonMutation.isPending}>
              {createPersonMutation.isPending && <Loader2 className="animate-spin" />}
              {createPersonMutation.isPending ? "Adding…" : "Add person"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
