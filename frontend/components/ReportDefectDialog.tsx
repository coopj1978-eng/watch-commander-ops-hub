import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronsUpDown, Loader2 } from "lucide-react";
import type { appliance } from "@/client";
import { useAuth } from "@/App";
import backend from "@/lib/backend";
import { localTodayIso } from "@/lib/absences";
import { outstanding } from "@/lib/j4Board";
import { didntLoad } from "@/lib/loads";
import { cn } from "@/lib/utils";
import { useBoardDefects } from "@/components/J4Board";
import { DidntLoad } from "@/components/DidntLoad";
import { KitItemDialog } from "@/components/KitItemDialog";
import { WATCHES } from "@/components/WatchPerson";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";

// Puts a line on the J4 board without doing a J4 check. Three kinds:
//   appliance  typed in: kit that isn't on a list, or a fault with the vehicle;
//   equipment  an item on the appliance's kit list, so the next check knows;
//   station    the building: a bay door, the boiler.
// The server holds the same rules about what each one needs.

type Kind = appliance.DefectType;
const KINDS = [
  { value: "appliance", label: "On an appliance" },
  { value: "equipment", label: "Kit from the list" },
  { value: "station", label: "The station" },
] as const;

export default function ReportDefectDialog({ open, onOpenChange, onReported }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReported?: () => void;
}) {
  const close = () => onOpenChange(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent pinned className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add to the J4 board</DialogTitle>
          <DialogDescription>Anything missing, defective or faulty. Everyone can see the board.</DialogDescription>
        </DialogHeader>
        <DefectForm onCancel={close} onAdded={() => { onReported?.(); close(); }} />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted with the pop-up, so each line starts with an empty form. */
function DefectForm({ onCancel, onAdded }: { onCancel: () => void; onAdded: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  // Only a WC or CC can copy a line up from the office board: its own date,
  // the watch that found it, and whether it's on order already.
  const canCopy = user?.role === "WC" || user?.role === "CC";
  const today = localTodayIso();

  const [kind, setKind] = useState<Kind>("appliance");
  const [applianceId, setApplianceId] = useState("");
  const [kit, setKit] = useState<appliance.EquipmentItem | null>(null);
  const [picking, setPicking] = useState(false);
  const [problem, setProblem] = useState<"Missing" | "Defective" | null>(null);
  const [item, setItem] = useState("");
  const [place, setPlace] = useState("");
  const [remarks, setRemarks] = useState("");
  const [j7, setJ7] = useState(false);
  const [copying, setCopying] = useState(false);
  const [reportedOn, setReportedOn] = useState(today);
  const [watch, setWatch] = useState<string>(WATCHES.find((w) => w.toLowerCase() === (user?.watch_unit ?? "").toLowerCase()) ?? "");
  const [ordered, setOrdered] = useState(false);

  const appliancesQ = useQuery({
    queryKey: ["appliances"],
    queryFn: () => backend.appliance.listAppliances({}),
  });
  const boardQ = useBoardDefects();
  const onBoard = new Set((boardQ.data ?? []).filter(outstanding).flatMap((d) => d.equipment_item_id ?? []));

  // Kit from the list says enough with "Missing"; a typed-in line needs remarks.
  const ready = kind === "equipment"
    ? !!applianceId && !!kit && !!problem
    : !!item.trim() && !!remarks.trim() && (kind === "station" || !!applianceId);

  const add = useMutation({
    mutationFn: () => backend.appliance.reportDefect({
      defect_type: kind,
      appliance_id: kind === "station" ? undefined : Number(applianceId),
      equipment_item_id: kind === "equipment" ? kit!.id : undefined,
      location: kind === "station" ? place.trim() || undefined : undefined,
      title: kind === "equipment" ? problem! : item.trim(),
      description: remarks.trim(),
      j7_raised: j7,
      ...(canCopy && {
        watch: watch || undefined,
        reported_on: reportedOn && reportedOn !== today ? reportedOn : undefined,
        status: ordered ? ("Ordered" as const) : undefined,
      }),
    }),
    onSuccess: () => {
      toast({ title: "Added to the J4 board" });
      queryClient.invalidateQueries({ queryKey: ["defects"] });
      onAdded();
    },
    onError: (e: any) => toast({ title: "Couldn't add it to the board", description: e?.message ?? "Please try again.", variant: "destructive" }),
  });

  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); if (ready) add.mutate(); }}>
      <DialogBody>
        <Field label="What is it?" group hint={kind === "equipment" && "The next J4 check will start with it on the board."}>
          <Segmented<Kind> value={kind} onChange={setKind} options={KINDS} className="w-full" />
        </Field>

        {kind !== "station" && (
          <Field label="Appliance">
            <Select value={applianceId} onValueChange={(v) => { setApplianceId(v); setKit(null); }}>
              <SelectTrigger><SelectValue placeholder="Pick one" /></SelectTrigger>
              <SelectContent>
                {(appliancesQ.data?.appliances ?? []).map((a) => <SelectItem key={a.id} value={String(a.id)}>{a.call_sign}, {a.name}</SelectItem>)}
              </SelectContent>
            </Select>
            {didntLoad(appliancesQ) && <DidntLoad what="The appliances" of={appliancesQ} className="text-[13px]" />}
          </Field>
        )}

        {kind === "equipment" ? (
          <>
            <Field label="Kit item" group>
              <Button
                type="button"
                variant="outline"
                disabled={!applianceId}
                aria-label={kit ? `Kit item: ${kit.name}. Change it` : "Pick the kit item"}
                onClick={() => setPicking(true)}
                className={cn("h-auto min-h-10 justify-between border-input py-2 text-left font-normal whitespace-normal", !kit && "text-muted-foreground")}
              >
                {kit?.name ?? (applianceId ? "Find it on the kit list" : "Pick the appliance first")}
                <ChevronsUpDown className="text-muted-foreground" />
              </Button>
              {didntLoad(boardQ) && <DidntLoad what="What's on the board" so="so check it isn't there already" of={boardQ} className="text-[13px]" />}
            </Field>
            <Field label="What's wrong?" group>
              <Segmented
                value={problem}
                onChange={setProblem}
                options={[{ value: "Missing", label: "Missing" }, { value: "Defective", label: "Defective" }]}
                className="w-full"
              />
            </Field>
          </>
        ) : (
          <Field label="Item">
            <Input
              value={item}
              onChange={(e) => setItem(e.target.value)}
              maxLength={120}
              placeholder={kind === "station" ? "e.g. bay door" : "e.g. tool box, pager, light"}
            />
          </Field>
        )}

        {kind === "station" && (
          <Field label="Where" optional>
            <Input value={place} onChange={(e) => setPlace(e.target.value)} placeholder="e.g. bay 2, mess kitchen" />
          </Field>
        )}

        <Field label="Remarks" optional={kind === "equipment"} hint={kind === "appliance" && "Say if it's missing. Otherwise it shows as defective."}>
          <Textarea
            rows={3}
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder="e.g. test expired, away for repair"
          />
        </Field>

        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
          <Checkbox checked={j7} onCheckedChange={(v) => setJ7(v === true)} />
          A J7 has gone in for this
        </label>

        {canCopy && (
          <div className="rounded-xl border border-border/70">
            <button
              type="button"
              aria-expanded={copying}
              onClick={() => setCopying((c) => !c)}
              className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-4 py-2 text-left text-sm font-medium transition-colors hover:bg-muted/40"
            >
              Copying it from the office board
              <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", copying && "rotate-180")} />
            </button>
            {copying && (
              <div className="space-y-4 border-t border-border/60 p-4">
                <div className="grid gap-3 min-[360px]:grid-cols-2">
                  <Field label="Went up on"><Input type="date" max={today} value={reportedOn} onChange={(e) => setReportedOn(e.target.value)} /></Field>
                  <Field label="Found by">
                    <Select value={watch} onValueChange={setWatch}>
                      <SelectTrigger><SelectValue placeholder="Which watch" /></SelectTrigger>
                      <SelectContent>{WATCHES.map((w) => <SelectItem key={w} value={w}>{w} Watch</SelectItem>)}</SelectContent>
                    </Select>
                  </Field>
                </div>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                  <Checkbox checked={ordered} onCheckedChange={(v) => setOrdered(v === true)} />
                  A replacement or repair is on order
                </label>
              </div>
            )}
          </div>
        )}
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={!ready || add.isPending}>{add.isPending && <Loader2 className="animate-spin" />}Add to the board</Button>
      </DialogFooter>

      <KitItemDialog
        open={picking}
        onClose={() => setPicking(false)}
        applianceId={applianceId ? Number(applianceId) : null}
        title="Which kit item?"
        about={`On ${appliancesQ.data?.appliances.find((a) => String(a.id) === applianceId)?.call_sign ?? "the appliance"}'s kit list.`}
        onBoard={onBoard}
        onPick={(i) => { setKit(i); setPicking(false); }}
      />
    </form>
  );
}
