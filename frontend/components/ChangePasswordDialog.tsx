import { useState } from "react";
import { backendClient } from "@/lib/backend";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/use-toast";

// Any signed-in user can change their own password. It checks the current
// one first; afterwards logins on other devices stop working and this device
// is given a fresh one, so the user stays signed in here.
export function ChangePasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { toast } = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirmNext, setConfirmNext] = useState("");
  const [saving, setSaving] = useState(false);
  /** What's wrong, and under which box it's said. */
  const [wrong, setWrong] = useState<{ box: "new" | "again" | "current"; why: string } | null>(null);

  const close = (o: boolean) => {
    if (!o) {
      setCurrent("");
      setNext("");
      setConfirmNext("");
      setWrong(null);
    }
    onOpenChange(o);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setWrong(null);
    if (next.length < 8) return setWrong({ box: "new", why: "It needs at least 8 characters." });
    if (next === current) return setWrong({ box: "new", why: "Choose a different password from your current one." });
    if (next !== confirmNext) return setWrong({ box: "again", why: "The two new passwords don't match." });

    setSaving(true);
    try {
      const res = await backendClient.localauth.changePassword({ current_password: current, new_password: next });
      localStorage.setItem("auth_token", res.token);
      toast({ title: "Password changed", description: "Any other devices signed in as you have been signed out." });
      close(false);
    } catch (err: any) {
      setWrong({ box: "current", why: err?.message || "Couldn't change your password. Please try again." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Change password</DialogTitle>
          <DialogDescription>
            You stay signed in here. Any other phone or computer signed in as you will need the new one.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5">
          <Field label="Current password" error={wrong?.box === "current" && wrong.why}>
            <Input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required disabled={saving} />
          </Field>
          <Field label="New password" hint="At least 8 characters." error={wrong?.box === "new" && wrong.why}>
            <Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={8} disabled={saving} />
          </Field>
          <Field label="New password again" error={wrong?.box === "again" && wrong.why}>
            <Input type="password" autoComplete="new-password" value={confirmNext} onChange={(e) => setConfirmNext(e.target.value)} required disabled={saving} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => close(false)} disabled={saving}>Cancel</Button>
            <Button type="submit" disabled={saving || !current || !next || !confirmNext}>{saving ? "Saving…" : "Change password"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
