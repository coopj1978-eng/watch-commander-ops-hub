import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, SearchX, ShieldCheck, ShieldOff, Trash2, UserCheck, UserPlus, UserX } from "lucide-react";
import backend from "@/lib/backend";
import type { User, UserRole } from "~backend/user/types";
import { useAuth } from "@/App";
import { useConfirm } from "@/components/ConfirmBox";
import { DidntLoad } from "@/components/DidntLoad";
import { EmptyState } from "@/components/EmptyState";
import { InviteUserDialog } from "@/components/InviteUserDialog";
import { OffboardingWizard } from "@/components/OffboardingWizard";
import { PersonAvatar } from "@/components/PersonAvatar";
import { SearchField } from "@/components/SearchField";
import { WatchBadge } from "@/components/WatchBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Segmented } from "@/components/ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";
import { didntLoad } from "@/lib/loads";
import { ukDate } from "@/lib/ukDate";

type Show = "all" | "waiting" | "left";
const ROLE_NAME: Record<string, string> = { WC: "a Watch Commander", CC: "a Crew Commander", FF: "a firefighter", RO: "read only" };
const notSignedUp = (u: User) => !u.left_at && (!u.is_active || u.has_password === false);

/** Admin → Users: who can sign in, and as what. */
export function AdminUsers() {
  const { user: me } = useAuth();
  const { toast } = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const [show, setShow] = useState<Show>("all");
  const [search, setSearch] = useState("");
  const [leaving, setLeaving] = useState<User | null>(null);
  const [adding, setAdding] = useState(false);

  const usersQ = useQuery({
    queryKey: ["admin-users"],
    queryFn: async () => (await backend.admin.listUsers()).users as unknown as User[],
  });
  const users = usersQ.data;
  // The People page and the profiles read the same accounts.
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    queryClient.invalidateQueries({ queryKey: ["people"] });
    queryClient.invalidateQueries({ queryKey: ["user"] });
  };

  const change = useMutation({
    mutationFn: ({ run }: { run: () => Promise<unknown>; done: string; more?: string }) => run(),
    onSuccess: (_r, { done, more }) => { toast({ title: done, description: more }); refresh(); },
    onError: (e: unknown) => {
      toast({ title: "That didn't save", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
      refresh();
    },
  });

  const giveAdmin = async (u: User) => {
    if (await confirm({
      title: `Give ${u.name} admin access?`,
      body: "They'll be able to add, remove and invite people, give others admin access, and see and change every watch's pages. Sickness records stay with each watch's own WC and CC. Notes & 1:1s stay private to whoever wrote them.",
      yes: "Give admin access",
      danger: false,
    })) change.mutate({ run: () => backend.admin.setAdmin(u.id, { isAdmin: true }), done: `${u.name} now has admin access` });
  };
  const takeAdmin = async (u: User) => {
    if (await confirm({
      title: `Take admin access away from ${u.name}?`,
      body: "They keep their Watch Commander access to their own watch, but can no longer manage accounts or other watches' records.",
      yes: "Take it away",
    })) change.mutate({ run: () => backend.admin.setAdmin(u.id, { isAdmin: false }), done: `${u.name} no longer has admin access` });
  };
  const remove = async (u: User) => {
    if (await confirm({
      title: `Delete ${u.name} for good?`,
      body: <>Their profile, sickness, bookings, TOIL and H4H go too, and none of it can be brought back.{!u.left_at && " If they've moved on, use “Has left” instead: that keeps their records."}</>,
      yes: "Delete for good",
    })) change.mutate({ run: () => backend.user.deleteUser(u.id), done: `${u.name} is deleted` });
  };

  const waiting = (users ?? []).filter(notSignedUp).length;
  const left = (users ?? []).filter((u) => u.left_at).length;
  const shown = useMemo(() => {
    const words = search.trim().toLowerCase();
    return (users ?? []).filter((u) =>
      (show === "all" || (show === "left" ? !!u.left_at : notSignedUp(u))) &&
      (!words || `${u.name} ${u.email} ${u.watch_unit ?? ""}`.toLowerCase().includes(words)));
  }, [users, show, search]);

  return (
    <section className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card">
      <header className="flex items-center justify-between gap-3 px-4 py-4 sm:px-5">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">Who can sign in, and as what</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {users ? `${users.length - left} at the station, ${waiting} not signed up yet${left ? `, ${left} left` : ""}` : !didntLoad(usersQ) && "Loading…"}
          </p>
        </div>
        <Button onClick={() => setAdding(true)}><UserPlus />Add someone</Button>
      </header>
      <div className="flex flex-wrap items-center gap-3 border-t border-border/60 px-4 py-3 sm:px-5">
        <SearchField aria-label="Find someone" placeholder="Name, email or watch" value={search} onChange={(e) => setSearch(e.target.value)} className="min-w-0 flex-1 max-sm:basis-full" />
        <Segmented<Show>
          label="Which people"
          value={show}
          onChange={setShow}
          options={[{ value: "all", label: "Everyone" }, { value: "waiting", label: "Not signed up" }, { value: "left", label: "Left" }]}
          className="max-sm:w-full"
        />
      </div>

      {didntLoad(usersQ) ? (
        <DidntLoad what="The list" of={usersQ} className="border-t border-border/60 px-4 py-8 text-center" />
      ) : !users ? (
        <div className="space-y-2 border-t border-border/60 p-4">
          {[...Array(8)].map((_, i) => <Skeleton key={i} className="h-11 w-full" />)}
        </div>
      ) : shown.length === 0 ? (
        <EmptyState
          variant="plain"
          icon={SearchX}
          title={search.trim() ? "Nobody matches" : show === "left" ? "Nobody has left" : "Everyone has signed up"}
          className="border-t border-border/60"
        />
      ) : (
        <ul className="divide-y divide-border/60 border-t border-border/60">
          {shown.map((u) => {
            const isMe = u.id === me?.id;
            const canGive = !u.left_at && u.role === "WC" && !u.is_admin;
            // Nobody takes away their own, and an Admin account's comes with its rank.
            const canTake = !u.left_at && u.is_admin && !isMe && u.rank !== "Admin";
            return (
              <li
                key={u.id}
                className="grid grid-cols-[minmax(0,1fr)_auto_2.75rem] items-center gap-x-2 gap-y-1.5 py-2.5 pl-4 pr-2 sm:pl-5 sm:pr-3 md:grid-cols-[minmax(0,1fr)_6rem_11rem_5.5rem_2.25rem] md:gap-x-4"
              >
                {/* To a finger, the picture, name and email are all the link. (With a mouse the email can still be copied.) */}
                <div className="relative flex min-w-0 items-center gap-3">
                  <PersonAvatar name={u.name} tone={u.left_at ? "away" : isMe ? "you" : "person"} />
                  <div className="min-w-0">
                    <p className="flex min-w-0 items-center gap-x-1.5 max-md:flex-wrap">
                      <Link to={`/people/${u.id}`} className="min-w-0 rounded-sm max-md:break-words md:truncate text-sm font-medium hover:underline pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-1">{u.name}</Link>
                      {u.is_admin && !u.left_at && <Badge variant="info">Admin</Badge>}
                    </p>
                    <p className="truncate text-xs text-muted-foreground" title={u.email}>{u.email}</p>
                  </div>
                </div>
                {/* On a phone this pair goes under the name; on a computer it's two columns. */}
                <div className="flex items-center gap-3 text-xs text-muted-foreground max-md:col-span-3 max-md:row-start-2 max-md:pl-11 md:contents">
                  <span className="md:text-sm">{u.watch_unit ? <WatchBadge watch={u.watch_unit} /> : "No watch"}</span>
                  <span>
                    {u.left_at
                      ? `Left ${ukDate(u.left_at)}`
                      : notSignedUp(u)
                        ? "Not signed up yet"
                        : u.last_login_at ? `Signed in ${ukDate(u.last_login_at)}` : "Hasn't signed in yet"}
                  </span>
                </div>
                <div className="max-md:col-start-2 max-md:row-start-1">
                  {u.left_at ? <Badge variant="outline">{u.role}</Badge> : (
                    <Select
                      value={u.role}
                      onValueChange={(role) => change.mutate({
                        run: () => backend.admin.changeRole(u.id, { newRole: role as UserRole }),
                        done: `${u.name} is now ${ROLE_NAME[role] ?? role}`,
                      })}
                    >
                      <SelectTrigger className="w-20 md:w-full" aria-label={`${u.name}'s role`}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="WC">WC</SelectItem>
                        <SelectItem value="CC">CC</SelectItem>
                        <SelectItem value="FF">FF</SelectItem>
                        {/* Read only isn't given out any more (9 Nov 2026); listed only for an old account that still has it. */}
                        {u.role === "RO" && <SelectItem value="RO">RO</SelectItem>}
                      </SelectContent>
                    </Select>
                  )}
                </div>
                <div className="max-md:col-start-3 max-md:row-start-1">
                  {(canGive || canTake || !isMe) && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="text-muted-foreground" aria-label={`More for ${u.name}`}><MoreHorizontal /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {canGive && <DropdownMenuItem onSelect={() => giveAdmin(u)}><ShieldCheck />Give admin access</DropdownMenuItem>}
                        {canTake && <DropdownMenuItem onSelect={() => takeAdmin(u)}><ShieldOff />Take admin access away</DropdownMenuItem>}
                        {!isMe && (u.left_at ? (
                          <DropdownMenuItem onSelect={() => change.mutate({ run: () => backend.admin.reactivateUser(u.id), done: `${u.name} is back at the station` })}>
                            <UserCheck />Back at the station
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem onSelect={() => setLeaving(u)}><UserX />Has left the station…</DropdownMenuItem>
                        ))}
                        {!isMe && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" onSelect={() => remove(u)}><Trash2 />Delete for good…</DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {leaving && (
        <OffboardingWizard
          user={leaving}
          open
          onClose={() => setLeaving(null)}
          onComplete={() => { setLeaving(null); refresh(); }}
        />
      )}
      <InviteUserDialog open={adding} onClose={() => setAdding(false)} onSuccess={refresh} />
    </section>
  );
}
