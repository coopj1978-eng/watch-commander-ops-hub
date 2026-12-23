import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import backend from "@/lib/backend";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";
import { DidntLoad } from "@/components/DidntLoad";
import { SETTINGS_KEY } from "@/lib/feature-flags";
import { didntLoad } from "@/lib/loads";
import { useIsWC } from "@/lib/rbac";
import { Loader2 } from "lucide-react";
import { HANDBOOK_TRIGGERS, triggersSentence, type TriggerThresholds } from "~backend/lib/sicknessMath";

// The absence triggers (SFRS Attendance Management Handbook, v8.0, page 12).
// Reaching any one of them means an Attendance Support Meeting is due. The
// hub doesn't set stages: the Capability stages are the manager's decision.

const FIELDS: { key: keyof TriggerThresholds; window: "6 months" | "12 months"; label: string }[] = [
  { key: "trigger_6m_instances", window: "6 months", label: "Separate absences" },
  { key: "trigger_6m_days", window: "6 months", label: "Working days" },
  { key: "trigger_12m_instances", window: "12 months", label: "Separate absences" },
  { key: "trigger_12m_days", window: "12 months", label: "Working days" },
];

const fromSettings = (s: Partial<TriggerThresholds> | undefined): TriggerThresholds => ({
  trigger_6m_instances: s?.trigger_6m_instances ?? HANDBOOK_TRIGGERS.trigger_6m_instances,
  trigger_6m_days: s?.trigger_6m_days ?? HANDBOOK_TRIGGERS.trigger_6m_days,
  trigger_12m_instances: s?.trigger_12m_instances ?? HANDBOOK_TRIGGERS.trigger_12m_instances,
  trigger_12m_days: s?.trigger_12m_days ?? HANDBOOK_TRIGGERS.trigger_12m_days,
});

const same = (a: TriggerThresholds, b: TriggerThresholds) => FIELDS.every(({ key }) => a[key] === b[key]);

export function AbsenceThresholds() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const isWC = useIsWC();

  const settingsQ = useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: async () => backend.settings.get(),
  });
  const settings = settingsQ.data;

  const saved = fromSettings(settings);
  const [values, setValues] = useState<TriggerThresholds>(saved);
  useEffect(() => {
    if (settings) setValues(fromSettings(settings));
  }, [settings]);

  const save = useMutation({
    mutationFn: async () => backend.settings.updateTriggerThresholds(values),
    onSuccess: () => {
      toast({ title: "Absence triggers saved", description: "Everyone's absences have been rechecked against them." });
      queryClient.invalidateQueries({ queryKey: SETTINGS_KEY });
      queryClient.invalidateQueries({ queryKey: ["cc-sickness-triggers"] });
    },
    onError: (error: any) => {
      toast({ title: "Couldn't save the triggers", description: error?.message || "Please try again.", variant: "destructive" });
    },
  });

  const valid = FIELDS.every(({ key }) => Number.isInteger(values[key]) && values[key] >= 1 && values[key] <= 365);
  const changed = !!settings && !same(values, saved);
  const isHandbook = same(values, HANDBOOK_TRIGGERS);

  return (
    <section className="max-w-3xl space-y-5 rounded-2xl border border-border/70 bg-card p-4 shadow-card sm:p-5">
      <div>
        <h2 className="text-sm font-semibold">When a support meeting is due</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          From the Attendance Management Handbook (v8.0, page 12). When someone reaches any one of these, the hub flags
          it on their profile and the dashboards, tells their watch's WC and CCs, and an Attendance Support Meeting (ASM)
          is due. Only approved sickness counts. Working days are the rostered shifts, day or night, they missed.
          {!isWC && " Only a Watch Commander can change these."}
        </p>
      </div>

      {didntLoad(settingsQ) ? <DidntLoad what="The numbers in use" of={settingsQ} /> : !settings ? <Skeleton className="h-28 w-full rounded-xl" /> : (
        <>
          <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
            {(["6 months", "12 months"] as const).map((window) => (
              <fieldset key={window} className="min-w-0">
                <legend className="mb-3 text-sm text-muted-foreground">In any {window}</legend>
                <div className="grid grid-cols-2 gap-3">
                  {FIELDS.filter((f) => f.window === window).map(({ key, label }) => (
                    <Field key={key} label={label}>
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={365}
                        value={Number.isNaN(values[key]) ? "" : values[key]}
                        onChange={(e) => setValues((v) => ({ ...v, [key]: parseInt(e.target.value, 10) }))}
                        disabled={!isWC}
                      />
                    </Field>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>

          <p className="rounded-xl bg-muted/60 px-4 py-3 text-sm text-muted-foreground">
            {valid ? (
              <>
                Due at <strong className="font-medium text-foreground">{triggersSentence(values)}</strong>.
                {isHandbook ? " These are the Handbook's figures." : " These differ from the Handbook's figures."}
              </>
            ) : (
              "Each one must be a whole number from 1 to 365."
            )}
          </p>

          {isWC && (
            <div className="flex flex-wrap justify-end gap-2">
              {!isHandbook && (
                <Button variant="outline" onClick={() => setValues(HANDBOOK_TRIGGERS)} disabled={save.isPending}>
                  Use the Handbook's figures
                </Button>
              )}
              {changed && <Button variant="outline" onClick={() => setValues(saved)} disabled={save.isPending}>Undo</Button>}
              <Button onClick={() => save.mutate()} disabled={!changed || !valid || save.isPending}>
                {save.isPending && <Loader2 className="animate-spin" />}
                Save and recheck everyone
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
