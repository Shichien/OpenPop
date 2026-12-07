import { z } from "zod";
import type { Client } from "@libsql/client";
import { getDatabase } from "./database";

export const practiceVersion = z.enum(["1.5.12620", "1.5.78.11833"]);
const serializedObject = z.string().min(2).max(200_000).refine(value => {
  try { const parsed = JSON.parse(value); return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed); }
  catch { return false; }
}, "Invalid serialized game state");
const slot = z.object({
  scene: z.enum(["White_Palace_06", "White_Palace_18", "White_Palace_17", "White_Palace_19", "White_Palace_20"]),
  position: z.object({ x: z.number().finite(), y: z.number().finite() }),
  facingRight: z.boolean(), playerData: serializedObject, sceneData: serializedObject,
});
export const practiceProfile = z.object({
  schemaVersion: z.literal(1), selected: z.number().int().min(0).max(8),
  slots: z.array(slot.nullable()).length(9),
  noclip: z.boolean(), infiniteHealth: z.boolean(), infiniteSoul: z.boolean(),
});
export type PracticeProfile = z.infer<typeof practiceProfile>;
export async function loadPracticeProfile(userId: string, version: string, database: Client = getDatabase()) {
  const result = await database.execute({ sql: "SELECT profile_json FROM practice_profiles WHERE user_id = ? AND game_version = ?", args: [userId, version] });
  return result.rows.length ? practiceProfile.parse(JSON.parse(String(result.rows[0].profile_json))) : null;
}
export async function savePracticeProfile(userId: string, version: string, profile: PracticeProfile, database: Client = getDatabase()) {
  const validated = practiceProfile.parse(profile);
  await database.execute({
    sql: `INSERT INTO practice_profiles (user_id, game_version, profile_json) VALUES (?, ?, ?)
      ON CONFLICT(user_id, game_version) DO UPDATE SET profile_json = excluded.profile_json, updated_at = CURRENT_TIMESTAMP`,
    args: [userId, version, JSON.stringify(validated)],
  });
}
