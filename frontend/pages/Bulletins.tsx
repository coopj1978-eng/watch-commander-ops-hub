import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format, parseISO, formatDistanceToNowStrict } from "date-fns";
import { useAuth } from "@/App";
import backend from "@/lib/backend";
import { PageHeader } from "@/components/PageHeader";
import { PageTabs } from "@/components/PageTabs";
import { useToast } from "@/components/ui/use-toast";
import { useConfirm } from "@/components/ConfirmBox";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Megaphone,
  AlertTriangle,
  CheckCheck,
  Eye,
  Plus,
  Trash2,
  CircleCheck,
  CircleDashed,
} from "lucide-react";
import type { bulletin } from "@/client";
import { EmptyState } from "@/components/EmptyState";

// ──────────────────────────────────────────────────────────────────────────────
// Bulletins — broadcast communication with read receipts.
//
// Every user sees bulletins targeted at their watch (or station-wide). WCs
// and CCs can post new bulletins — WC can post station-wide, CC limited to
// their own watch. Authors + WCs can see a per-user read/ack table so they
// know who's caught up and who still needs chasing.
//
// Unacknowledged bulletins surface on the dashboard via <BulletinsTile />
// and via a "📢 New bulletin" notification in the bell drawer. Priority
// urgent + requires_ack items stay visible there until explicitly
// acknowledged, so nothing drops through the cracks.
// ──────────────────────────────────────────────────────────────────────────────

const WATCHES = ["Red", "White", "Green", "Blue", "Amber"] as const;

type Tab = "open" | "history";

