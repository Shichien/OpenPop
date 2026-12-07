import { afterEach, describe, expect, it } from "vitest";
import type { Client } from "@libsql/client";
import { openDatabase, initializeDatabase, upsertOAuthUser } from "./database";
import { loadPracticeProfile, savePracticeProfile, practiceProfile, type PracticeProfile } from "./practice-profile";
let database: Client;
afterEach(() => database?.close());
const profile = (): PracticeProfile => ({ schemaVersion: 1, selected: 2, slots: Array(9).fill(null), noclip: true, infiniteHealth: true, infiniteSoul: false });
describe("practice profiles", () => {
  it("round trips full snapshots and isolates accounts and game versions", async () => {
    database = openDatabase(":memory:"); await initializeDatabase(database);
    const user = await upsertOAuthUser({ provider: "github", providerUserId: "save", providerLogin: "save", displayName: "Save", avatarUrl: "" }, database);
    const saved = profile();
    saved.slots[2] = { scene: "White_Palace_18", position: { x: 12.5, y: 31 }, facingRight: false, playerData: JSON.stringify({ health: 3, MPCharge: 45, equippedCharms: [13, 18] }), sceneData: JSON.stringify({ persistentBoolItems: [] }) };
    await savePracticeProfile(user.id, "1.5.12620", saved, database);
    expect(await loadPracticeProfile(user.id, "1.5.12620", database)).toEqual(saved);
    expect(await loadPracticeProfile("other", "1.5.12620", database)).toBeNull();
    expect(await loadPracticeProfile(user.id, "1.5.78.11833", database)).toBeNull();
    saved.slots[2] = null; saved.infiniteHealth = false;
    await savePracticeProfile(user.id, "1.5.12620", saved, database);
    expect(await loadPracticeProfile(user.id, "1.5.12620", database)).toEqual(saved);
  });
  it("rejects incomplete and malformed snapshots", () => {
    expect(practiceProfile.safeParse({ ...profile(), slots: [] }).success).toBe(false);
    const saved = profile();
    saved.slots[0] = { scene: "White_Palace_18", position: { x: 0, y: 0 }, facingRight: true, playerData: "[]", sceneData: "{}" };
    expect(practiceProfile.safeParse(saved).success).toBe(false);
  });
});
