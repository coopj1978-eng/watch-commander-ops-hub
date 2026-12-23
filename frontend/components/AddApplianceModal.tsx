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
import backend from "@/lib/backend";

const TYPES = [
  { value: "Rescue", label: "Rescue" },
  { value: "Decon", label: "Decontamination" },
  { value: "Aerial", label: "Aerial" },
  { value: "Special", label: "Special" },
  { value: "Other", label: "Other" },
];

interface AddApplianceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function AddApplianceModal({
  open,
  onOpenChange,
}: AddApplianceModalProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState({
    call_sign: "",
    name: "",
    type: "Rescue" as string,
    station_call_sign: "B10",
    station_name: "Springburn",
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      return await backend.appliance.createAppliance(formData as any);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["appliances"] });
      toast({ title: `${formData.call_sign} is added` });
      setFormData({
        call_sign: "",
        name: "",
        type: "Rescue",
        station_call_sign: "B10",
        station_name: "Springburn",
      });
      onOpenChange(false);
    },
    onError: () => {
      toast({ title: "Couldn't add it", description: "Please try again.", variant: "destructive" });
    },
  });

  const set = (change: Partial<typeof formData>) => setFormData((f) => ({ ...f, ...change }));
  const valid = !!formData.call_sign.trim() && !!formData.name.trim();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent pinned className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add an appliance</DialogTitle>
          <DialogDescription>It gets its own J4 check. Add its kit list next.</DialogDescription>
        </DialogHeader>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); if (valid && !createMutation.isPending) createMutation.mutate(); }}>
          <DialogBody>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Call sign">
                <Input placeholder="e.g. B10P3" value={formData.call_sign} onChange={(e) => set({ call_sign: e.target.value })} autoComplete="off" />
              </Field>
              <Field label="Type">
                <Select value={formData.type} onValueChange={(v) => set({ type: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
            </div>
            <Field label="Name">
              <Input placeholder="e.g. Command Unit" value={formData.name} onChange={(e) => set({ name: e.target.value })} autoComplete="off" />
            </Field>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3">
              <Field label="Station code">
                <Input value={formData.station_call_sign} onChange={(e) => set({ station_call_sign: e.target.value })} autoComplete="off" />
              </Field>
              <Field label="Station">
                <Input value={formData.station_name} onChange={(e) => set({ station_name: e.target.value })} autoComplete="off" />
              </Field>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={!valid || createMutation.isPending}>
              {createMutation.isPending && <Loader2 className="animate-spin" />}
              {createMutation.isPending ? "Adding…" : "Add appliance"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
