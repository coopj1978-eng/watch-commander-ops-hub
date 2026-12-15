import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import db from "../db";
import { logActivity } from "../logging/logger";
import { syncSkillsToDictionary } from "../dictionary/sync_skills";
import { syncSkillsFromQualifications } from "../lib/qualifications";
import type { UpdateProfileRequest, FirefighterProfile } from "./types";
import { ADMIN_RANK, atHomeStation } from "../lib/station";
import { isPathwayStep, pathwayFromTicks, pathwayView, syncDriving, ticksFromPathway } from "../lib/driving";

interface UpdateProfileParams {
  id: number;
}

interface DBProfile {
  id: number;
  user_id: string;
  service_number?: string;
  station?: string;
  shift?: string;
  watch?: string;
  rank?: string;
  hire_date?: Date;
  phone?: string;
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
  skills?: string[];
  certifications?: string[];
  driver_lgv: boolean;
  driver_erd: boolean;
  driver_pathway_status?: string;
  driver_pathway_lgv_passed_date?: Date;
  driver_pathway_erd_passed_date?: Date | null;
  prps?: boolean;
  ba?: boolean;
  oic?: boolean;
  mass_decon?: boolean;
  hooklift_operator?: boolean;
  notes?: string;
  last_one_to_one_date?: Date;
  next_one_to_one_date?: Date;
  last_conversation_date?: Date;
  last_conversation_text?: string;
  custom_fields?: Record<string, string | number | boolean | null>;
  rolling_sick_episodes: number;
  rolling_sick_days: number;
  trigger_stage: string;
  created_at: Date;
  updated_at: Date;
}

function transformProfile(dbProfile: DBProfile): FirefighterProfile {
  const {
    driver_lgv,
    driver_erd,
    driver_pathway_status,
    driver_pathway_lgv_passed_date,
    last_conversation_date,
    last_conversation_text,
    ...rest
  } = dbProfile;
  
  const profile: FirefighterProfile = {
    ...rest,
    watch: (rest.watch as any) || undefined,
    driver: {
      lgv: driver_lgv || false,
      erd: driver_erd || false,
    },
    trigger_stage: rest.trigger_stage as any,
  };

  const pathway = pathwayView(driver_pathway_status, driver_pathway_lgv_passed_date, dbProfile.driver_pathway_erd_passed_date);
  if (pathway) profile.driverPathway = pathway;

  if (last_conversation_date && last_conversation_text) {
    profile.lastConversation = {
      date: (last_conversation_date instanceof Date
        ? last_conversation_date.toISOString()
        : String(last_conversation_date)
      ).split("T")[0],
      text: last_conversation_text,
    };
  }

  return profile;
}

const FF_EDITABLE = new Set<keyof UpdateProfileRequest>([
  "phone",
  "emergency_contact_name",
  "emergency_contact_phone",
]);
const WC_ONLY = new Set<keyof UpdateProfileRequest>(["service_number", "station", "watch", "rank"]);

