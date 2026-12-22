import { Link, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useBackend } from "@/lib/rbac";
import { ADMIN_RANK, HOME_STATION, STATION_OPTIONS } from "@/lib/constants";
import type { FirefighterProfile, UpdateProfileRequest, DriverPathwayStatus } from "~backend/profile/types";
import SkillsTab from "@/components/SkillsTab";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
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
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";
import { useCanEditProfiles, useIsAdmin, useIsWC, useUserRole } from "@/lib/rbac";
import { useAuth } from "@/App";
import { cn } from "@/lib/utils";
import H4HLedgerSection from "@/components/H4HLedgerSection";
import { ProfileToilSection } from "@/components/ProfileToilSection";
import { ProfileShiftAdjustmentsSection } from "@/components/ProfileShiftAdjustmentsSection";
import { AbsenceHistorySection } from "@/components/AbsenceHistorySection";
import { ProfileHero, type ProfileFact, type ProfileFlag } from "@/components/profile/ProfileHero";
import { ProfileSection, Field } from "@/components/profile/ProfileSection";
import { QualificationsPanel, type SkillLite } from "@/components/profile/QualificationsPanel";
import { DriverPathway } from "@/components/profile/DriverPathway";
import { RecordHistory } from "@/components/profile/RecordHistory";
import { OffboardingWizard } from "@/components/OffboardingWizard";
import { ProfileNotes } from "@/components/profile/ProfileNotes";
import { QUALIFICATIONS, drivingShort, type QualificationKey } from "@/lib/qualifications";
import { useActiveTabInView } from "@/lib/useActiveTabInView";
import { toilNumber } from "@/lib/toil";
import EmailTypoHint from "@/components/EmailTypoHint";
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
const selectCls = "h-9 w-full max-w-[220px] rounded-lg border border-border bg-background px-2 text-sm font-normal";
const inputCls = "h-9 w-full max-w-[220px] rounded-lg border border-border bg-background px-2 text-right text-sm font-normal";

