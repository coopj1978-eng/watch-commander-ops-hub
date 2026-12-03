import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, KeyRound, Trash2 } from "lucide-react";
import backend from "@/lib/backend";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/use-toast";

// Calendar keys (John, Dec 2026): make a key here and give it to your helper
// (Claude) so it can put work entries in your personal calendar from a
// screenshot or a date you send. The key can't do anything else in the hub,
// and it's shown once — only a fingerprint of it is kept. Remove it to stop it.

const KEY = ["calendar-keys"];

const when = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : null;

export function CalendarKeySettings() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [name, setName] = useState("Claude");
  const [shown, setShown] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const { data } = useQuery({ queryKey: KEY, queryFn: async () => (await backend.calendar.listKeys()).keys });
  const keys = data ?? [];

  const make = useMutation({
    mutationFn: () => backend.calendar.createKey({ name: name.trim() || "Claude" }),
    onSuccess: (res) => {
      setShown(res.secret);
      setCopied(false);
      qc.invalidateQueries({ queryKey: KEY });
    },
    onError: (e: Error) => toast({ title: "Couldn't make a key", description: e.message, variant: "destructive" }),
  });
  const revoke = useMutation({
    mutationFn: (id: number) => backend.calendar.revokeKey(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEY });
      toast({ title: "Key removed", description: "It no longer works." });
    },
    onError: (e: Error) => toast({ title: "Couldn't remove the key", description: e.message, variant: "destructive" }),
  });

  const copy = async () => {
    if (!shown) return;
    try {
      await navigator.clipboard.writeText(shown);
      setCopied(true);
    } catch {
      toast({ title: "Couldn't copy", description: "Press and hold the key to select it, then copy." });
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-brand" /> Calendar key
        </CardTitle>
        <CardDescription>
          Lets your helper (Claude) add work entries to your personal calendar when you send a screenshot or a date.
          It can only add, see and remove your own personal entries — nothing else in the hub. Remove it any time.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {shown && (
          <div role="status" className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">
            <p className="font-semibold">Copy your key now — it won't be shown again.</p>
            <code className="block select-all break-all rounded-lg bg-background/80 px-3 py-2 font-mono text-xs text-foreground">{shown}</code>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" onClick={copy}>
                {copied ? <Check className="mr-1.5 h-4 w-4" /> : <Copy className="mr-1.5 h-4 w-4" />}
                {copied ? "Copied" : "Copy key"}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setShown(null)}>Done</Button>
            </div>
            <p className="text-xs opacity-80">
              Paste it only into the secure form Claude shows you when it asks for it — never into a chat or an email.
            </p>
          </div>
        )}

        {keys.length > 0 && (
          <ul className="divide-y divide-border/60 rounded-xl border border-border/70">
            {keys.map((k) => (
              <li key={k.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                <KeyRound className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{k.name}</span>
                  <span className="font-mono text-xs text-muted-foreground"> ···{k.hint}</span>
                  <span className="block text-xs text-muted-foreground">
                    Made {when(k.created_at)} · {k.last_used_at ? `last used ${when(k.last_used_at)}` : "not used yet"}
                  </span>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="text-destructive hover:text-destructive"
                  disabled={revoke.isPending}
                  onClick={() => { if (confirm(`Remove the key "${k.name}"? Anything using it stops working.`)) revoke.mutate(k.id); }}
                  aria-label={`Remove the key ${k.name}`}
                >
                  <Trash2 className="h-4 w-4 sm:mr-1.5" /> <span className="hidden sm:inline">Remove</span>
                </Button>
              </li>
            ))}
          </ul>
        )}

        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => { e.preventDefault(); if (!make.isPending) make.mutate(); }}
        >
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            aria-label="What the key is for"
            placeholder="What it's for, e.g. Claude"
            className="h-10 min-w-0 flex-1 basis-48"
          />
          <Button type="submit" disabled={make.isPending}>
            <KeyRound className="mr-1.5 h-4 w-4" /> {keys.length ? "Make another key" : "Make a key"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
