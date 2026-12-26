import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useBackend } from "@/lib/rbac";
import { ADMIN_RANK, HOME_STATION, STATION_OPTIONS } from "@/lib/constants";
import type { FirefighterProfile, UpdateProfileRequest, DriverPathwayStatus } from "~backend/profile/types";
import { useConfirm } from "@/components/ConfirmBox";
import { sinceLabel } from "@/components/crewing/CanteenCard";
import SkillsTab from "@/components/SkillsTab";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CopyLink } from "@/components/CopyLink";
import { DidntLoad } from "@/components/DidntLoad";
import { EmptyState } from "@/components/EmptyState";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AtSign,
  ChevronLeft,
  ChevronRight,
  Copy,
  KeyRound,
  Lock,
  MoreHorizontal,
  Pencil,
  Send,
  UserCheck,
  UserX,
} from "lucide-react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";
import { useCanEditProfiles, useIsAdmin, useUserRole } from "@/lib/rbac";
import { useAuth } from "@/App";
import { cn } from "@/lib/utils";
import H4HLedgerSection from "@/components/H4HLedgerSection";
import { ProfileToilSection } from "@/components/ProfileToilSection";
import { ProfileShiftAdjustmentsSection } from "@/components/ProfileShiftAdjustmentsSection";
import { AbsenceHistorySection } from "@/components/AbsenceHistorySection";
import { ProfileHero, type ProfileFact, type ProfileFlag } from "@/components/profile/ProfileHero";
import { DetailLine, ProfileSection } from "@/components/profile/ProfileSection";
import { QualificationsPanel, type SkillLite } from "@/components/profile/QualificationsPanel";
import { DriverPathway } from "@/components/profile/DriverPathway";
import { RecordHistory } from "@/components/profile/RecordHistory";
import { OffboardingWizard } from "@/components/OffboardingWizard";
import { ProfileNotes } from "@/components/profile/ProfileNotes";
import { refreshCalendar } from "@/lib/calendarQueries";
import { didntLoad, useRefusal, type Asked } from "@/lib/loads";
import { QUALIFICATIONS, drivingShort, type QualificationKey } from "@/lib/qualifications";
import { PageTabs } from "@/components/PageTabs";
import { glide } from "@/lib/glide";
import { useKept } from "@/lib/useKept";
import EmailTypoHint from "@/components/EmailTypoHint";
import { hoursShort } from "~backend/lib/hoursMinutes";
import { mayIssueResetLink } from "~backend/lib/resetRights";

// A person's profile (redesigned Nov 2026, from John's "be bold" brief and a
// look at Attio, Personio, HubSpot mobile and Sage record pages):
//   - a header with who they are, where their watch is on the rota, one-tap
//     Call / Text / Email, and a strip of the facts a WC checks most;
//   - six tabs instead of nine (H4H, TOIL and shift adjustments are one
//     "Hours" tab; Documents — which never uploaded — and the old "Last
//     conversation" card are gone; Activity Log is now a readable History of
//     changes to their record);
//   - each card is edited where it sits, not via one Edit Profile button;
//   - qualifications and skills are one panel, and the driver pathway is a
//     step tracker.
// Who sees what is unchanged: sickness only for the person and the WC/CC on
// their watch; notes and history for WC/CC; TOIL and shift adjustments for
// the person and WC/CC.

type Section = "details" | "contact" | "quals" | "driver";
type TabKey = "overview" | "skills" | "notes" | "absences" | "hours" | "history";

const RANKS = ["Watch Commander", "Crew Commander", "Leading Firefighter", "Firefighter"];
const WATCHES = ["Green", "Red", "White", "Blue", "Amber"];
const shortDate = (d?: string | Date | null) =>
  d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";