export default function ProfileDetail() {
  const { userId: paramUserId } = useParams<{ userId: string }>();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuth();
  // If no URL param, fall back to the logged-in user's own profile
  const userId = paramUserId ?? currentUser?.id;
  const backend = useBackend();
  const canEditByRole = useCanEditProfiles();
  const isWC = useIsWC();
  const userRole = useUserRole();
  const isViewingOwnProfile = currentUser?.id === userId;
  const isManager = userRole === "WC" || userRole === "CC";
  const [editing, setEditing] = useState<Section | null>(null);
  const [editedProfile, setEditedProfile] = useState<Partial<FirefighterProfile>>({});
  // Name and email live on the account, not the profile (the admin changes them).
  const [editedUser, setEditedUser] = useState<{ name?: string; email?: string }>({});
  const [showInviteDialog, setShowInviteDialog] = useState(false);
  const [inviteLink, setInviteLink] = useState("");
  const [showResetDialog, setShowResetDialog] = useState(false);
  const [resetLink, setResetLink] = useState("");
  const [showLeaving, setShowLeaving] = useState(false);
  const [hoursView, setHoursView] = useState<"toil" | "h4h" | "adjustments" | null>(null);
  // Inviting people and sending reset links is the admin's job.
  const isAdmin = useIsAdmin();
  const canEdit = canEditByRole || isAdmin;
  const [searchParams, setSearchParams] = useSearchParams();

  const { data: user, isLoading: userLoading } = useQuery({
    queryKey: ["user", userId],
    queryFn: async () => backend.user.get(userId!),
    enabled: !!userId,
  });

  const { data: profile, isLoading: profileLoading } = useQuery({
    queryKey: ["profile", userId],
    queryFn: async () => backend.profile.getByUser(userId!),
    enabled: !!userId,
  });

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

  const { data: absencesData } = useQuery({
    queryKey: ["absences", userId],
    queryFn: async () => backend.absence.list({ user_id: userId }),
    enabled: !!userId,
  });

  const { data: notesData } = useQuery({
    queryKey: ["notes", profile?.id],
    queryFn: async () => backend.note.list({ profile_id: profile!.id }),
    enabled: !!profile?.id && isManager,
  });
  const notes = notesData?.notes || [];

  const { data: skillsData } = useQuery({
    queryKey: ["skill-renewals", profile?.id],
    queryFn: async () => backend.skill.list({ profile_id: profile!.id }),
    enabled: !!profile?.id,
  });
  const skills = (skillsData?.skills ?? []) as unknown as SkillLite[];

  const year = new Date().getFullYear();
  const { data: toilData } = useQuery({
    queryKey: ["toil-balance", userId, year],
    queryFn: () => backend.toil.balance({ user_id: userId!, year }),
    enabled: !!userId && canSeeHours,
  });
  const { data: h4hData } = useQuery({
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
    mutationFn: async ({ data, account }: { data: UpdateProfileRequest; account: { name?: string; email?: string } }) => {
      if (!profile) throw new Error("No profile found");
      if (Object.keys(account).length > 0) await backend.user.update(userId!, { updates: account });
      if (Object.keys(data).length > 0) await backend.profile.update(profile.id, data as any);
    },
    onSuccess: async () => {
      queryClient.invalidateQueries({ queryKey: ["user", userId] });
      queryClient.invalidateQueries({ queryKey: ["profile", userId] });
      queryClient.invalidateQueries({ queryKey: ["skill-renewals"] });
      queryClient.invalidateQueries({ queryKey: ["people"] });
      queryClient.invalidateQueries({ queryKey: ["profile-history"] });
      toast({ title: "Saved" });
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
    updateProfileMutation.mutate({ data: profileUpdates, account });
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
  const tabRow = useActiveTabInView(`${tab}-${userLoading || profileLoading}`);
  const openTab = (t: TabKey) => {
    const next = new URLSearchParams(searchParams);
    if (t === "overview") next.delete("tab");
    else next.set("tab", t);
    setSearchParams(next, { replace: true });
  };

  if (userLoading || profileLoading) {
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
  const absences = absencesData?.absences ?? [];
  const offSick = canSeeSickness
    ? absences.find((a) => a.type === "sickness" && a.status !== "rejected" && !a.returned_to_work_at && new Date(a.start_date) <= today)
    : undefined;
  const onLeave = absences.find(
    (a) => a.type !== "sickness" && a.status === "approved" && new Date(a.start_date) <= today && new Date(a.end_date) >= new Date(today.toDateString())
  );
  const flags: ProfileFlag[] = [
    ...(user && (!user.is_active || user.has_password === false) ? [{ key: "signup", label: "Not signed up yet", tone: "warning" as const }] : []),
    ...(user?.left_at ? [{ key: "left", label: `Left the station ${dayMonth(user.left_at)}` }] : []),
    ...(offSick ? [{ key: "sick", label: `Off sick since ${dayMonth(offSick.start_date)}`, tone: "warning" as const }] : []),
    ...(onLeave ? [{ key: "leave", label: `On leave until ${dayMonth(onLeave.end_date)}` }] : []),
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
  const toil = toilData?.balances?.[0];
  const owedToThem = h4hData?.owed_to_me?.length ?? 0;
  const theyOwe = h4hData?.i_owe?.length ?? 0;
  const lastNote = notes.reduce<string | null>((latest, n) => {
    const at = String(n.created_at);
    return !latest || new Date(at) > new Date(latest) ? at : latest;
  }, null);
  const daysSince = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);

  const facts: ProfileFact[] = [
    {
      key: "quals",
      label: "Qualifications",
      value: `${heldNames.length} of ${QUALIFICATIONS.length + 1}`,
      sub: heldNames.join(" · ") || "None held",
      onClick: () => openTab("overview"),
    },
    {
      key: "skills",
      label: "Skills",
      value: expired ? `${expired} expired` : dueSoon ? `${dueSoon} due soon` : String(skills.length),
      sub: expired || dueSoon ? `of ${skills.length} skills` : skills.length ? "all in date" : "none recorded",
      tone: expired ? "critical" : dueSoon ? "warning" : "neutral",
      onClick: () => openTab("skills"),
    },
    ...(canSeeSickness && profile
      ? [{
          key: "sickness",
          label: "Sickness · 6 months",
          value: `${profile.rolling_sick_days} day${profile.rolling_sick_days === 1 ? "" : "s"}`,
          sub: profile.trigger_stage === "Hit"
            ? "Absence triggers reached"
            : `${profile.rolling_sick_episodes} absence${profile.rolling_sick_episodes === 1 ? "" : "s"}`,
          tone: (profile.trigger_stage === "Hit" ? "warning" : "neutral") as ProfileFact["tone"],
          onClick: () => openTab("absences"),
        }]
      : []),
    ...(canSeeHours && toilData
      ? [{
          key: "toil",
          label: "TOIL",
          value: `${toilNumber(toil?.balance ?? 0)}h`,
          sub: toil?.pending_earned ? `${toil.pending_earned}h awaiting approval` : (toil?.balance ?? 0) < 0 ? "hours to be added" : "available",
          tone: ((toil?.balance ?? 0) < 0 ? "warning" : "neutral") as ProfileFact["tone"],
          onClick: () => { setHoursView("toil"); openTab("hours"); },
        }]
      : []),
    {
      key: "h4h",
      label: "H4H",
      value: !owedToThem && !theyOwe ? "Square" : theyOwe ? `Owes ${theyOwe}` : `Owed ${owedToThem}`,
      sub: !owedToThem && !theyOwe ? "nothing outstanding" : [theyOwe && `owes ${theyOwe}`, owedToThem && `owed ${owedToThem}`].filter(Boolean).join(" · ") + " shift(s)",
      onClick: () => { setHoursView("h4h"); openTab("hours"); },
    },
    ...(isManager
      ? [{
          key: "oneone",
          label: "Last 1:1",
          value: lastNote ? dayMonth(lastNote) : "None yet",
          sub: lastNote ? `${daysSince(lastNote)} days ago · your notes` : "your notes are private to you",
          onClick: () => openTab("notes"),
        }]
      : []),
  ];

  // Rank, watch and station are the WC's to change (a CC can't) — put it in
  // the menu as well as the Details card, where it's easy to miss on a phone.
  const canMove = userRole === "WC" && !!profile;
  const editDetails = () => {
    openTab("overview");
    startEdit("details");
    setTimeout(() => document.getElementById("profile-details")?.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
  };
  const adminActions = isAdmin && !!user && !isViewingOwnProfile;
  const editContact = () => {
    openTab("overview");
    startEdit("contact");
    setTimeout(() => document.getElementById("profile-contact")?.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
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
        toast({ title: "Already registered", description: `${result.user_name} has already set up their account and can sign in normally.` });
        return;
      }
      setInviteLink(result.invite_link);
      setShowInviteDialog(true);
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    } catch (error: any) {
      toast({ title: "Error", description: error?.message || "Failed to generate invite link", variant: "destructive" });
    }
  };
  const sendReset = async () => {
    if (!user) return;
    try {
      const result = await backend.admin.getPasswordResetLink({ user_id: user.id, frontend_url: window.location.origin });
      setResetLink(result.reset_link);
      setShowResetDialog(true);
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
        <button type="button" aria-label="More actions" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border hover:bg-muted">
          <MoreHorizontal className="h-4 w-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {(canMove || adminActions) && (
          <DropdownMenuItem onSelect={editDetails}>
            <Pencil className="mr-2 h-4 w-4" /> {adminActions ? "Change name, rank, watch or station" : "Change rank, watch or station"}
          </DropdownMenuItem>
        )}
        {adminActions && (
          <DropdownMenuItem onSelect={editContact}>
            <AtSign className="mr-2 h-4 w-4" /> Change email or phone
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
            <UserCheck className="mr-2 h-4 w-4" /> Back at the station
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onSelect={() => setShowLeaving(true)}>
            <UserX className="mr-2 h-4 w-4" /> Has left the station…
          </DropdownMenuItem>
        ))}
        {!canSendLink || user.left_at ? null : !user.has_password ? (
          <DropdownMenuItem onSelect={sendInvite}>
            <Send className="mr-2 h-4 w-4" /> Send invite link
          </DropdownMenuItem>
        ) : (
          // Forgotten password — a one-time link; they choose the new
          // password themselves (whoever sends it never sees it).
          <DropdownMenuItem onSelect={sendReset}>
            <KeyRound className="mr-2 h-4 w-4" /> Send password reset link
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

  /** A value in a section: an input while editing (if allowed), otherwise text — with a lock when they can't change it. */
  const editableValue = (s: Section, field: string, display: React.ReactNode, input: React.ReactNode) =>
    editing === s ? (canEditField(field) ? input : (
      <span className="inline-flex items-center gap-1.5 text-muted-foreground" title="Only a WC can change this">
        {display} <Lock className="h-3 w-3" />
      </span>
    )) : display;

  const pathway = getDisplayValue("driverPathway");
  const watchValue = (getDisplayValue("watch") as string) || user?.watch_unit || "";
  const hoursOptions = [
    ...(canSeeHours ? [{ key: "toil" as const, label: "TOIL" }] : []),
    { key: "h4h" as const, label: "H4H" },
    ...(canSeeHours ? [{ key: "adjustments" as const, label: "Shift adjustments" }] : []),
  ];
  const hoursActive = hoursOptions.find((o) => o.key === hoursView)?.key ?? hoursOptions[0].key;

  return (
    <div className="flex flex-col gap-4">
      {myIndex >= 0 && watchmates.length > 1 && (
        <nav aria-label="People on this watch" className="-mb-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <Link to="/people" className="tap hover:text-foreground">← All people</Link>
          <span className="flex items-center gap-1">
            <Link
              to={`/people/${watchmates[(myIndex - 1 + watchmates.length) % watchmates.length].user.id}${tab !== "overview" ? `?tab=${tab}` : ""}`}
              aria-label="Previous person on the watch"
              className="grid h-7 w-7 place-items-center rounded-lg hover:bg-muted hover:text-foreground pointer-coarse:h-10 pointer-coarse:w-10"
            >
              <ChevronLeft className="h-4 w-4" />
            </Link>
            <span className="tabular-nums">{myIndex + 1} of {watchmates.length} · {user?.watch_unit || profile?.watch} Watch</span>
            <Link
              to={`/people/${watchmates[(myIndex + 1) % watchmates.length].user.id}${tab !== "overview" ? `?tab=${tab}` : ""}`}
              aria-label="Next person on the watch"
              className="grid h-7 w-7 place-items-center rounded-lg hover:bg-muted hover:text-foreground pointer-coarse:h-10 pointer-coarse:w-10"
            >
              <ChevronRight className="h-4 w-4" />
            </Link>
          </span>
        </nav>
      )}

      {resetAsked && (
        <section aria-label="Password reset asked for" className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-300/70 bg-amber-50 px-4 py-3 text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100">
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
        menu={adminMenu}
        own={isViewingOwnProfile}
      />

      {/* ── Tabs ─────────────────────────────────────────────────────────── */}
      <div ref={tabRow} role="tablist" aria-label="Profile sections" className="-mx-4 flex gap-1 overflow-x-auto border-b border-border/70 px-4 md:mx-0 md:px-0">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => openTab(t.key)}
            className={cn(
              "-mb-px inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors",
              tab === t.key ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {t.label}
            {t.count !== undefined && (
              <span className="rounded-full bg-muted px-1.5 text-[11px] font-semibold tabular-nums text-muted-foreground">{t.count}</span>
            )}
          </button>
        ))}
      </div>

      {/* ── Overview ─────────────────────────────────────────────────────── */}
      {tab === "overview" && profile && (
        <div className="grid items-start gap-4 lg:grid-cols-3">
          <div className="flex flex-col gap-4 lg:col-span-2">
            <ProfileSection
              title="Qualifications & skills"
              description="The crewing board's warnings use the qualifications."
              {...sectionProps("quals", canEdit && canEditField("qualifications"))}
            >
              <QualificationsPanel
                held={held}
                driving={driving}
                skills={skills}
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
                <Field label="Name">
                  <input aria-label="Name" className={inputCls} value={editedUser.name ?? user?.name ?? ""} onChange={(e) => setEditedUser((u) => ({ ...u, name: e.target.value }))} />
                </Field>
              )}
              <Field label="Rank">
                {editableValue("details", "rank", profile.rank || "—", (
                  <select className={selectCls} value={getDisplayValue("rank") || ""} onChange={(e) => set({ rank: e.target.value })}>
                    <option value="" disabled>Choose a rank</option>
                    {RANKS.map((r) => <option key={r} value={r}>{r}</option>)}
                    {/* Admin: only an admin can give it (or it's what they already are). */}
                    {(isAdmin || getDisplayValue("rank") === ADMIN_RANK) && <option value={ADMIN_RANK}>Admin (not on a watch)</option>}
                  </select>
                ))}
              </Field>
              <Field label="Watch">
                {editableValue("details", "watch", watchValue ? `${watchValue} Watch` : "—", (
                  <select className={selectCls} value={watchValue || "_none"} onChange={(e) => set({ watch: e.target.value as any })}>
                    <option value="_none">No watch</option>
                    {WATCHES.map((w) => <option key={w} value={w}>{w}</option>)}
                  </select>
                ))}
              </Field>
              <Field label="Station">
                {editableValue("details", "station", profile.station || "—", (
                  <select className={selectCls} value={getDisplayValue("station") || ""} onChange={(e) => set({ station: e.target.value })}>
                    <option value="" disabled>Choose a station or area</option>
                    {STATION_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                ))}
              </Field>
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
              <Field label="Service number">
                {editableValue("details", "service_number", <span className="font-mono">{profile.service_number || "—"}</span>, (
                  <input aria-label="Service number" className={cn(inputCls, "font-mono")} value={getDisplayValue("service_number") || ""} onChange={(e) => set({ service_number: e.target.value })} />
                ))}
              </Field>
              {(profile.hire_date || (editing === "details" && canEditField("hire_date"))) && (
                <Field label="Started">
                  {editableValue("details", "hire_date", shortDate(profile.hire_date), (
                    <input
                      aria-label="Started"
                      type="date"
                      className={inputCls}
                      value={(() => { const v = getDisplayValue("hire_date") as unknown; return v ? String(v instanceof Date ? v.toISOString() : v).slice(0, 10) : ""; })()}
                      onChange={(e) => set({ hire_date: (e.target.value || null) as any })}
                    />
                  ))}
                </Field>
              )}
            </ProfileSection>

            <ProfileSection
              title="Contact"
              id="profile-contact"
              {...sectionProps("contact", (canEdit || isViewingOwnProfile) && ["phone", "email", "emergency_contact_name", "emergency_contact_phone"].some(canEditField))}
            >
              <Field label="Phone">
                {editableValue("contact", "phone", profile.phone ? <a href={`tel:${profile.phone.replace(/[^\d+]/g, "")}`} className="tap font-mono hover:underline">{profile.phone}</a> : "—", (
                  <input autoComplete="off" aria-label="Phone" className={cn(inputCls, "font-mono")} type="tel" inputMode="tel" value={getDisplayValue("phone") || ""} onChange={(e) => set({ phone: e.target.value })} />
                ))}
              </Field>
              {editing === "contact" && canEditField("email") ? (
                // Stacked, full width: the whole address has to be visible on a
                // phone, because a typo is usually right at the end (".gov.yk").
                <div className="flex flex-col gap-1.5 border-b border-border/50 py-2">
                  <label htmlFor="profile-email" className="text-xs text-muted-foreground">Email</label>
                  <input
                    id="profile-email"
                    aria-label="Email"
                    type="email"
                    autoComplete="off"
                    className={cn(inputCls, "w-full max-w-none text-left")}
                    value={editedUser.email ?? user?.email ?? ""}
                    onChange={(e) => setEditedUser((u) => ({ ...u, email: e.target.value }))}
                  />
                  <EmailTypoHint email={editedUser.email ?? user?.email ?? ""} onUse={(email) => setEditedUser((u) => ({ ...u, email }))} />
                  {editedUser.email !== undefined && editedUser.email.trim().toLowerCase() !== (user?.email ?? "").toLowerCase() && (
                    <span className="text-xs text-muted-foreground">They'll sign in with this from now on, on every device.</span>
                  )}
                </div>
              ) : (
              <Field label="Email">
                {user?.email ? (
                  <span className="inline-flex max-w-full items-center gap-1">
                    <a href={`mailto:${user.email}`} className="truncate hover:underline">{user.email}</a>
                    <button
                      type="button"
                      aria-label="Copy email"
                      onClick={() => { navigator.clipboard.writeText(user.email); toast({ title: "Email copied" }); }}
                      className="tap grid h-6 w-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                  </span>
                ) : "—"}
              </Field>
              )}
              <Field label="Emergency contact">
                {editableValue("contact", "emergency_contact_name", profile.emergency_contact_name || "—", (
                  <input aria-label="Emergency contact name" className={inputCls} placeholder="Name" value={getDisplayValue("emergency_contact_name") || ""} onChange={(e) => set({ emergency_contact_name: e.target.value })} />
                ))}
              </Field>
              <Field label="Their number">
                {editableValue("contact", "emergency_contact_phone", profile.emergency_contact_phone ? <a href={`tel:${profile.emergency_contact_phone.replace(/[^\d+]/g, "")}`} className="tap font-mono hover:underline">{profile.emergency_contact_phone}</a> : "—", (
                  <input autoComplete="off" aria-label="Emergency contact number" className={cn(inputCls, "font-mono")} type="tel" inputMode="tel" placeholder="Phone" value={getDisplayValue("emergency_contact_phone") || ""} onChange={(e) => set({ emergency_contact_phone: e.target.value })} />
                ))}
              </Field>
            </ProfileSection>
          </div>
        </div>
      )}

      {/* ── Skills ───────────────────────────────────────────────────────── */}
      {tab === "skills" && profile && <SkillsTab profileId={profile.id} userId={userId} />}

      {/* ── Notes & 1:1s (WC/CC; each note is private to whoever wrote it) ── */}
      {tab === "notes" && isManager && profile && (
        <ProfileNotes profileId={profile.id} firstName={user?.name?.split(" ")[0] ?? "them"} notes={notes} canWrite={canEdit} />
      )}

      {/* ── Absences (the person, and the WC/CC on their watch) ───────────── */}
      {tab === "absences" && canSeeSickness && userId && (
        <div className="flex flex-col gap-4">
          <AbsenceHistorySection userId={userId} canManage={isLineManager} watch={user?.watch_unit || profile?.watch || undefined} />
        </div>
      )}

      {/* ── Hours: TOIL, H4H and shift adjustments ───────────────────────── */}
      {tab === "hours" && userId && (
        <div className="flex flex-col gap-4">
          {hoursOptions.length > 1 && (
            <div role="tablist" aria-label="Hours" className="grid w-full max-w-md rounded-xl bg-muted p-1" style={{ gridTemplateColumns: `repeat(${hoursOptions.length}, minmax(0, 1fr))` }}>
              {hoursOptions.map((o) => (
                <button
                  key={o.key}
                  type="button"
                  role="tab"
                  aria-selected={hoursActive === o.key}
                  onClick={() => setHoursView(o.key)}
                  className={cn(
                    "h-8 rounded-lg text-xs font-medium transition-colors pointer-coarse:h-10",
                    hoursActive === o.key ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {o.label}
                </button>
              ))}
            </div>
          )}
          {hoursActive === "toil" && <ProfileToilSection profileUserId={userId} profileName={user?.name} />}
          {hoursActive === "h4h" && (
            <section className="rounded-2xl border border-border/70 bg-card p-4 sm:p-5">
              <H4HLedgerSection userId={userId} canSettle={isViewingOwnProfile} />
            </section>
          )}
          {hoursActive === "adjustments" && <ProfileShiftAdjustmentsSection profileUserId={userId} />}
        </div>
      )}

      {/* ── History (WC/CC) ──────────────────────────────────────────────── */}
      {tab === "history" && isManager && profile && <RecordHistory profileId={profile.id} />}

      <Dialog open={showInviteDialog} onOpenChange={setShowInviteDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Invite {user?.name}</DialogTitle>
            <DialogDescription>
              Send this link to {user?.name} only. It lets them choose a password and sign in, and works once, for 14 days. Making a new link cancels this one.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <Input aria-label="Invite link" readOnly value={inviteLink} className="flex-1 font-mono text-xs" />
              <Button aria-label="Copy invite link"
                size="sm"
                onClick={() => {
                  navigator.clipboard.writeText(inviteLink);
                  toast({ title: "Copied!", description: "Invite link copied to clipboard" });
                }}
              >
                <Copy className="h-4 w-4" />
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Share it privately (WhatsApp, email or Teams) — anyone with the link can set the password. If it expires, they can use "Forgot password" on the sign-in page instead.
            </p>
            <div className="flex justify-end">
              <Button variant="outline" onClick={() => setShowInviteDialog(false)}>Close</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Password reset link dialog ──────────────────────────────────── */}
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

      <Dialog open={showResetDialog} onOpenChange={setShowResetDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Password reset link — {user?.name}</DialogTitle>
            <DialogDescription>
              Send this to {user?.name} only. They open it, choose a new password, and sign in. It works once, for 24 hours; their old logins stop working once they've changed it.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <Input aria-label="Reset link" readOnly value={resetLink} className="flex-1 font-mono text-xs" />
              <Button aria-label="Copy reset link"
                size="sm"
                onClick={() => {
                  navigator.clipboard.writeText(resetLink);
                  toast({ title: "Copied!", description: "Reset link copied to clipboard" });
                }}
              >
                <Copy className="h-4 w-4" />
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Share it privately (WhatsApp, Teams, email) — anyone with the link can set the password.
            </p>
            <div className="flex justify-end">
              <Button variant="outline" onClick={() => setShowResetDialog(false)}>Close</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
