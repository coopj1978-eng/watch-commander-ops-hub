import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { parseISO, formatDistanceToNowStrict } from "date-fns";
import backend from "@/lib/backend";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Megaphone, AlertTriangle, ChevronRight } from "lucide-react";

// ──────────────────────────────────────────────────────────────────────────────
// BulletinsTile — compact dashboard surface for unread + unacked bulletins.
//
// Shows up to 3 most-urgent open items with a "View all" link to /bulletins.
// The red border variant kicks in when there's any unacked bulletin with
// requires_ack — those are the ones that genuinely need chasing (SOP
// updates, safety flashes).
//
// Fully fades out of the dashboard when the user is caught up — no empty
// box taking up space. Same pattern as WCHandoverWidget's empty state.
// ──────────────────────────────────────────────────────────────────────────────
export function BulletinsTile() {
  const q = useQuery({
    queryKey: ["bulletin-tile"],
    // Ask for top N unread items — the card is compact, no pagination.
    queryFn: () => backend.bulletin.list({ include_read: false, limit: 5 }),
    // Keep this a relatively cheap call so we can refresh aggressively —
    // a new bulletin should appear without a full page reload.
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  if (q.isLoading) {
    return (
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-4 w-4" />
        </CardHeader>
        <CardContent className="space-y-2">
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-5/6" />
        </CardContent>
      </Card>
    );
  }

  const bulletins = q.data?.bulletins ?? [];
  const unreadCount = q.data?.unread_count ?? 0;
  const unackedCount = q.data?.unacked_count ?? 0;

  if (bulletins.length === 0 && unreadCount === 0) {
    // Caught up — render nothing. Keeps the dashboard quiet when there's
    // genuinely nothing to chase. The Bulletins nav item stays in the
    // sidebar for access.
    return null;
  }

  const needsAck = unackedCount > 0;

  return (
    <Card className={needsAck ? "border-t-2 border-t-red-500" : undefined}>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <div className="flex items-center gap-2">
          {needsAck ? (
            <AlertTriangle className="h-4 w-4 text-destructive" />
          ) : (
            <Megaphone className="h-4 w-4 text-muted-foreground" />
          )}
          <CardTitle className="text-sm font-medium">
            Bulletins to read
          </CardTitle>
          <Badge variant="secondary" className="tabular-nums">{unreadCount}</Badge>
          {needsAck && <Badge variant="danger">{unackedCount} to confirm</Badge>}
        </div>
        <Link
          to="/bulletins"
          className="flex items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          View all
          <ChevronRight className="h-3 w-3" />
        </Link>
      </CardHeader>

      <CardContent className="pt-0">
        <ul className="divide-y divide-border/50">
          {bulletins.slice(0, 3).map((b) => {
            return (
              <li key={b.id}>
                <Link
                  to="/bulletins"
                  className="block py-2 -mx-1 px-1 rounded hover:bg-muted/50 transition-colors"
                >
                  <p className="flex items-center gap-2 text-sm font-medium">
                    <span className="truncate">{b.title}</span>
                    {b.priority === "urgent" && <Badge variant="danger">Urgent</Badge>}
                    {b.priority === "important" && <Badge variant="warning">Important</Badge>}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {b.scope === "station" ? "Whole station" : `${b.watch_unit} Watch`}, from {b.posted_by_name ?? "someone who has left"}, {formatDistanceToNowStrict(parseISO(b.created_at), { addSuffix: true })}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>

        {unreadCount > 3 && (
          <Link
            to="/bulletins"
            className="block text-center text-xs text-muted-foreground hover:text-foreground mt-2 pt-2 border-t border-border/50"
          >
            +{unreadCount - 3} more unread
          </Link>
        )}
      </CardContent>
    </Card>
  );
}
