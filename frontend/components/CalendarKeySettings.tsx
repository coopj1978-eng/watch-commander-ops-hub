import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, KeyRound, Trash2 } from "lucide-react";
import backend from "@/lib/backend";
import { didntLoad } from "@/lib/loads";
import { DidntLoad } from "@/components/DidntLoad";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import { useConfirm } from "@/components/ConfirmBox";

// Helper keys (John, Dec 2026): make a key here, tick what it may do, and
// give it to your helper (Claude). It then works like your own login — with
// your rights — but only in those areas, and only until it runs out: put
// entries in the calendar from a screenshot, book Head for Heads, flexi,
// TOIL and orange days, or remove them, when you ask. It's shown once; only
// a fingerprint of it is kept. Remove it to stop it at once.
// The rules are in backend/lib/keyScopes.ts.

const KEY = ["calendar-keys"];

const SCOPES: { value: string; label: string; hint: string }[] = [
  { value: "calendar", label: "Calendar entries", hint: "Add, change and remove calendar entries, as you can." },
  { value: "bookings", label: "Bookings: H4H, flexi, TOIL, orange days", hint: "Book, change and remove them for people, as you can." },
  { value: "full", label: "Full access: everything you can do, Admin included", hint: "People, Admin, tasks, sickness and the rest. Never keys, passwords, sign-in links or anyone's email." },
];
const SCOPE_LABEL: Record<string, string> = { calendar: "Calendar", bookings: "Bookings", full: "Full access" };
const DAYS = [7, 30, 90];

const when = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : null;