export default function Bulletins() {
  const { user } = useAuth();
  const canPost = user?.role === "WC" || user?.role === "CC";
  const [tab, setTab] = useState<Tab>("open");
  const [writing, setWriting] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Bulletins"
        actions={canPost && !writing && <Button onClick={() => setWriting(true)}><Plus />New bulletin</Button>}
      >
        Notices for the watch or the whole station. Each one shows who has read it.
      </PageHeader>

      {writing && canPost ? (
        <NewBulletinForm onPosted={() => { setWriting(false); setTab("open"); }} />
      ) : (
        <>
          <PageTabs
            label="Bulletins"
            value={tab}
            onChange={setTab}
            tabs={[{ key: "open", label: "To read" }, { key: "history", label: "All" }]}
          />
          <BulletinList
            mode={tab}
            expandedId={expandedId}
            onToggle={(id) => setExpandedId((curr) => (curr === id ? null : id))}
          />
        </>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// BulletinList — renders the Open or History view.
// Open: hides already-read+acked items and expired ones (the quick "what's
// new for me" feed). History: the full list.
// ─────────────────────────────────────────────────────────────────────────────
function BulletinList({
  mode,
  expandedId,
  onToggle,
}: {
  mode: "open" | "history";
  expandedId: number | null;
  onToggle: (id: number) => void;
}) {
  const includeRead = mode === "history";
  const q = useQuery({
    queryKey: ["bulletins", includeRead],
    queryFn: () =>
      backend.bulletin.list({ include_read: includeRead, limit: 100 }),
  });

  if (q.isLoading) {
    return (
      <div className="space-y-2">
        {[...Array(3)].map((_, i) => (
          <Skeleton key={i} className="h-20 w-full rounded-2xl" />
        ))}
      </div>
    );
  }

  const bulletins = q.data?.bulletins ?? [];

  if (bulletins.length === 0) {
    return mode === "open" ? (
      <EmptyState icon={Megaphone} title="You're all caught up" description="Nothing new to read." />
    ) : (
      <EmptyState icon={Megaphone} title="No bulletins posted yet" />
    );
  }

  return (
    <ul className="space-y-2">
      {bulletins.map((b) => (
        <BulletinRow
          key={b.id}
          bulletin={b}
          expanded={expandedId === b.id}
          onToggle={() => onToggle(b.id)}
        />
      ))}
    </ul>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// BulletinRow — collapsed card, tagged if it's urgent. Expands to show
// the body, mark-as-read / acknowledge affordances, and (for WC/CC) the
// audience read-receipt drawer.
// ─────────────────────────────────────────────────────────────────────────────
function BulletinRow({
  bulletin: b,
  expanded,
  onToggle,
}: {
  bulletin: bulletin.Bulletin;
  expanded: boolean;
  onToggle: () => void;
}) {
  const { user } = useAuth();
  const canManage =
    user?.role === "WC" ||
    user?.role === "CC" ||
    user?.id === b.posted_by;
  const isAuthor = user?.id === b.posted_by;
  const canDelete = isAuthor || user?.role === "WC";

  const queryClient = useQueryClient();
  const { toast } = useToast();
  const confirm = useConfirm();

  const scopeLabel =
    b.scope === "station"
      ? "Whole station"
      : b.watch_unit
      ? `${b.watch_unit} Watch`
      : "Watch";

  const markReadMutation = useMutation({
    mutationFn: () => backend.bulletin.markRead(b.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["bulletins"] });
      queryClient.invalidateQueries({ queryKey: ["bulletin-tile"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  const acknowledgeMutation = useMutation({
    mutationFn: () => backend.bulletin.acknowledge(b.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["bulletins"] });
      queryClient.invalidateQueries({ queryKey: ["bulletin-tile"] });
      queryClient.invalidateQueries({ queryKey: ["bulletin-stats", b.id] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      toast({ title: "Confirmed", description: b.title });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => backend.bulletin.deleteBulletin(b.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["bulletins"] });
      queryClient.invalidateQueries({ queryKey: ["bulletin-tile"] });
      toast({ title: "Bulletin deleted" });
    },
  });

  return (
    <li>
      <Card className="gap-0 overflow-hidden py-0">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="w-full text-left transition-colors hover:bg-muted/50"
        >
          <div className="flex items-start justify-between gap-3 p-4">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3
                  className={`text-sm font-semibold truncate ${
                    b.is_read ? "text-muted-foreground" : "text-foreground"
                  }`}
                >
                  {b.title}
                </h3>
                {b.priority === "urgent" && <Badge variant="danger"><AlertTriangle />Urgent</Badge>}
                {b.priority === "important" && <Badge variant="warning">Important</Badge>}
                {b.requires_ack && !b.is_acknowledged && <Badge variant="danger">Confirm you've read it</Badge>}
                {!b.is_read && (
                  <span
                    className="h-2 w-2 rounded-full bg-brand shrink-0"
                    aria-label="Unread"
                  />
                )}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {scopeLabel}, from {b.posted_by_name ?? "someone who has left"}, {formatDistanceToNowStrict(parseISO(b.created_at), { addSuffix: true })}
              </p>
            </div>
            {b.is_acknowledged ? (
              <Badge variant="success"><CheckCheck />Confirmed</Badge>
            ) : b.is_read ? (
              <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground"><Eye className="h-3.5 w-3.5" />Read</span>
            ) : null}
          </div>
        </button>

        {expanded && (
          <CardContent className="space-y-4 border-t px-4 pb-4">
            {/* Body — preserve author's line breaks */}
            <p className="text-sm whitespace-pre-wrap leading-relaxed pt-4">
              {b.body}
            </p>

            {/* ── Reader actions ─────────────────────────────────────────── */}
            <div className="flex items-center gap-2 flex-wrap">
              {!b.is_read && !b.requires_ack && (
                <Button
                  size="sm"
                  disabled={markReadMutation.isPending}
                  onClick={() => markReadMutation.mutate()}
                >
                  <Eye className="h-3.5 w-3.5 mr-1" />
                  Mark as read
                </Button>
              )}
              {b.requires_ack && !b.is_acknowledged && (
                <Button
                  size="sm"
                  disabled={acknowledgeMutation.isPending}
                  onClick={() => acknowledgeMutation.mutate()}
                >
                  <CheckCheck className="h-3.5 w-3.5 mr-1" />
                  I've read &amp; understood
                </Button>
              )}
              {canDelete && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto text-destructive hover:bg-red-500/10 hover:text-destructive"
                  disabled={deleteMutation.isPending}
                  onClick={async () => {
                    if (await confirm({ title: "Delete this bulletin?", body: "It can't be brought back.", yes: "Delete" })) {
                      deleteMutation.mutate();
                    }
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5 mr-1" />
                  Delete
                </Button>
              )}
            </div>

            {/* ── WC/CC read-receipts table ──────────────────────────────── */}
            {canManage && <BulletinReadReceipts id={b.id} />}
          </CardContent>
        )}
      </Card>
    </li>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// BulletinReadReceipts — per-user table showing who has / hasn't read /
// acknowledged. Only queried when the bulletin row is expanded so we don't
// hammer the stats endpoint for rows nobody's looking at.
// ─────────────────────────────────────────────────────────────────────────────
function BulletinReadReceipts({ id }: { id: number }) {
  const q = useQuery({
    queryKey: ["bulletin-stats", id],
    queryFn: () => backend.bulletin.getStats(id),
    staleTime: 30_000,
  });

  if (q.isLoading) {
    return (
      <div className="space-y-1.5">
        <Skeleton className="h-4 w-40" />
        {[...Array(3)].map((_, i) => (
          <Skeleton key={i} className="h-8 w-full" />
        ))}
      </div>
    );
  }

  const data = q.data;
  if (!data) return null;

  const { bulletin: b, audience } = data;
  const readPct =
    b.audience_count && b.audience_count > 0
      ? Math.round(((b.read_count ?? 0) / b.audience_count) * 100)
      : 0;
  const ackPct =
    b.audience_count && b.audience_count > 0
      ? Math.round(((b.acknowledged_count ?? 0) / b.audience_count) * 100)
      : 0;

  return (
    <div className="space-y-2 pt-1 border-t">
      <div className="flex items-center justify-between pt-3">
        <h4 className="text-sm font-semibold">Who has read it</h4>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Eye className="h-3 w-3" />
            <span className="font-mono tabular-nums">
              {b.read_count ?? 0}/{b.audience_count ?? 0}
            </span>
            <span className="text-muted-foreground/60">({readPct}%)</span>
          </span>
          {b.requires_ack && (
            <span className="inline-flex items-center gap-1">
              <CheckCheck className="h-3 w-3" />
              <span className="font-mono tabular-nums">
                {b.acknowledged_count ?? 0}/{b.audience_count ?? 0}
              </span>
              <span className="text-muted-foreground/60">({ackPct}%)</span>
            </span>
          )}
        </div>
      </div>

      <ul className="divide-y divide-border/60 border rounded-lg overflow-hidden">
        {audience.map((a) => {
          const readRow = !!a.read_at;
          const ackRow = !!a.acknowledged_at;
          return (
            <li
              key={a.user_id}
              className="flex items-center gap-3 px-3 py-1.5 text-xs"
            >
              {ackRow ? (
                <CircleCheck className="h-3.5 w-3.5 text-success shrink-0" />
              ) : readRow ? (
                <Eye className="h-3.5 w-3.5 text-warning shrink-0" />
              ) : (
                <CircleDashed className="h-3.5 w-3.5 text-muted-foreground/60 shrink-0" />
              )}
              <span className="flex-1 min-w-0 truncate font-medium">
                {a.name}
              </span>
              {a.rank && (
                <span className="text-muted-foreground shrink-0">
                  {a.rank}
                </span>
              )}
              <span className="min-w-[110px] shrink-0 text-right tabular-nums text-muted-foreground">
                {ackRow
                  ? `Confirmed ${format(parseISO(a.acknowledged_at!), "d MMM HH:mm")}`
                  : readRow
                  ? `Read ${format(parseISO(a.read_at!), "d MMM HH:mm")}`
                  : "Not yet"}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// NewBulletinForm — the WC/CC author surface. Kept as a single-page form
// rather than a dialog so the body Textarea has room to breathe (bulletins
// are often a paragraph or two).
// ─────────────────────────────────────────────────────────────────────────────
function NewBulletinForm({ onPosted }: { onPosted: () => void }) {
  const { user } = useAuth();
  const canPostStation = user?.role === "WC";
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [scope, setScope] = useState<bulletin.BulletinScope>("watch");
  const [watchUnit, setWatchUnit] = useState<string>(user?.watch_unit ?? "");
  const [priority, setPriority] = useState<bulletin.BulletinPriority>("routine");
  const [requiresAck, setRequiresAck] = useState(false);
  const [expiresIn, setExpiresIn] = useState<string>("never");

  const expiresAtIso = useMemo(() => {
    if (expiresIn === "never") return undefined;
    const days = parseInt(expiresIn, 10);
    if (!Number.isFinite(days)) return undefined;
    const d = new Date();
    d.setDate(d.getDate() + days);
    return d.toISOString();
  }, [expiresIn]);

  const createMutation = useMutation({
    mutationFn: () =>
      backend.bulletin.create({
        scope,
        watch_unit: scope === "watch" ? watchUnit : undefined,
        title: title.trim(),
        body: body.trim(),
        priority,
        requires_ack: requiresAck,
        expires_at: expiresAtIso,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["bulletins"] });
      queryClient.invalidateQueries({ queryKey: ["bulletin-tile"] });
      toast({
        title: "Bulletin posted",
        description: "Notifications sent to the audience.",
      });
      setTitle("");
      setBody("");
      setRequiresAck(false);
      onPosted();
    },
    onError: (err: any) => {
      toast({
        title: "Failed to post bulletin",
        description: err?.message ?? "Please try again.",
        variant: "destructive",
      });
    },
  });

  const valid =
    title.trim().length > 0 &&
    body.trim().length > 0 &&
    (scope === "station" || !!watchUnit);

  return (
    <Card>
      <CardHeader>
        <CardTitle>New bulletin</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Scope */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          <div>
            <Label htmlFor="bulletin-scope" >Who it's for</Label>
            <Select
              value={scope}
              onValueChange={(v) => setScope(v as bulletin.BulletinScope)}
            >
              <SelectTrigger id="bulletin-scope" className="mt-1 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="watch">One watch</SelectItem>
                <SelectItem value="station" disabled={!canPostStation}>
                  The whole station{!canPostStation && " (WC only)"}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          {scope === "watch" && (
            <div>
              <Label htmlFor="bulletin-watch" >Watch</Label>
              <Select value={watchUnit} onValueChange={setWatchUnit}>
                <SelectTrigger id="bulletin-watch" className="mt-1 w-full">
                  <SelectValue placeholder="Choose a watch" />
                </SelectTrigger>
                <SelectContent>
                  {WATCHES.map((w) => (
                    <SelectItem
                      key={w}
                      value={w}
                      disabled={
                        user?.role === "CC" &&
                        w.toLowerCase() !==
                          (user.watch_unit ?? "").toLowerCase()
                      }
                    >
                      {w} Watch
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        {/* Priority + expiry */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          <div>
            <Label htmlFor="bulletin-priority" >How important</Label>
            <Select
              value={priority}
              onValueChange={(v) =>
                setPriority(v as bulletin.BulletinPriority)
              }
            >
              <SelectTrigger id="bulletin-priority" className="mt-1 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="routine">Routine</SelectItem>
                <SelectItem value="important">Important</SelectItem>
                <SelectItem value="urgent">Urgent</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="bulletin-expiry">Comes down</Label>
            <Select value={expiresIn} onValueChange={setExpiresIn}>
              <SelectTrigger id="bulletin-expiry" className="mt-1 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="never">Never</SelectItem>
                <SelectItem value="7">In 7 days</SelectItem>
                <SelectItem value="14">In 14 days</SelectItem>
                <SelectItem value="30">In 30 days</SelectItem>
                <SelectItem value="90">In 90 days</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Title + body */}
        <div>
          <Label htmlFor="bulletin-title" >Title</Label>
          <Input
            id="bulletin-title"
            className="mt-1"
            placeholder="e.g. New BA procedure effective Monday"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={160}
          />
          {title.length > 120 && <p className="mt-1 text-xs text-muted-foreground">{160 - title.length} letters left</p>}
        </div>
        <div>
          <Label htmlFor="bulletin-body" >What it says</Label>
          <Textarea
            id="bulletin-body"
            className="mt-1"
            rows={8}
            placeholder="Say what changed, when it takes effect, and what (if anything) crew need to do."
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </div>

        {/* Require-acknowledgement */}
        <div className="flex items-start gap-3 rounded-xl border bg-muted/50 p-3">
          <Checkbox
            id="bulletin-ack"
            checked={requiresAck}
            onCheckedChange={(checked) => setRequiresAck(!!checked)}
            className="mt-0.5"
          />
          <label
            htmlFor="bulletin-ack"
            className="text-sm cursor-pointer leading-snug flex-1"
          >
            <span className="font-medium">Everyone has to confirm they've read it</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              Each person taps "I've read &amp; understood", and you can see who has. For SOP updates and safety flashes.
            </span>
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button
            variant="outline"
            onClick={() => {
              setTitle("");
              setBody("");
              setRequiresAck(false);
              onPosted();
            }}
          >
            Cancel
          </Button>
          <Button
            disabled={!valid || createMutation.isPending}
            onClick={() => createMutation.mutate()}
          >
            <Megaphone />
            {createMutation.isPending ? "Posting…" : "Post bulletin"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
