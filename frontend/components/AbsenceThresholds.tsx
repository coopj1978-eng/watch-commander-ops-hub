import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import backend from "@/lib/backend";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/use-toast";
import { useIsWC } from "@/lib/rbac";
import { Loader2, AlertTriangle, Lock } from "lucide-react";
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

  const { data: settings, isLoading } = useQuery({
    queryKey: ["system-settings"],
    queryFn: async () => backend.settings.get(),
  });

  const saved = fromSettings(settings);
  const [values, setValues] = useState<TriggerThresholds>(saved);
  useEffect(() => {
    if (settings) setValues(fromSettings(settings));
  }, [settings]);

  const save = useMutation({
    mutationFn: async () => backend.settings.updateTriggerThresholds(values),
    onSuccess: () => {
      toast({ title: "Absence triggers saved", description: "Everyone's absences have been rechecked against them." });
      queryClient.invalidateQueries({ queryKey: ["system-settings"] });
      queryClient.invalidateQueries({ queryKey: ["cc-sickness-triggers"] });
    },
    onError: (error: any) => {
      toast({ title: "Couldn't save the triggers", description: error?.message || "Please try again.", variant: "destructive" });
    },
  });

  const valid = FIELDS.every(({ key }) => Number.isInteger(values[key]) && values[key] >= 1 && values[key] <= 365);
  const changed = !!settings && !same(values, saved);
  const isHandbook = same(values, HANDBOOK_TRIGGERS);

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Absence triggers</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <AlertTriangle className="h-5 w-5" />
          Absence triggers
        </CardTitle>
        <CardDescription>
          From the Attendance Management Handbook (v8.0, page 12). When someone reaches any one of these, the hub flags
          it on their profile and the dashboards, tells their watch's WC and CCs, and an Attendance Support Meeting (ASM)
          is due. Approved sickness only. Working days are the rostered shifts (day or night) they missed.
        </CardDescription>
        {!isWC && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Lock className="h-4 w-4" />
            <span>Read-only (Watch Commander access required)</span>
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
          {(["6 months", "12 months"] as const).map((window) => (
            <fieldset key={window} className="rounded-lg border p-4">
              <legend className="px-1 text-sm font-semibold">Within a rolling {window}</legend>
              <div className="grid grid-cols-2 gap-3">
                {FIELDS.filter((f) => f.window === window).map(({ key, label }) => (
                  <div key={key} className="space-y-1.5">
                    <Label htmlFor={key}>{label}</Label>
                    <Input
                      id={key}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={365}
                      value={Number.isNaN(values[key]) ? "" : values[key]}
                      onChange={(e) => setValues((v) => ({ ...v, [key]: parseInt(e.target.value, 10) }))}
                      disabled={!isWC}
                    />
                  </div>
                ))}
              </div>
            </fieldset>
          ))}
        </div>

        <p className="rounded-lg bg-muted/50 p-3 text-sm text-muted-foreground">
          {valid ? (
            <>
              Triggers reached at <strong className="text-foreground">{triggersSentence(values)}</strong>.
              {isHandbook ? " These are the Handbook's figures." : " These differ from the Handbook's figures."}
            </>
          ) : (
            "Each trigger must be a whole number from 1 to 365."
          )}
        </p>

        {isWC && (
          <div className="flex flex-wrap justify-end gap-2">
            {!isHandbook && (
              <Button variant="outline" onClick={() => setValues(HANDBOOK_TRIGGERS)} disabled={save.isPending}>
                Use the Handbook's figures
              </Button>
            )}
            <Button variant="outline" onClick={() => setValues(saved)} disabled={!changed || save.isPending}>
              Reset
            </Button>
            <Button onClick={() => save.mutate()} disabled={!changed || !valid || save.isPending}>
              {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save and recheck everyone
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