export function CalendarKeySettings() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [name, setName] = useState("Claude");
  const [scopes, setScopes] = useState<string[]>(["calendar"]);
  const [days, setDays] = useState(30);
  const [shown, setShown] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  /** The key whose access is being changed, and the ticks being made. */
  const [changing, setChanging] = useState<{ id: number; scopes: string[] } | null>(null);
  const keysQ = useQuery({ queryKey: KEY, queryFn: async () => (await backend.calendar.listKeys()).keys });
  const keys = keysQ.data ?? [];

  const make = useMutation({
    mutationFn: () => backend.calendar.createKey({ name: name.trim() || "Claude", scopes, days }),
    onSuccess: (res) => {
      setShown(res.secret);
      setCopied(false);
      qc.invalidateQueries({ queryKey: KEY });
    },
    onError: (e: Error) => toast({ title: "Couldn't make a key", description: e.message, variant: "destructive" }),
  });
  const change = useMutation({
    mutationFn: (c: { id: number; scopes: string[] }) => backend.calendar.updateKey(c.id, { scopes: c.scopes }),
    onSuccess: () => {
      setChanging(null);
      qc.invalidateQueries({ queryKey: KEY });
      toast({ title: "Key changed", description: "It works with the new access straight away." });
    },
    onError: (e: Error) => toast({ title: "Couldn't change the key", description: e.message, variant: "destructive" }),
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
      toast({ variant: "info", title: "Couldn't copy", description: "Press and hold the key to select it, then copy." });
    }
  };
  const toggle = (s: string) => setScopes((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-brand" /> Helper key
        </CardTitle>
        <CardDescription>
          Lets your helper (Claude) do things for you from a screenshot or a message, like putting your appraisal in the
          calendar or booking a batch of Head for Heads. It works like your own login, but only for what you tick, and
          stops when it runs out or you remove it. Everything it does is logged.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {shown && (
          <div role="status" className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-foreground">
            <p className="font-semibold">Copy your key now. It won't be shown again.</p>
            <code className="block select-all break-all rounded-lg bg-background/80 px-3 py-2 font-mono text-xs text-foreground">{shown}</code>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" onClick={copy}>
                {copied ? <Check className="mr-1.5 h-4 w-4" /> : <Copy className="mr-1.5 h-4 w-4" />}
                {copied ? "Copied" : "Copy key"}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setShown(null)}>Done</Button>
            </div>
            <p className="text-xs opacity-80">
              Paste it only into the secure form Claude shows you when it asks for it, never into a chat or an email.
            </p>
          </div>
        )}

        {didntLoad(keysQ) && <DidntLoad what="The keys you have" of={keysQ} />}
        {keys.length > 0 && (
          <ul className="divide-y divide-border/60 rounded-xl border border-border/70">
            {keys.map((k) => changing?.id === k.id ? (
              <li key={k.id} className="space-y-2 px-3 py-3 text-sm">
                <p className="font-medium">What "{k.name}" may do</p>
                {SCOPES.map((s) => (
                  <label key={s.value} className="flex cursor-pointer items-start gap-3 rounded-lg p-1.5 hover:bg-muted/50">
                    <Checkbox
                      checked={changing.scopes.includes(s.value)}
                      onCheckedChange={() => setChanging({ id: k.id, scopes: changing.scopes.includes(s.value) ? changing.scopes.filter((x) => x !== s.value) : [...changing.scopes, s.value] })}
                      className="mt-0.5"
                      aria-label={s.label}
                    />
                    <span className="min-w-0">
                      <span className="font-medium">{s.label}</span>
                      <span className="block text-xs text-muted-foreground">{s.hint}</span>
                    </span>
                  </label>
                ))}
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" disabled={change.isPending || changing.scopes.length === 0} onClick={() => change.mutate(changing)}>Save</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setChanging(null)}>Cancel</Button>
                </div>
              </li>
            ) : (
              <li key={k.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                <KeyRound className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{k.name}</span>
                  <span className="font-mono text-xs text-muted-foreground"> ···{k.hint}</span>
                  <span className="block text-xs text-muted-foreground">
                    {(k.scopes ?? []).map((s) => SCOPE_LABEL[s] ?? s).join(" + ")}
                    {k.expires_at ? `, runs out ${when(k.expires_at)}` : ""}
                    {", "}{k.last_used_at ? `last used ${when(k.last_used_at)}` : "not used yet"}
                  </span>
                </span>
                <Button type="button" size="sm" variant="ghost" onClick={() => setChanging({ id: k.id, scopes: k.scopes ?? [] })} aria-label={`Change what ${k.name} may do`}>
                  Change
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive-ghost"
                  className="pointer-coarse:min-w-11"
                  disabled={revoke.isPending}
                  onClick={async () => { if (await confirm({ title: `Remove the key “${k.name}”?`, body: "Anything using it stops working.", yes: "Remove" })) revoke.mutate(k.id); }}
                  aria-label={`Remove the key ${k.name}`}
                >
                  <Trash2 className="h-4 w-4 sm:mr-1.5" /> <span className="hidden sm:inline">Remove</span>
                </Button>
              </li>
            ))}
          </ul>
        )}

        <form
          className="space-y-4 rounded-xl border border-border/70 p-3 sm:p-4"
          onSubmit={(e) => { e.preventDefault(); if (!make.isPending && scopes.length) make.mutate(); }}
        >
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium">What it may do</legend>
            {SCOPES.map((s) => (
              <label key={s.value} className="flex cursor-pointer items-start gap-3 rounded-lg p-1.5 hover:bg-muted/50">
                <Checkbox checked={scopes.includes(s.value)} onCheckedChange={() => toggle(s.value)} className="mt-0.5" aria-label={s.label} />
                <span className="min-w-0 text-sm">
                  <span className="font-medium">{s.label}</span>
                  <span className="block text-xs text-muted-foreground">{s.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Who or what it's for">
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="e.g. Claude" />
            </Field>
            <Field label="How long it lasts">
              <Select value={String(days)} onValueChange={(v) => { if (v) setDays(Number(v)); }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {DAYS.map((d) => <SelectItem key={d} value={String(d)}>{d} days</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <Button type="submit" disabled={make.isPending || scopes.length === 0} className="w-full sm:w-auto">
            <KeyRound className="mr-1.5 h-4 w-4" /> {keys.length ? "Make another key" : "Make a key"}
          </Button>
          {scopes.length === 0 && <p className="text-xs text-muted-foreground">Tick at least one thing it may do.</p>}
        </form>
      </CardContent>
    </Card>
  );
}
