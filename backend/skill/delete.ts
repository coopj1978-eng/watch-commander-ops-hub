import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import db from "../db";
import { hasPermission, Permission } from "../auth/rbac";
import { logActivity } from "../logging/logger";
import { syncQualificationsFromSkills } from "../lib/qualifications";
import { DRIVING_SKILL_MESSAGE, isDrivingSkill } from "../lib/driving";
import { syncSkillReminders } from "../lib/skillReminders";

interface DeleteSkillRenewalRequest {
  id: number;
}

export const deleteSkillRenewal = api<DeleteSkillRenewalRequest, { success: boolean }>(
  { auth: true, expose: true, method: "DELETE", path: "/skills/renewals/:id" },
  async ({ id }) => {
    const auth = getAuthData()!;

    const skill = await db.queryRow<{ profile_id: number; user_id: string; skill_name: string }>`
      SELECT sr.profile_id, fp.user_id, sr.skill_name
      FROM skill_renewals sr
      JOIN firefighter_profiles fp ON sr.profile_id = fp.id
      WHERE sr.id = ${id}
    `;

    if (!skill) {
      throw APIError.notFound("skill renewal not found");
    }

    const canEditAllProfiles = hasPermission(auth, Permission.EDIT_ALL_PROFILES);
    // Qualifications are kept by a WC/CC, not by the person themself.
    const canEditAssignedFirefighters = hasPermission(auth, Permission.EDIT_ASSIGNED_FIREFIGHTERS);

    if (!canEditAllProfiles && !canEditAssignedFirefighters) {
      throw APIError.permissionDenied("You don't have permission to delete this skill");
    }

    if (isDrivingSkill(skill.skill_name)) throw APIError.invalidArgument(DRIVING_SKILL_MESSAGE);

    await db.exec`
      DELETE FROM skill_renewals WHERE id = ${id}
    `;
    // Removing a crewing qualification's skill unticks it on their Overview.
    await syncQualificationsFromSkills(skill.profile_id);
    // And its reminder comes off their calendar.
    await syncSkillReminders(skill.profile_id);

    await logActivity({
      user_id: auth.userID,
      action: "delete_skill_renewal",
      entity_type: "skill_renewal",
      entity_id: id.toString(),
      details: { profile_id: skill.profile_id, skill_name: skill.skill_name },
    });

    return { success: true };
  }
);
