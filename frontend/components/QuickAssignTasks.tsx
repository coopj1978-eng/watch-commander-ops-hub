import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { useAuth } from "@/App";
import { getNextShiftDate } from "@/lib/shiftRota";
import { addDaysIso } from "@/lib/shiftStrip";
import { useMyCrew } from "@/lib/myCrew";
import backend from "@/lib/backend";
import { didntLoad } from "@/lib/loads";
import { DidntLoad } from "@/components/DidntLoad";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Chip } from "@/components/ui/chip";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";
import { PRIORITIES } from "@/lib/taskUi";
import { Loader2 } from "lucide-react";

/** Due on the watch's next shift, everyone on the same day. */
const blank = (watch?: string) => ({
  title: "",
  description: "",
  category: "Other",
  priority: "Med",
  stagger_days: 0,
  start_date: getNextShiftDate(watch),
});

export function QuickAssignTasks() {
  const { user: currentUser } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [formData, setFormData] = useState(() => blank(currentUser?.watch_unit));
  const [selectedFFs, setSelectedFFs] = useState<Set<string>>(new Set());
  const clear = () => {
    setFormData(blank(currentUser?.watch_unit));
    setSelectedFFs(new Set());
  };

  const spaced = formData.stagger_days > 0;
  const lastDue = spaced && selectedFFs.size > 1 && formData.start_date
    ? addDaysIso(formData.start_date, formData.stagger_days * (selectedFFs.size - 1))
    : null;
  const gapHint = !spaced
    ? "0 makes them all due on the same day."
    : `In the order you pick them.${lastDue ? ` The last one's due ${format(new Date(`${lastDue}T12:00:00`), "EEE d MMM")}.` : ""}`;

  const crewQ = useMyCrew();
  const users = crewQ.data;

  const bulkAssignMutation = useMutation({
    mutationFn: async () => {
      const result = await backend.crew.bulkAssign({
        assigned_to_ids: Array.from(selectedFFs),
        title: formData.title,
        description: formData.description || undefined,
        category: formData.category,
        priority: formData.priority,
        stagger_days: formData.stagger_days,
        start_date: formData.start_date,
      });
      return result.tasks;
    },
    onSuccess: () => {
      toast({
        title: "Tasks assigned",
        description: `${selectedFFs.size} ${selectedFFs.size === 1 ? "person has" : "people have"} it now`,
      });
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      queryClient.invalidateQueries({ queryKey: ["crew-stats"] });
      clear();
    },
    onError: (error: Error) => {
      toast({ title: "Couldn't give out the task", description: error.message, variant: "destructive" });
    },
  });

  const handleToggleFF = (ffId: string) => {
    const newSet = new Set(selectedFFs);
    if (newSet.has(ffId)) {
      newSet.delete(ffId);
    } else {
      newSet.add(ffId);
    }
    setSelectedFFs(newSet);
  };

  const handleSelectAll = () => {
    if (!users) return;
    if (selectedFFs.size === users.length) {
      setSelectedFFs(new Set());
    } else {
      setSelectedFFs(new Set(users.map((u) => u.id)));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim()) {
      toast({
        title: "What's the task?",
        description: "Give it a name first.",
        variant: "destructive",
      });
      return;
    }
    if (selectedFFs.size === 0) {
      toast({
        title: "Who's it for?",
        description: "Pick at least one person.",
        variant: "destructive",
      });
      return;
    }
    bulkAssignMutation.mutate();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Give a task to several people</CardTitle>
        <CardDescription>Each of them gets their own. Space them out if they can't all be done on the same day.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Task">
              <Input
                value={formData.title}
                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                placeholder="e.g. Read the BA update"
              />
            </Field>

            <Field label="Priority">
              <Select
                value={formData.priority}
                onValueChange={(v) => setFormData({ ...formData, priority: v })}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRIORITIES.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>

            <Field label={spaced ? "First one due" : "Due"}>
              <Input
                type="date"
                value={formData.start_date}
                onChange={(e) => setFormData({ ...formData, start_date: e.target.value })}
              />
            </Field>

            <Field label="Days between each person" hint={gapHint}>
              <Input
                type="number"
                inputMode="numeric"
                min={0}
                max={60}
                value={formData.stagger_days}
                onFocus={(e) => e.target.select()}
                onChange={(e) =>
                  setFormData({ ...formData, stagger_days: parseInt(e.target.value) || 0 })
                }
              />
            </Field>
          </div>

          <Field label="Details" optional>
            <Textarea
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              rows={2}
            />
          </Field>

          <div className="space-y-2" role="group" aria-label="Who it's for">
            <p className="text-sm font-medium">Who it's for</p>
            {didntLoad(crewQ) ? (
              <DidntLoad what="Your watch's names" of={crewQ} />
            ) : crewQ.isLoading ? (
              <Skeleton className="h-9 w-full" />
            ) : !users?.length ? (
              <p className="text-sm text-muted-foreground">There are no firefighters on your watch yet.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Chip on={selectedFFs.size === users.length} onClick={handleSelectAll}>Everyone</Chip>
                {users.map((ff) => (
                  <Chip key={ff.id} on={selectedFFs.has(ff.id)} onClick={() => handleToggleFF(ff.id)}>{ff.name}</Chip>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={clear}>Clear</Button>
            <Button type="submit" disabled={bulkAssignMutation.isPending}>
              {bulkAssignMutation.isPending && <Loader2 className="animate-spin" />}
              Give out the task
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