export const update = api(
  { auth: true, expose: true, method: "PATCH", path: "/profiles/:id" },
  async (params: UpdateProfileParams & UpdateProfileRequest): Promise<FirefighterProfile> => {
    const { id, ...updates } = params;
    const auth = getAuthData()!;

    // Same limits as the profile screen: a firefighter edits their own
    // contact details only; a CC can't change service number, station,
    // watch or rank; a WC can change anything.
    const changed = (Object.keys(updates) as (keyof UpdateProfileRequest)[]).filter(
      (k) => updates[k] !== undefined
    );
    // The admin can change anything on anyone's profile (John, Dec 2026).
    if (!auth.isAdmin && auth.role !== "WC" && auth.role !== "CC") {
      const owner = await db.queryRow<{ user_id: string }>`
        SELECT user_id FROM firefighter_profiles WHERE id = ${id}
      `;
      if (!owner) throw APIError.notFound("profile not found");
      if (owner.user_id !== auth.userID) {
        throw APIError.permissionDenied("You can only edit your own profile");
      }
      const locked = changed.filter((k) => !FF_EDITABLE.has(k));
      if (locked.length > 0) {
        throw APIError.permissionDenied(
          `You can only change your phone and emergency contact. Ask your Watch Commander to change: ${locked.join(", ")}.`
        );
      }
    } else if (!auth.isAdmin && auth.role === "CC") {
      const locked = changed.filter((k) => WC_ONLY.has(k));
      if (locked.length > 0) {
        throw APIError.permissionDenied(`Only a Watch Commander can change: ${locked.join(", ")}.`);
      }
    }
    // The Admin rank gives admin access, so only an admin can hand it out.
    if (updates.rank === ADMIN_RANK && !auth.isAdmin) {
      throw APIError.permissionDenied("Only an admin can make an account an Admin.");
    }

    if (updates.skills && updates.skills.length > 0) {
      await syncSkillsToDictionary(updates.skills);
    }
    const setClauses: string[] = [];
    const queryParams: any[] = [];
    let paramIndex = 1;

    if (updates.service_number !== undefined) {
      setClauses.push(`service_number = $${paramIndex++}`);
      queryParams.push(updates.service_number);
    }
    if (updates.station !== undefined) {
      setClauses.push(`station = $${paramIndex++}`);
      queryParams.push(updates.station);
    }
    if (updates.shift !== undefined) {
      setClauses.push(`shift = $${paramIndex++}`);
      queryParams.push(updates.shift);
    }
    if (updates.rank !== undefined) {
      setClauses.push(`rank = $${paramIndex++}`);
      queryParams.push(updates.rank);
    }
    if (updates.watch !== undefined) {
      const watchValue = updates.watch || null; // "" or null → null in DB
      setClauses.push(`watch = $${paramIndex++}`);
      queryParams.push(watchValue);
    }
    // Note: shift is a legacy free-text field — no longer updated via the UI.
    // Watch assignment is handled exclusively by the `watch` field above.
    if (updates.hire_date !== undefined) {
      setClauses.push(`hire_date = $${paramIndex++}`);
      queryParams.push(updates.hire_date);
    }
    if (updates.phone !== undefined) {
      setClauses.push(`phone = $${paramIndex++}`);
      queryParams.push(updates.phone);
    }
    if (updates.emergency_contact_name !== undefined) {
      setClauses.push(`emergency_contact_name = $${paramIndex++}`);
      queryParams.push(updates.emergency_contact_name);
    }
    if (updates.emergency_contact_phone !== undefined) {
      setClauses.push(`emergency_contact_phone = $${paramIndex++}`);
      queryParams.push(updates.emergency_contact_phone);
    }
    if (updates.certifications !== undefined) {
      setClauses.push(`certifications = $${paramIndex++}`);
      queryParams.push(updates.certifications);
    }
    if (updates.skills !== undefined) {
      setClauses.push(`skills = $${paramIndex++}`);
      queryParams.push(updates.skills);
    }
    // Driving follows the driver pathway (lib/driving.ts): the LGV/ERD ticks
    // are set from it after saving. Ticks sent on their own move the pathway.
    let drivingChanged = false;
    if (updates.driver !== undefined && updates.driverPathway === undefined) {
      const cur = await db.queryRow<{ s: string | null }>`SELECT driver_pathway_status AS s FROM firefighter_profiles WHERE id = ${id}`;
      const next = pathwayFromTicks(cur?.s, !!updates.driver.lgv, !!updates.driver.erd);
      setClauses.push(`driver_pathway_status = $${paramIndex++}`);
      queryParams.push(next);
      // Dates only stand while the step they belong to does.
      if (next !== "passed") setClauses.push(`driver_pathway_erd_passed_date = NULL`);
      if (!ticksFromPathway(next).lgv) setClauses.push(`driver_pathway_lgv_passed_date = NULL`);
      drivingChanged = true;
    }
    if (updates.prps !== undefined) {
      setClauses.push(`prps = $${paramIndex++}`);
      queryParams.push(updates.prps);
    }
    if (updates.ba !== undefined) {
      setClauses.push(`ba = $${paramIndex++}`);
      queryParams.push(updates.ba);
    }
    if (updates.oic !== undefined) {
      setClauses.push(`oic = $${paramIndex++}`);
      queryParams.push(updates.oic);
    }
    if (updates.mass_decon !== undefined) {
      setClauses.push(`mass_decon = $${paramIndex++}`);
      queryParams.push(updates.mass_decon);
    }
    if (updates.hooklift_operator !== undefined) {
      setClauses.push(`hooklift_operator = $${paramIndex++}`);
      queryParams.push(updates.hooklift_operator);
    }
    if (updates.last_one_to_one_date !== undefined) {
      setClauses.push(`last_one_to_one_date = $${paramIndex++}`);
      queryParams.push(updates.last_one_to_one_date);
    }
    if (updates.next_one_to_one_date !== undefined) {
      setClauses.push(`next_one_to_one_date = $${paramIndex++}`);
      queryParams.push(updates.next_one_to_one_date);
    }
    if (updates.driverPathway !== undefined) {
      const status = updates.driverPathway?.status || null;
      if (status && !isPathwayStep(status)) throw APIError.invalidArgument("That isn't a step on the driver pathway.");
      setClauses.push(`driver_pathway_status = $${paramIndex++}`);
      queryParams.push(status);
      setClauses.push(`driver_pathway_lgv_passed_date = $${paramIndex++}`);
      queryParams.push(updates.driverPathway?.lgvPassedDate ? new Date(updates.driverPathway.lgvPassedDate) : null);
      // The ERD date: kept if not sent, and only while they've passed ERD.
      const erdDate = updates.driverPathway?.erdPassedDate;
      if (status !== "passed") {
        setClauses.push(`driver_pathway_erd_passed_date = NULL`);
      } else if (erdDate !== undefined) {
        setClauses.push(`driver_pathway_erd_passed_date = $${paramIndex++}`);
        queryParams.push(erdDate ? new Date(erdDate) : null);
      }
      drivingChanged = true;
    }
    // `notes` / `lastConversation` are ignored: they had no author, and
    // notes now live in Notes & 1:1s, private to whoever wrote them.
    if (updates.customFields !== undefined) {
      setClauses.push(`custom_fields = $${paramIndex++}`);
      queryParams.push(JSON.stringify(updates.customFields));
    }

    if (setClauses.length === 0) {
      throw APIError.invalidArgument("no updates provided");
    }

    setClauses.push(`updated_at = NOW()`);
    queryParams.push(id);

    const query = `
      UPDATE firefighter_profiles
      SET ${setClauses.join(", ")}
      WHERE id = $${paramIndex}
      RETURNING *
    `;

    let dbProfile = await db.rawQueryRow<DBProfile>(query, ...queryParams);

    if (!dbProfile) {
      throw APIError.notFound("profile not found");
    }
    if (drivingChanged) {
      await syncDriving(dbProfile.id);
      dbProfile = (await db.rawQueryRow<DBProfile>(`SELECT * FROM firefighter_profiles WHERE id = $1`, dbProfile.id)) ?? dbProfile;
    }

    // A ticked / unticked qualification adds / removes the skill on their Skills tab.
    await syncSkillsFromQualifications(dbProfile.id, {
      ba: updates.ba, prps: updates.prps, oic: updates.oic, mass_decon: updates.mass_decon,
      hooklift_operator: updates.hooklift_operator,
    });

    // Keep users.watch_unit in sync — it is the operational source of truth
    // used by crewing, crew stats, absence routing, and all dashboard widgets.
    if (updates.watch !== undefined) {
      const watchValue = updates.watch || null;
      await db.exec`
        UPDATE users SET watch_unit = ${watchValue} WHERE id = ${dbProfile.user_id}
      `;
    }

    // Moved to another station: off this station's crewing boards and
    // canteen rota from today (they're no longer on a watch here).
    if (updates.station !== undefined && !atHomeStation(updates.station)) {
      await db.exec`DELETE FROM shift_crewing WHERE user_id = ${dbProfile.user_id} AND shift_date >= CURRENT_DATE`;
      await db.exec`DELETE FROM canteen_duties WHERE user_id = ${dbProfile.user_id} AND shift_date >= CURRENT_DATE`;
    }

    // Keep users.rank and users.role in sync with firefighter_profiles.rank.
    // rank is the canonical display field (full name); role is the RBAC field derived from it.
    if (updates.rank !== undefined) {
      const rankToRole: Record<string, string> = {
        // An admin-only account: a Watch Commander's rights, not on a watch.
        [ADMIN_RANK]: "WC",
        "Watch Commander": "WC",
        "Crew Commander": "CC",
        "Leading Firefighter": "FF",
        "Firefighter": "FF",
      };
      const derivedRole = rankToRole[updates.rank] ?? "FF";
      await db.exec`
        UPDATE users SET rank = ${updates.rank}, role = ${derivedRole} WHERE id = ${dbProfile.user_id}
      `;
      // The Admin rank carries admin access with it, and takes the account
      // off the crewing boards and canteen rota: it isn't crew.
      if (updates.rank === ADMIN_RANK) {
        await db.exec`UPDATE users SET is_admin = true WHERE id = ${dbProfile.user_id}`;
        await db.exec`DELETE FROM shift_crewing WHERE user_id = ${dbProfile.user_id} AND shift_date >= CURRENT_DATE`;
        await db.exec`DELETE FROM canteen_duties WHERE user_id = ${dbProfile.user_id} AND shift_date >= CURRENT_DATE`;
      }
    }

    const profile = transformProfile(dbProfile);

    await logActivity({
      user_id: auth.userID,
      action: "update_profile",
      entity_type: "profile",
      entity_id: profile.id.toString(),
      details: updates,
    });

    return profile;
  }
);
