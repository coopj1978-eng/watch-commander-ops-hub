import { api } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import db from "../db";
import { logActivity } from "../logging/logger";
import { syncSkillsToDictionary } from "../dictionary/sync_skills";
import { syncSkillsFromQualifications } from "../lib/qualifications";
import type { CreateProfileRequest, FirefighterProfile } from "./types";
import { pathwayFromTicks, pathwayView, syncDriving } from "../lib/driving";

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
      date: last_conversation_date.toISOString().split("T")[0],
      text: last_conversation_text,
    };
  }

  return profile;
}

export const create = api<CreateProfileRequest, FirefighterProfile>(
  { auth: true, expose: true, method: "POST", path: "/profiles" },
  async (req) => {
    const auth = getAuthData()!;
    
    if (req.skills && req.skills.length > 0) {
      await syncSkillsToDictionary(req.skills);
    }
    
    const existingProfile = await db.queryRow<DBProfile>`
      SELECT * FROM firefighter_profiles WHERE user_id = ${req.user_id}
    `;

    if (existingProfile) {
      return transformProfile(existingProfile);
    }

    const dbProfile = await db.queryRow<DBProfile>`
      INSERT INTO firefighter_profiles (
        user_id, service_number, station, shift, rank, hire_date,
        phone, emergency_contact_name, emergency_contact_phone,
        certifications, skills, driver_lgv, driver_erd, prps, ba, notes,
        last_one_to_one_date, next_one_to_one_date
      )
      VALUES (
        ${req.user_id}, ${req.service_number}, ${req.station}, ${req.shift},
        ${req.rank}, ${req.hire_date}, ${req.phone}, ${req.emergency_contact_name},
        ${req.emergency_contact_phone}, ${req.certifications}, ${req.skills},
        ${req.driver?.lgv || false}, ${req.driver?.erd || false}, ${req.prps || false}, ${req.ba || false}, ${null},
        ${req.last_one_to_one_date}, ${req.next_one_to_one_date}
      )
      RETURNING *
    `;

    if (!dbProfile) {
      throw new Error("Failed to create profile");
    }
    // Ticked qualifications go on their Skills tab too.
    await syncSkillsFromQualifications(dbProfile.id, { ba: req.ba || undefined, prps: req.prps || undefined });
    // LGV/ERD ticks put them on the driver pathway, which sets the rest.
    let saved = dbProfile;
    if (req.driver?.lgv || req.driver?.erd) {
      await db.rawExec(`UPDATE firefighter_profiles SET driver_pathway_status = $2 WHERE id = $1`, dbProfile.id, pathwayFromTicks(null, !!req.driver.lgv, !!req.driver.erd));
      await syncDriving(dbProfile.id);
      saved = (await db.rawQueryRow<DBProfile>(`SELECT * FROM firefighter_profiles WHERE id = $1`, dbProfile.id)) ?? dbProfile;
    }

    const profile = transformProfile(saved);

    await logActivity({
      user_id: auth.userID,
      action: "create_profile",
      entity_type: "profile",
      entity_id: profile.id.toString(),
      details: { user_id: req.user_id },
    });

    return profile;
  }
);
