import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import db from "../db";
import { hasPermission, Permission } from "../auth/rbac";
import { logActivity } from "../logging/logger";
import { syncQualificationsFromSkills } from "../lib/qualifications";
import type { UpdateSkillRenewalRequest, SkillRenewal } from "./types";
import { DRIVING_SKILL_MESSAGE, isDrivingSkill } from "../lib/driving";
import { syncSkillReminders } from "../lib/skillReminders";

interface UpdateSkillRenewalParams {
  id: number;
}

interface DBSkillRenewal {
  id: number;
  profile_id: number;
  skill_name: string;
  acquired_date?: Date;
  renewal_date?: Date;
  expiry_date?: Date;
  notes?: string;
  created_at: Date;
  updated_at: Date;
}

export const update = api(
  { auth: true, expose: true, method: "PATCH", path: "/skills/renewals/:id" },
  async (params: UpdateSkillRenewalParams & UpdateSkillRenewalRequest): Promise<SkillRenewal> => {
    const { id, ...updates } = params;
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
      throw APIError.permissionDenied("You don't have permission to update this skill");
    }

    const setClauses: string[] = [];
    const queryParams: any[] = [];
    let paramIndex = 1;

    // LGV / ERD can't be renamed here (their dates can).
    if (
      updates.skill_name !== undefined &&
      updates.skill_name.trim().toLowerCase() !== skill.skill_name.trim().toLowerCase() &&
      (isDrivingSkill(updates.skill_name) || isDrivingSkill(skill.skill_name))
    ) {
      throw APIError.invalidArgument(DRIVING_SKILL_MESSAGE);
    }
    if (updates.skill_name !== undefined) {
      setClauses.push(`skill_name = $${paramIndex++}`);
      queryParams.push(updates.skill_name);
    }
    if (updates.acquired_date !== undefined) {
      setClauses.push(`acquired_date = $${paramIndex++}`);
      queryParams.push(updates.acquired_date ? new Date(updates.acquired_date) : null);
    }
    if (updates.renewal_date !== undefined) {
      setClauses.push(`renewal_date = $${paramIndex++}`);
      queryParams.push(updates.renewal_date ? new Date(updates.renewal_date) : null);
    }
    if (updates.expiry_date !== undefined) {
      setClauses.push(`expiry_date = $${paramIndex++}`);
      queryParams.push(updates.expiry_date ? new Date(updates.expiry_date) : null);
    }
    if (updates.notes !== undefined) {
      setClauses.push(`notes = $${paramIndex++}`);
      queryParams.push(updates.notes);
    }
    if (updates.reminder_date !== undefined) {
      setClauses.push(`reminder_date = $${paramIndex++}`);
      queryParams.push(updates.reminder_date ? new Date(updates.reminder_date) : null);
    }

    if (setClauses.length === 0) {
      throw APIError.invalidArgument("no updates provided");
    }

    setClauses.push(`updated_at = NOW()`);
    queryParams.push(id);

    const query = `
      UPDATE skill_renewals
      SET ${setClauses.join(", ")}
      WHERE id = $${paramIndex}
      RETURNING *
    `;

    const dbSkill = await db.rawQueryRow<DBSkillRenewal>(query, ...queryParams);

    if (!dbSkill) {
      throw APIError.notFound("skill renewal not found");
    }
    // Renaming a skill can tick or untick a crewing qualification.
    if (updates.skill_name !== undefined) await syncQualificationsFromSkills(dbSkill.profile_id);
    // Its reminder on their calendar moves, changes its name or comes off.
    await syncSkillReminders(dbSkill.profile_id);

    await logActivity({
      user_id: auth.userID,
      action: "update_skill_renewal",
      entity_type: "skill_renewal",
      entity_id: id.toString(),
      details: { ...updates, profile_id: dbSkill.profile_id, skill_name: dbSkill.skill_name },
    });

    return dbSkill as SkillRenewal;
  }
);
