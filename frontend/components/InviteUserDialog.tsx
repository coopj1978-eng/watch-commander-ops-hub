import { useState } from "react";
import backend from "@/lib/backend";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import { Loader2 } from "lucide-react";
import { CopyLink } from "@/components/CopyLink";
import EmailTypoHint from "@/components/EmailTypoHint";
import { WATCHES } from "@/components/WatchPerson";

const RANKS = ["Firefighter", "Leading Firefighter", "Crew Commander", "Watch Commander"];

interface InviteUserDialogProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

// Admin: add someone and get their invite link. They count on their watch
// straight away; the link (one-time, 14 days) lets them choose their own
// password — the admin never sets or sees it.
export function InviteUserDialog({ open, onClose, onSuccess }: InviteUserDialogProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [rank, setRank] = useState("Firefighter");
  const [watchUnit, setWatchUnit] = useState("");
  const [loading, setLoading] = useState(false);
  const [inviteLink, setInviteLink] = useState("");
  const { toast } = useToast();

  const handleClose = () => {
    setName(""); setEmail(""); setRank("Firefighter"); setWatchUnit("");
    setInviteLink("");
    onClose();
  };

  const valid = !!name.trim() && !!email.trim() && !!watchUnit;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || loading) return;
    setLoading(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      await backend.profile.createPerson({
        name: name.trim(),
        email: cleanEmail,
        rank,
        watch_unit: watchUnit,
      });
      const invite = await backend.admin.getInviteLink({
        email: cleanEmail,
        frontend_url: window.location.origin,
      });
      onSuccess();
      if (invite.already_active) {
        toast({ variant: "info", title: "Already set up", description: `${invite.user_name} already has a login.` });
        handleClose();
        return;
      }
      setInviteLink(invite.invite_link);
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Couldn't add them",
        description: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleClose(); }}>
      <DialogContent pinned className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{inviteLink ? `Invite ${name}` : "Add someone"}</DialogTitle>
          <DialogDescription>
            {inviteLink
              ? `They're on ${watchUnit} Watch now. Send them this link to choose their own password. It works once, for 14 days.`
              : "They count on their watch straight away. You get a link to send them, so they can choose their own password."}
          </DialogDescription>
        </DialogHeader>

        {inviteLink ? (
          <>
            <DialogBody><CopyLink link={inviteLink} label="Invite link" /></DialogBody>
            <DialogFooter><Button variant="outline" onClick={handleClose}>Done</Button></DialogFooter>
          </>
        ) : (
          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
            <DialogBody>
              <Field label="Full name">
                <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
              </Field>
              <div className="space-y-2">
                <Field label="Email">
                  <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
                </Field>
                <EmailTypoHint email={email} onUse={setEmail} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Rank">
                  <Select value={rank} onValueChange={setRank}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{RANKS.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
                  </Select>
                </Field>
                <Field label="Watch">
                  <Select value={watchUnit} onValueChange={setWatchUnit}>
                    <SelectTrigger><SelectValue placeholder="Pick a watch" /></SelectTrigger>
                    <SelectContent>{WATCHES.map((w) => <SelectItem key={w} value={w}>{w}</SelectItem>)}</SelectContent>
                  </Select>
                </Field>
              </div>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={handleClose} disabled={loading}>Cancel</Button>
              <Button type="submit" disabled={!valid || loading}>
                {loading && <Loader2 className="animate-spin" />}
                {loading ? "Adding…" : "Add and get their link"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
