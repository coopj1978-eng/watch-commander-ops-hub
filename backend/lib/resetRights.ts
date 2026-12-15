// Who may make someone a password reset (or invite) link. It used to be the
// admin only; now "Forgot password?" asks the person's Watch Commander
// (John, Dec 2026: "ask my WC to reset password"), so the managers on their
// watch can make one too — for someone below them only, never an admin, so a
// link can't be used to get into a more senior account. Pure — the profile
// page asks the same question.

export interface ResetPerson {
  id: string;
  role: string | null | undefined;
  isAdmin: boolean;
  watch: string | null | undefined;
}

const sameWatch = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

export function mayIssueResetLink(caller: ResetPerson, target: ResetPerson): boolean {
  if (caller.id === target.id) return false;
  if (caller.isAdmin) return true;
  if (target.isAdmin) return false;
  if (!sameWatch(caller.watch, target.watch)) return false;
  if (caller.role === "WC") return target.role === "CC" || target.role === "FF";
  if (caller.role === "CC") return target.role === "FF";
  return false;
}