const dayMonth = (d: string | Date) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** Pick one of a list. What's set now stays pickable even if it isn't on the list any more. */
function Pick({ value, onPick, options, hint }: { value: string; onPick: (value: string) => void; options: readonly { value: string; label: string }[]; hint?: string }) {
  return (
    <Select value={value || undefined} onValueChange={(to) => { if (to) onPick(to); }}>
      <SelectTrigger><SelectValue placeholder={hint} /></SelectTrigger>
      <SelectContent>
        {value && !options.some((o) => o.value === value) && <SelectItem value={value}>{value}</SelectItem>}
        {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

export default function ProfileDetail() {
  const { userId: paramUserId } = useParams<{ userId: string }>();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuth();
  // If no URL param, fall back to the logged-in user's own profile
  const userId = paramUserId ?? currentUser?.id;
  const backend = useBackend();
  const canEditByRole = useCanEditProfiles();
  const userRole = useUserRole();
  const isViewingOwnProfile = currentUser?.id === userId;
  const isManager = userRole === "WC" || userRole === "CC";
  const [editing, setEditing] = useState<Section | null>(null);
  const [editedProfile, setEditedProfile] = useState<Partial<FirefighterProfile>>({});
  // Name and email live on the account, not the profile (the admin changes them).
  const [editedUser, setEditedUser] = useState<{ name?: string; email?: string }>({});
  // Kept with whose it is, so one person's link never shows under another's name.
  const [link, setLink] = useState<{ kind: "invite" | "reset"; userId: string; url: string } | null>(null);
  const linkShown = useKept(link);
  const [showLeaving, setShowLeaving] = useState(false);
  const [hoursView, setHoursView] = useState<"toil" | "h4h" | "adjustments" | null>(null);
  // Inviting people and sending reset links is the admin's job.
  const isAdmin = useIsAdmin();
  const canEdit = canEditByRole || isAdmin;
  const [searchParams, setSearchParams] = useSearchParams();

  // The arrows and the search go from one person to the next without leaving
  // this page. An unsaved change must never go with them: Save would write one
  // person's phone number onto the next.
  const [editingWhose, setEditingWhose] = useState(userId);
  if (editingWhose !== userId) {
    setEditingWhose(userId);
    setEditing(null);
    setEditedProfile({});
    setEditedUser({});
    setLink(null);
    setShowLeaving(false);
  }
  const toChange = useRef<"details" | "contact" | null>(null);
  const confirm = useConfirm();
  const navigate = useNavigate();
  const unsaved = !!editing && (Object.keys(editedProfile).length > 0 || Object.keys(editedUser).length > 0);
  const mayLeave = async () =>
    !unsaved || confirm({ title: "Leave without saving?", body: `What you've changed for ${user?.name?.split(" ")[0] ?? "them"} won't be kept.`, yes: "Leave it" });
  /** On a link to somewhere else: asks first when a change here hasn't been saved. */
  const askFirst = async (e: MouseEvent<HTMLAnchorElement>, to: string) => {
    if (!unsaved || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    if (await mayLeave()) navigate(to);
  };

  const userQ = useQuery({
    queryKey: ["user", userId],
    queryFn: async () => backend.user.get(userId!),
    enabled: !!userId,
  });

  const user = userQ.data;

  const profileQ = useQuery({
    queryKey: ["profile", userId],
    queryFn: async () => backend.profile.getByUser(userId!),
    enabled: !!userId,
  });
  const profile = profileQ.data;
  // "There's nobody of that name" and "they've no record" are answers.
  const nobody = useRefusal(userQ);
  const noRecord = useRefusal(profileQ);

  // Sickness: the person sees their own; only a WC/CC on their watch can see
  // or change it (the backend enforces the same rule).
  const personWatch = (user?.watch_unit || profile?.watch || "").toLowerCase();
  const myWatch = (currentUser?.watch_unit || "").toLowerCase();
  // An admin with no watch of their own sees and manages every watch's
  // (never their own); an admin who is a watch's WC/CC gets their own watch,
  // like any WC/CC (John, 22 Nov 2026).
  const adminOfAll = currentUser?.is_admin === true && !(isManager && !!myWatch);
  const isLineManager = !isViewingOwnProfile && (adminOfAll || (isManager && !!myWatch && myWatch === personWatch));
  const canSeeSickness = isViewingOwnProfile || isLineManager;
  // TOIL and shift adjustments: the person, or a WC/CC.
  const canSeeHours = isViewingOwnProfile || isManager;

  const absencesQ = useQuery({
    queryKey: ["absences", userId],
    // The Absences tab reads the same list, so ask for as many as it does.
    queryFn: async () => backend.absence.list({ user_id: userId, limit: 200 }),
    enabled: !!userId,
  });

  const notesQ = useQuery({
    queryKey: ["notes", profile?.id],
    queryFn: async () => backend.note.list({ profile_id: profile!.id }),
    enabled: !!profile?.id && isManager,
  });
  const notes = notesQ.data?.notes || [];

  const skillsQ = useQuery({
    queryKey: ["skill-renewals", profile?.id],
    queryFn: async () => backend.skill.list({ profile_id: profile!.id }),
    enabled: !!profile?.id,
  });
  const skills = (skillsQ.data?.skills ?? []) as unknown as SkillLite[];

  const year = new Date().getFullYear();
  const toilQ = useQuery({
    queryKey: ["toil-balance", userId, year],
    queryFn: () => backend.toil.balance({ user_id: userId!, year }),
    enabled: !!userId && canSeeHours,
  });
  const h4hQ = useQuery({
    queryKey: ["h4h-ledger", userId],
    queryFn: () => backend.h4h.list({ user_id: userId!, status: "pending" }),
    enabled: !!userId,
  });

  // Previous / next person on the same watch, so a WC can work down the watch.
  const { data: peopleData } = useQuery({
    queryKey: ["people", "active"],
    queryFn: () => backend.profile.listWithUsers({ limit: 500, status: "active" }),
    enabled: isManager && !!personWatch,
    staleTime: 60_000,
  });
  const watchmates = useMemo(
    () =>
      (peopleData?.people ?? [])
        .filter((p) => (p.user.watch_unit || p.profile?.watch || "").toLowerCase() === personWatch)
        .sort((a, b) => a.user.name.localeCompare(b.user.name)),
    [peopleData, personWatch]
  );
  const myIndex = watchmates.findIndex((p) => p.user.id === userId);

  const updateProfileMutation = useMutation({
    // Whose it is goes with it: it may come back after you've moved on to someone else.
    mutationFn: async ({ whose, data, account }: { whose: { userId: string; profileId: number }; data: UpdateProfileRequest; account: { name?: string; email?: string } }) => {
      if (Object.keys(account).length > 0) await backend.user.update(whose.userId, { updates: account });
      if (Object.keys(data).length > 0) await backend.profile.update(whose.profileId, data as any);
    },
    onSuccess: async (_, { whose }) => {
      queryClient.invalidateQueries({ queryKey: ["user", whose.userId] });
      queryClient.invalidateQueries({ queryKey: ["profile", whose.userId] });
      queryClient.invalidateQueries({ queryKey: ["skill-renewals"] });
      queryClient.invalidateQueries({ queryKey: ["people"] });
      queryClient.invalidateQueries({ queryKey: ["profile-history"] });
      refreshCalendar(queryClient); // a skill taken off here takes its reminder with it
      toast({ title: "Saved" });
      if (whose.userId !== userId) return;
      setEditing(null);
      setEditedProfile({});
      setEditedUser({});
    },
    onError: (error: any) => {
      toast({
        title: "Couldn't save",
        description: error?.message || (error?.details ? JSON.stringify(error.details) : "Check your connection and try again."),
        variant: "destructive",
      });
    },
  });

  const handleSaveProfile = () => {
    const profileUpdates: UpdateProfileRequest = {};
    if (editedProfile.service_number !== undefined) profileUpdates.service_number = editedProfile.service_number;
    if (editedProfile.station !== undefined) profileUpdates.station = editedProfile.station;
    if (editedProfile.rank !== undefined) profileUpdates.rank = editedProfile.rank;
    if (editedProfile.phone !== undefined) profileUpdates.phone = editedProfile.phone;
    if (editedProfile.emergency_contact_name !== undefined) profileUpdates.emergency_contact_name = editedProfile.emergency_contact_name;
    if (editedProfile.emergency_contact_phone !== undefined) profileUpdates.emergency_contact_phone = editedProfile.emergency_contact_phone;
    if (editedProfile.driver !== undefined) profileUpdates.driver = editedProfile.driver;
    if (editedProfile.driverPathway !== undefined) profileUpdates.driverPathway = editedProfile.driverPathway;
    if (editedProfile.prps !== undefined) profileUpdates.prps = editedProfile.prps;
    if (editedProfile.ba !== undefined) profileUpdates.ba = editedProfile.ba;
    if (editedProfile.oic !== undefined) profileUpdates.oic = editedProfile.oic;
    if (editedProfile.mass_decon !== undefined) profileUpdates.mass_decon = editedProfile.mass_decon;
    if (editedProfile.hooklift_operator !== undefined) profileUpdates.hooklift_operator = editedProfile.hooklift_operator;
    if (editedProfile.watch !== undefined) profileUpdates.watch = ((editedProfile.watch as string) === "_none" ? "" : editedProfile.watch) as any;
    if (editedProfile.hire_date !== undefined) profileUpdates.hire_date = editedProfile.hire_date;

    const account: { name?: string; email?: string } = {};
    if (editedUser.name !== undefined && editedUser.name.trim() !== user?.name) account.name = editedUser.name.trim();
    if (editedUser.email !== undefined && editedUser.email.trim().toLowerCase() !== user?.email?.toLowerCase()) account.email = editedUser.email.trim().toLowerCase();
    if (account.name === "") {
      toast({ title: "A name can't be blank", variant: "destructive" });
      return;
    }

    if (Object.keys(profileUpdates).length === 0 && Object.keys(account).length === 0) {
      setEditing(null);
      return;
    }
    if (!profile || !userId) return;
    updateProfileMutation.mutate({ whose: { userId, profileId: profile.id }, data: profileUpdates, account });
  };

  const startEdit = (s: Section) => {
    setEditedProfile({});
    setEditedUser({});
    setEditing(s);
  };
  const cancelEdit = () => {
    setEditing(null);
    setEditedProfile({});
    setEditedUser({});
  };

  const getDisplayValue = <K extends keyof FirefighterProfile>(key: K): FirefighterProfile[K] => {
    return (editedProfile[key] !== undefined ? editedProfile[key] : profile?.[key]) as FirefighterProfile[K];
  };
  const set = (patch: Partial<FirefighterProfile>) => setEditedProfile((e) => ({ ...e, ...patch }));

  const canEditField = (fieldName: string): boolean => {
    // The admin can change everything on anyone's profile (John, Dec 2026);
    // an email is theirs alone to change — it's what people sign in with.
    if (isAdmin) return true;
    if (fieldName === "email") return false;
    if (userRole === "WC") return true;
    if (userRole === "CC") return !["service_number", "station", "watch", "rank", "name", "hire_date"].includes(fieldName);
    if (userRole === "FF" && isViewingOwnProfile) {
      return ["phone", "emergency_contact_name", "emergency_contact_phone"].includes(fieldName);
    }
    return false;
  };

  // ── Tabs (kept in the URL so a link or the back button lands on the same one) ──
  const tabs: { key: TabKey; label: string; count?: number }[] = [
    { key: "overview", label: "Overview" },
    { key: "skills", label: "Skills", count: skills.length || undefined },
    ...(isManager ? [{ key: "notes" as const, label: "Notes & 1:1s", count: notes.length || undefined }] : []),
    ...(canSeeSickness ? [{ key: "absences" as const, label: "Absences" }] : []),
    { key: "hours", label: "Hours" },
    ...(isManager ? [{ key: "history" as const, label: "History" }] : []),
  ];
  const requested = searchParams.get("tab") as TabKey | null;
  const tab: TabKey = tabs.some((t) => t.key === requested) ? requested! : "overview";
  // (Also depends on the profile having loaded: the row isn't there before.)
  const openTab = (t: TabKey) => {
    const next = new URLSearchParams(searchParams);
    if (t === "overview") next.delete("tab");
    else next.set("tab", t);
    setSearchParams(next, { replace: true });
  };

  if (nobody || didntLoad(userQ) || (didntLoad(profileQ) && !noRecord)) {
    return (
      <div className="flex flex-col gap-4">
        {!isViewingOwnProfile && <AllPeople className="self-start" />}
        {nobody
          ? <EmptyState icon={UserX} title="There's nobody here" description="They may have been taken off the hub." />
          : <DidntLoad what={isViewingOwnProfile ? "Your profile" : "This person's page"} of={[userQ, profileQ]} variant="card" />}
      </div>
    );
  }
  if (!user || (!profile && !noRecord)) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-48 w-full rounded-2xl" />
        <div className="grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-64 w-full rounded-2xl lg:col-span-2" />
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
      </div>
    );
  }

  // ── The header's flags and facts ────────────────────────────────────────────
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const absences = absencesQ.data?.absences ?? [];
  const offSick = canSeeSickness
    ? absences.find((a) => a.type === "sickness" && a.status !== "rejected" && !a.returned_to_work_at && new Date(a.start_date) <= today)
    : undefined;
  const onLeave = absences.find(
    (a) => a.type !== "sickness" && a.status === "approved" && new Date(a.start_date) <= today && new Date(a.end_date) >= new Date(today.toDateString())
  );
  const flags: ProfileFlag[] = [
    ...(user && (!user.is_active || user.has_password === false) ? [{ key: "signup", label: "Not signed up yet" }] : []),
    ...(user?.left_at ? [{ key: "left", label: `Left the station ${dayMonth(user.left_at)}` }] : []),
    ...(offSick ? [{ key: "sick", label: `Off sick since ${dayMonth(offSick.start_date)}`, tone: "warning" as const }] : []),
    ...(onLeave ? [{ key: "leave", label: `On leave until ${dayMonth(onLeave.end_date)}` }] : []),
    ...(didntLoad(absencesQ) ? [{ key: "absences", label: "Absences didn't load" }] : []),
  ];

  const held = {
    oic: !!getDisplayValue("oic"),
    ba: !!getDisplayValue("ba"),
    prps: !!getDisplayValue("prps"),
    mass_decon: !!getDisplayValue("mass_decon"),
    hooklift_operator: !!getDisplayValue("hooklift_operator"),
  } as Record<QualificationKey, boolean>;
  // Driving follows the saved pathway (the server sets the ticks from it).
  const driving = { lgv: !!profile?.driver?.lgv, erd: !!profile?.driver?.erd };
  const drivingName = drivingShort({ driver_lgv: driving.lgv, driver_erd: driving.erd });
  const heldNames = [...QUALIFICATIONS.filter((q) => held[q.key]).map((q) => q.short), ...(drivingName ? [drivingName] : [])];
  const expired = skills.filter((s) => s.status === "expired").length;
  const dueSoon = skills.filter((s) => s.status === "warning").length;
  const toil = toilQ.data?.balances?.[0];
  const owedToThem = h4hQ.data?.owed_to_me?.length ?? 0;
  const theyOwe = h4hQ.data?.i_owe?.length ?? 0;
  const lastNote = notes.reduce<string | null>((latest, n) => {
    const at = String(n.created_at);
    return !latest || new Date(at) > new Date(latest) ? at : latest;
  }, null);

  /** Said in a figure's place until it's in. */
  const notYet = (q: Asked) => (q.data ? null : { ...(didntLoad(q) ? { value: "—", sub: "didn't load" } : { value: "…", sub: "" }), tone: "neutral" as const });
  const facts: ProfileFact[] = [
    {
      key: "quals",
      label: "Qualifications",
      value: `${heldNames.length} of ${QUALIFICATIONS.length + 1}`,
      sub: heldNames.length > QUALIFICATIONS.length ? "all held" : heldNames.join(", ") || "none held",
      onClick: () => openTab("overview"),
    },
    {
      key: "skills",
      label: "Skills",
      value: expired ? `${expired} expired` : dueSoon ? `${dueSoon} due soon` : String(skills.length),
      sub: expired || dueSoon ? `of ${skills.length} skills` : skills.length ? "all in date" : "none recorded",
      tone: expired ? "critical" : dueSoon ? "warning" : "neutral",
      ...notYet(skillsQ),
      onClick: () => openTab("skills"),
    },
    ...(canSeeSickness && profile
      ? [{
          key: "sickness",
          label: "Sickness, 6 months",
          value: `${profile.rolling_sick_days} day${profile.rolling_sick_days === 1 ? "" : "s"}`,
          sub: profile.trigger_stage === "Hit"
            ? "Absence triggers reached"
            : `${profile.rolling_sick_episodes} absence${profile.rolling_sick_episodes === 1 ? "" : "s"}`,
          tone: (profile.trigger_stage === "Hit" ? "warning" : "neutral") as ProfileFact["tone"],
          onClick: () => openTab("absences"),
        }]
      : []),
    ...(canSeeHours
      ? [{
          key: "toil",
          label: "TOIL",
          value: hoursShort(toil?.balance),
          sub: toil?.pending_earned ? `${hoursShort(toil.pending_earned)} awaiting approval` : (toil?.balance ?? 0) < 0 ? "hours to be added" : "available",
          tone: ((toil?.balance ?? 0) < 0 ? "warning" : "neutral") as ProfileFact["tone"],
          ...notYet(toilQ),
          onClick: () => { setHoursView("toil"); openTab("hours"); },
        }]
      : []),
    {
      key: "h4h",
      label: "H4H",
      value: !owedToThem && !theyOwe ? "Square" : theyOwe ? `Owes ${theyOwe}` : `Owed ${owedToThem}`,
      sub: !owedToThem && !theyOwe ? "nothing outstanding"
        : theyOwe && owedToThem ? `and is owed ${owedToThem}`
        : `${theyOwe + owedToThem === 1 ? "shift" : "shifts"} to ${theyOwe ? "pay" : "get"} back`,
      ...notYet(h4hQ),
      onClick: () => { setHoursView("h4h"); openTab("hours"); },
    },
    ...(isManager
      ? [{
          key: "oneone",
          label: "Last 1:1",
          value: lastNote ? dayMonth(lastNote) : "None yet",
          sub: lastNote ? `${sinceLabel(lastNote)}, in your notes` : "only you see your notes",
          ...notYet(notesQ),
          onClick: () => openTab("notes"),
        }]
      : []),
  ];

  // Rank, watch and station are the WC's to change (a CC can't) — put it in
  // the menu as well as the Details card, where it's easy to miss on a phone.
  const canMove = userRole === "WC" && !!profile;
  const adminActions = isAdmin && !!user && !isViewingOwnProfile;
  /** From the "…" menu: opens the card to change, and brings it into view. */
  const editCard = async (s: "details" | "contact") => {
    if (editing !== s) {
      if (!(await mayLeave())) return;
      startEdit(s);
    }
    openTab("overview");
    setTimeout(() => document.getElementById(`profile-${s}`)?.scrollIntoView({ behavior: glide(), block: "start" }), 60);
  };

  // Reset and invite links: the admin, or a manager senior to them on their
  // watch — "Forgot password?" asks them (lib/resetRights, Dec 2026).
  const canSendLink = !!user && !!currentUser && mayIssueResetLink(
    { id: currentUser.id, role: userRole, isAdmin: currentUser.is_admin === true, watch: currentUser.watch_unit },
    { id: user.id, role: user.role, isAdmin: user.is_admin === true, watch: user.watch_unit || profile?.watch },
  );
  const sendInvite = async () => {
    if (!user) return;
    try {
      const result = await backend.admin.getInviteLink({ email: user.email, frontend_url: window.location.origin });
      if (result.already_active) {
        toast({ variant: "info", title: "Already registered", description: `${result.user_name} has already set up their account and can sign in normally.` });
        return;
      }
      setLink({ kind: "invite", userId: user.id, url: result.invite_link });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    } catch (error: any) {
      toast({ title: "Couldn't create an invite link", description: error?.message || "Please try again.", variant: "destructive" });
    }
  };
  const sendReset = async () => {
    if (!user) return;
    try {
      const result = await backend.admin.getPasswordResetLink({ user_id: user.id, frontend_url: window.location.origin });
      setLink({ kind: "reset", userId: user.id, url: result.reset_link });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    } catch (error: any) {
      toast({ title: "Couldn't create a reset link", description: error?.message || "Please try again.", variant: "destructive" });
    }
  };
  const sendLink = () => (user?.has_password ? sendReset() : sendInvite());
  // Opened from the bell: "… can't sign in" (?reset=1).
  const resetAsked = searchParams.get("reset") === "1" && !!user && !isViewingOwnProfile;
  const dismissReset = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("reset");
    setSearchParams(next, { replace: true });
  };

  const adminMenu = user && (canMove || adminActions || canSendLink) ? (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {/* On a phone it sits in the card's corner, so it goes without its box. */}
        <Button variant="outline" size="icon-lg" aria-label="More actions" className="rounded-xl max-md:border-transparent max-md:bg-transparent max-md:shadow-none max-md:dark:bg-transparent"><MoreHorizontal /></Button>
      </DropdownMenuTrigger>
      {/* A menu keeps hold of the keyboard until it has gone, so the card opens then. */}
      <DropdownMenuContent align="end" onCloseAutoFocus={() => { const s = toChange.current; toChange.current = null; if (s) void editCard(s); }}>
        {(canMove || adminActions) && (
          <DropdownMenuItem onSelect={() => { toChange.current = "details"; }}>
            <Pencil /> {adminActions ? "Change name, rank, watch or station" : "Change rank, watch or station"}
          </DropdownMenuItem>
        )}
        {adminActions && (
          <DropdownMenuItem onSelect={() => { toChange.current = "contact"; }}>
            <AtSign /> Change email or phone
          </DropdownMenuItem>
        )}
        {adminActions && (user.left_at ? (
          <DropdownMenuItem
            onSelect={async () => {
              try {
                await backend.admin.reactivateUser(user.id);
                queryClient.invalidateQueries({ queryKey: ["user", userId] });
                queryClient.invalidateQueries({ queryKey: ["people"] });
                toast({ title: `${user.name} is back at the station` });
              } catch (error: any) {
                toast({ title: "That didn't save", description: error?.message || "Please try again.", variant: "destructive" });
              }
            }}
          >
            <UserCheck /> Back at the station
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onSelect={() => setShowLeaving(true)}>
            <UserX /> Has left the station…
          </DropdownMenuItem>
        ))}
        {!canSendLink || user.left_at ? null : !user.has_password ? (
          <DropdownMenuItem onSelect={sendInvite}>
            <Send /> Send invite link
          </DropdownMenuItem>
        ) : (
          // Forgotten password — a one-time link; they choose the new
          // password themselves (whoever sends it never sees it).
          <DropdownMenuItem onSelect={sendReset}>
            <KeyRound /> Send password reset link
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  ) : null;

  const sectionProps = (s: Section, editable: boolean) => ({
    editable: editable && !editing,
    editing: editing === s,
    saving: updateProfileMutation.isPending,
    onEdit: () => startEdit(s),
    onCancel: cancelEdit,
    onSave: handleSaveProfile,
  });

  /** A line in a section, or its box while the section is being changed (a lock if this isn't theirs to change). */
  const line = (s: Section, field: string, label: string, says: ReactNode, box: ReactNode, hint?: ReactNode) =>
    editing !== s ? <DetailLine label={label}>{says}</DetailLine>
      : canEditField(field) ? <Field label={label} hint={hint}>{box}</Field>
      : (
        <DetailLine label={label}>
          <span className="inline-flex items-center gap-1.5 text-muted-foreground" title="Only a WC can change this">{says} <Lock className="h-3 w-3" aria-label="Only a WC can change this" /></span>
        </DetailLine>
      );

  const pathway = getDisplayValue("driverPathway");
  const watchValue = (getDisplayValue("watch") as string) || user?.watch_unit || "";
  const hoursOptions = [
    ...(canSeeHours ? [{ key: "toil" as const, label: "TOIL" }] : []),
    { key: "h4h" as const, label: "H4H" },
    ...(canSeeHours ? [{ key: "adjustments" as const, label: "Shift adjustments" }] : []),
  ];
  const hoursActive = hoursOptions.find((o) => o.key === hoursView)?.key ?? hoursOptions[0].key;

  const nextOn = (by: number) => `/people/${watchmates[(myIndex + by + watchmates.length) % watchmates.length].user.id}${tab !== "overview" ? `?tab=${tab}` : ""}`;

  return (
    <div className="flex flex-col gap-4">
      {myIndex >= 0 && watchmates.length > 1 && (
        <nav aria-label="People on this watch" className="-mb-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <AllPeople onClick={(e) => askFirst(e, "/people")} />
          <span className="flex items-center gap-1">
            <Link
              to={nextOn(-1)}
              onClick={(e) => askFirst(e, nextOn(-1))}
              aria-label="Previous person on the watch"
              className="grid h-7 w-7 place-items-center rounded-lg hover:bg-muted hover:text-foreground pointer-coarse:h-10 pointer-coarse:w-10"
            >
              <ChevronLeft className="h-4 w-4" />
            </Link>
            <span className="tabular-nums">{myIndex + 1} of {watchmates.length}, {user?.watch_unit || profile?.watch} Watch</span>
            <Link
              to={nextOn(1)}
              onClick={(e) => askFirst(e, nextOn(1))}
              aria-label="Next person on the watch"
              className="grid h-7 w-7 place-items-center rounded-lg hover:bg-muted hover:text-foreground pointer-coarse:h-10 pointer-coarse:w-10"
            >
              <ChevronRight className="h-4 w-4" />
            </Link>
          </span>
        </nav>
      )}

      {resetAsked && (
        <section aria-label="Password reset asked for" className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-foreground">
          <KeyRound className="h-5 w-5 shrink-0" />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-semibold">{user!.name.split(" ")[0]} {user!.has_password ? "can't sign in and has asked for a reset link" : "has asked for their invite link"}</p>
            <p className="text-xs opacity-80">
              {canSendLink
                ? `Make the link, then send it to them yourself (WhatsApp or text). Their email on the hub is ${user!.email}: check it's right.`
                : "Only the admin, or a manager senior to them on their watch, can make their link."}
            </p>
          </div>
          <div className="flex gap-2">
            {canSendLink && (
              <Button size="sm" onClick={async () => { await sendLink(); dismissReset(); }}>
                {user!.has_password ? "Make reset link" : "Make invite link"}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={dismissReset}>Not now</Button>
          </div>
        </section>
      )}

      <ProfileHero
        name={user?.name ?? ""}
        rank={profile?.rank}
        watch={user?.watch_unit || profile?.watch}
        station={profile?.station}
        serviceNumber={profile?.service_number}
        phone={profile?.phone}
        email={user?.email}
        flags={flags}
        facts={facts}
        // On a phone they'd push every other tab's contents a screen down.
        factsOnPhone={tab === "overview"}
        menu={adminMenu}
        own={isViewingOwnProfile}
      />

      {/* ── Tabs ─────────────────────────────────────────────────────────── */}
      <PageTabs label={`${user?.name ?? "Profile"}'s record`} value={tab} onChange={openTab} tabs={tabs} ready={`${skills.length}-${notes.length}`} />

      {/* ── Overview ─────────────────────────────────────────────────────── */}
      {tab === "overview" && profile && (
        <div className="grid items-start gap-4 lg:grid-cols-3">
          <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
            <ProfileSection
              title="Qualifications & skills"
              description="The crewing board's warnings use the qualifications."
              {...sectionProps("quals", canEdit && canEditField("qualifications"))}
            >
              <QualificationsPanel
                held={held}
                driving={driving}
                skills={skills}
                asked={skillsQ}
                editing={editing === "quals"}
                onToggle={(key) => set({ [key]: !held[key] } as Partial<FirefighterProfile>)}
                onOpenSkills={() => openTab("skills")}
              />
            </ProfileSection>

            <ProfileSection
              title="Driver pathway"
              description="Where they are on LGV and ERD. This sets their LGV and Driver qualifications."
              {...sectionProps("driver", canEdit && canEditField("driverPathway"))}
            >
              <DriverPathway
                status={pathway?.status}
                lgvPassedDate={pathway?.lgvPassedDate as string | undefined}
                erdPassedDate={pathway?.erdPassedDate as string | undefined}
                editing={editing === "driver"}
                onPick={(status: DriverPathwayStatus) => set({ driverPathway: { status, lgvPassedDate: pathway?.lgvPassedDate, erdPassedDate: pathway?.erdPassedDate } })}
                onDate={(d) => set({ driverPathway: { status: pathway?.status ?? "passed_LGV", lgvPassedDate: d, erdPassedDate: pathway?.erdPassedDate } })}
                onErdDate={(d) => set({ driverPathway: { status: "passed", lgvPassedDate: pathway?.lgvPassedDate, erdPassedDate: d } })}
              />
            </ProfileSection>
          </div>

          <div className="flex flex-col gap-4">
            <ProfileSection id="profile-details" title="Details" {...sectionProps("details", canEdit && ["name", "rank", "station", "watch", "service_number", "hire_date"].some(canEditField))}>
              {editing === "details" && canEditField("name") && (
                <Field label="Name"><Input autoComplete="off" value={editedUser.name ?? user?.name ?? ""} onChange={(e) => setEditedUser((u) => ({ ...u, name: e.target.value }))} /></Field>
              )}
              {line("details", "rank", "Rank", profile.rank || "—", (
                <Pick
                  value={getDisplayValue("rank") || ""}
                  onPick={(rank) => set({ rank })}
                  hint="Choose a rank"
                  options={[
                    ...RANKS.map((r) => ({ value: r, label: r })),
                    // Admin: only an admin can give it (or it's what they already are).
                    ...(isAdmin || getDisplayValue("rank") === ADMIN_RANK ? [{ value: ADMIN_RANK, label: "Admin (not on a watch)" }] : []),
                  ]}
                />
              ))}
              {line("details", "watch", "Watch", watchValue ? `${watchValue} Watch` : "—", (
                <Pick
                  value={watchValue || "_none"}
                  onPick={(watch) => set({ watch: watch as any })}
                  options={[{ value: "_none", label: "No watch" }, ...WATCHES.map((w) => ({ value: w, label: w }))]}
                />
              ))}
              {line("details", "station", "Station", profile.station || "—", (
                <Pick value={getDisplayValue("station") || ""} onPick={(station) => set({ station })} hint="Choose a station or area" options={STATION_OPTIONS} />
              ))}
              {getDisplayValue("rank") === ADMIN_RANK && (
                <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
                  An admin account: it can see and change every watch, but it isn't crew, so it's off the crewing boards, the rotas and the staffing count.
                </p>
              )}
              {/* This hub is Springburn's: someone at another station keeps their record but isn't on a watch here. */}
              {(() => {
                const station = ((getDisplayValue("station") as string) || "").trim();
                if (!station || station === HOME_STATION) return null;
                return (
                  <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
                    At another station, so not on a {HOME_STATION.replace(/^\S+\s/, "")} watch: off the crewing boards, the rotas and the staffing count. Their record is kept.
                  </p>
                );
              })()}
              {line("details", "service_number", "Service number", <span className="font-mono">{profile.service_number || "—"}</span>, (
                <Input autoComplete="off" className="font-mono" value={getDisplayValue("service_number") || ""} onChange={(e) => set({ service_number: e.target.value })} />
              ))}
              {(profile.hire_date || (editing === "details" && canEditField("hire_date"))) && line("details", "hire_date", "Started", shortDate(profile.hire_date), (
                <Input
                  type="date"
                  value={(() => { const v = getDisplayValue("hire_date") as unknown; return v ? String(v instanceof Date ? v.toISOString() : v).slice(0, 10) : ""; })()}
                  onChange={(e) => set({ hire_date: (e.target.value || null) as any })}
                />
              ))}
            </ProfileSection>

            <ProfileSection
              title="Contact"
              id="profile-contact"
              {...sectionProps("contact", (canEdit || isViewingOwnProfile) && ["phone", "email", "emergency_contact_name", "emergency_contact_phone"].some(canEditField))}
            >
              {line("contact", "phone", "Phone", profile.phone ? <a href={`tel:${profile.phone.replace(/[^\d+]/g, "")}`} className="tap font-mono hover:underline">{profile.phone}</a> : "—", (
                <Input autoComplete="off" className="font-mono" type="tel" inputMode="tel" value={getDisplayValue("phone") || ""} onChange={(e) => set({ phone: e.target.value })} />
              ))}
              {editing === "contact" && canEditField("email") ? (
                <Field
                  label="Email"
                  hint={editedUser.email !== undefined && editedUser.email.trim().toLowerCase() !== (user?.email ?? "").toLowerCase() && "They'll sign in with this from now on, on every device."}
                >
                  <Input type="email" autoComplete="off" value={editedUser.email ?? user?.email ?? ""} onChange={(e) => setEditedUser((u) => ({ ...u, email: e.target.value }))} />
                  <EmailTypoHint email={editedUser.email ?? user?.email ?? ""} onUse={(email) => setEditedUser((u) => ({ ...u, email }))} />
                </Field>
              ) : (
              <DetailLine label="Email">
                {user?.email ? (
                  <span className="inline-flex max-w-full items-center gap-1">
                    <a href={`mailto:${user.email}`} className="tap min-w-0 hover:underline">{user.email}</a>
                    <button
                      type="button"
                      aria-label="Copy email"
                      onClick={() => navigator.clipboard.writeText(user.email).then(
                        () => toast({ title: "Email copied" }),
                        () => toast({ title: "It wouldn't copy", description: "Press and hold the address to copy it.", variant: "destructive" }),
                      )}
                      className="tap grid h-6 w-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                  </span>
                ) : "—"}
              </DetailLine>
              )}
              {line("contact", "emergency_contact_name", "Emergency contact", profile.emergency_contact_name || "—", (
                <Input autoComplete="off" placeholder="Name" value={getDisplayValue("emergency_contact_name") || ""} onChange={(e) => set({ emergency_contact_name: e.target.value })} />
              ))}
              {line("contact", "emergency_contact_phone", "Their number", profile.emergency_contact_phone ? <a href={`tel:${profile.emergency_contact_phone.replace(/[^\d+]/g, "")}`} className="tap font-mono hover:underline">{profile.emergency_contact_phone}</a> : "—", (
                <Input autoComplete="off" className="font-mono" type="tel" inputMode="tel" value={getDisplayValue("emergency_contact_phone") || ""} onChange={(e) => set({ emergency_contact_phone: e.target.value })} />
              ))}
            </ProfileSection>
          </div>
        </div>
      )}

      {/* ── Skills ───────────────────────────────────────────────────────── */}
      {tab === "skills" && profile && <SkillsTab key={userId} profileId={profile.id} whose={{ own: isViewingOwnProfile, wc: user?.role === "WC" }} />}

      {/* ── Notes & 1:1s (WC/CC; each note is private to whoever wrote it) ── */}
      {tab === "notes" && isManager && profile && (
        // Keyed by person, so nothing half done goes with you to the next one.
        <ProfileNotes
          key={profile.id}
          profileId={profile.id}
          firstName={user?.name?.split(" ")[0] ?? "them"}
          notes={notesQ.data?.notes}
          asked={notesQ}
          canWrite={canEdit}
        />
      )}

      {/* ── Absences (the person, and the WC/CC on their watch) ───────────── */}
      {tab === "absences" && canSeeSickness && userId && (
        <div className="flex flex-col gap-4">
          <AbsenceHistorySection key={userId} userId={userId} canManage={isLineManager} watch={user?.watch_unit || profile?.watch || undefined} />
        </div>
      )}

      {/* ── Hours: TOIL, H4H and shift adjustments ───────────────────────── */}
      {tab === "hours" && userId && (
        <div className="flex flex-col gap-4">
          {hoursOptions.length > 1 && (
            <div role="tablist" aria-label="Hours" className="grid w-full max-w-md rounded-xl bg-track p-1" style={{ gridTemplateColumns: `repeat(${hoursOptions.length}, minmax(0, 1fr))` }}>
              {hoursOptions.map((o) => (
                <button
                  key={o.key}
                  type="button"
                  role="tab"
                  aria-selected={hoursActive === o.key}
                  onClick={() => setHoursView(o.key)}
                  className={cn(
                    "h-8 rounded-lg text-xs font-medium transition-colors pointer-coarse:h-10",
                    hoursActive === o.key ? "bg-raised font-semibold text-foreground shadow-raised" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {o.label}
                </button>
              ))}
            </div>
          )}
          {hoursActive === "toil" && <ProfileToilSection key={userId} profileUserId={userId} profileName={user?.name} />}
          {hoursActive === "h4h" && (
            <H4HLedgerSection key={userId} userId={userId} canSettle={isViewingOwnProfile} />
          )}
          {hoursActive === "adjustments" && <ProfileShiftAdjustmentsSection key={userId} profileUserId={userId} />}
        </div>
      )}

      {/* ── History (WC/CC) ──────────────────────────────────────────────── */}
      {tab === "history" && isManager && profile && <RecordHistory profileId={profile.id} />}

      <Dialog open={!!link && link.userId === userId} onOpenChange={(open) => !open && setLink(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{linkShown?.kind === "reset" ? "New password for" : "Invite"} {user?.name}</DialogTitle>
            <DialogDescription>
              {linkShown?.kind === "reset"
                ? "Send this link to them only. They choose a new password and sign in. It works once, for 24 hours, and their old password keeps working until they've changed it."
                : "Send this link to them only. They choose a password and sign in. It works once, for 14 days, and any link you made before has stopped working."}
            </DialogDescription>
          </DialogHeader>
          <CopyLink link={linkShown?.url ?? ""} label={linkShown?.kind === "reset" ? "Reset link" : "Invite link"} />
          <DialogFooter><Button variant="outline" onClick={() => setLink(null)}>Done</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {user && showLeaving && (
        <OffboardingWizard
          user={user as any}
          open={showLeaving}
          onClose={() => setShowLeaving(false)}
          onComplete={() => {
            setShowLeaving(false);
            queryClient.invalidateQueries({ queryKey: ["user", userId] });
            queryClient.invalidateQueries({ queryKey: ["people"] });
            queryClient.invalidateQueries({ queryKey: ["crewing-roster"] });
          }}
        />
      )}
    </div>
  );
}

/** The way back to the list. */
function AllPeople({ onClick, className }: { onClick?: (e: MouseEvent<HTMLAnchorElement>) => void; className?: string }) {
  return (
    <Link to="/people" onClick={onClick} className={cn("tap -ml-1 inline-flex items-center gap-0.5 rounded-md pr-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground", className)}>
      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      All people
    </Link>
  );
}
