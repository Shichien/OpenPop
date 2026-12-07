import { afterEach, describe, expect, it } from "vitest";
import type { Client } from "@libsql/client";

import {
  deleteUpload, getReplay, getUser, initializeDatabase, listPracticeRuns, listLeaderboard, listUserUploads, normalizePlayerName,
  openDatabase, PLAYER_NAME_MAX_LENGTH, storeUpload, upsertOAuthUser,
} from "@/lib/database";
import { buildActionSequence, type RecordedRoom } from "@/lib/replay";

let database: Client | null = null;
afterEach(() => database?.close());

describe("SQLite persistence", () => {
  it("preserves OAuth users and leaderboard runs", async () => {
    database = openDatabase(":memory:");
    await initializeDatabase(database);
    const user = await upsertOAuthUser({
      provider: "github", providerUserId: "42", providerLogin: "player",
      displayName: "Player", avatarUrl: "",
    }, database);
    const states = [
      { x: 1, y: 2, facingRight: true, animClip: "Idle", animFrame: 0, action: "idle" },
      { x: 2, y: 2, facingRight: true, animClip: "Run", animFrame: 1, action: "run" },
    ];
    const room: RecordedRoom = {
      key: { sceneName: "White_Palace_18", entryFromScene: "White_Palace_06", exitToScene: "White_Palace_17" },
      totalTime: 1.5,
      frames: states.map((state) => [state.x, state.y]),
      frameStates: states,
      actionSequence: buildActionSequence(states),
    };
    await storeUpload({ userId: user.id, originalFilename: "run.rtmc", rooms: [room], gameVersion: "1.5.12620" }, database);
    expect(await listLeaderboard("White_Palace_18", 100, database)).toHaveLength(1);
    expect(await listPracticeRuns("White_Palace_18", database)).toHaveLength(0);
  });

  it("shows the chosen player name on the leaderboard and keeps it across logins", async () => {
    database = openDatabase(":memory:");
    await initializeDatabase(database);
    const identity = { provider: "github", providerUserId: "42", providerLogin: "player", displayName: "Provider Name", avatarUrl: "" };
    const user = await upsertOAuthUser(identity, database);
    const states = [
      { x: 1, y: 2, facingRight: true, animClip: "Idle", animFrame: 0, action: "idle" },
      { x: 2, y: 2, facingRight: true, animClip: "Run", animFrame: 1, action: "run" },
    ];
    const room: RecordedRoom = {
      key: { sceneName: "White_Palace_18", entryFromScene: "White_Palace_06", exitToScene: "White_Palace_17" },
      totalTime: 1.5,
      frames: states.map((state) => [state.x, state.y]),
      frameStates: states,
      actionSequence: buildActionSequence(states),
    };

    const first = await storeUpload({ userId: user.id, originalFilename: "run.rtmc", rooms: [room], gameVersion: "1.5.12620" }, database);
    expect((await listLeaderboard("White_Palace_18", 100, database))[0].user.display_name).toBe("Provider Name");

    await storeUpload({ userId: user.id, originalFilename: "run.rtmc", rooms: [room], gameVersion: "1.5.12620", playerName: "小骑士" }, database);
    expect((await listLeaderboard("White_Palace_18", 100, database))[0].user.display_name).toBe("小骑士");
    expect((await getUser(user.id, database))?.display_name).toBe("小骑士");
    expect((await getReplay(first.run_ids[0], database))?.player_name).toBe("小骑士");

    // Logging in again refreshes the provider profile but must not undo the chosen name.
    expect((await upsertOAuthUser({ ...identity, displayName: "Renamed On GitHub" }, database)).display_name).toBe("小骑士");
    expect((await listLeaderboard("White_Palace_18", 100, database))[0].user.display_name).toBe("小骑士");
  });

  it("adds the player name column to databases created before it existed", async () => {
    database = openDatabase(":memory:");
    await initializeDatabase(database);
    await database.execute("ALTER TABLE users DROP COLUMN player_name");
    await initializeDatabase(database);
    const user = await upsertOAuthUser({ provider: "discord", providerUserId: "7", providerLogin: "old", displayName: "Old User", avatarUrl: "" }, database);
    expect(user.display_name).toBe("Old User");
  });
});

function sampleRoom(totalTime = 1.5): RecordedRoom {
  const frameStates = [
    { x: 1, y: 2, facingRight: true, animClip: "Idle", animFrame: 0, action: "idle" },
    { x: 2, y: 2, facingRight: true, animClip: "Run", animFrame: 1, action: "run" },
  ];
  return {
    key: { sceneName: "White_Palace_18", entryFromScene: "White_Palace_06", exitToScene: "White_Palace_17" },
    totalTime, frames: frameStates.map(state => [state.x, state.y]), frameStates,
    actionSequence: buildActionSequence(frameStates),
  };
}

async function createUser(providerUserId = "42") {
  return upsertOAuthUser({ provider: "github", providerUserId, providerLogin: "player", displayName: "Player", avatarUrl: "" }, database!);
}

async function upload(userId: string, totalTime = 1.5) {
  return storeUpload({ userId, originalFilename: "run.rtmc", rooms: [sampleRoom(totalTime)], gameVersion: "1.5.12620" }, database!);
}

describe("remote-compatible database guarantees", () => {
  it("rolls back the name, upload and earlier rooms if a later insert fails", async () => {
    database = openDatabase(":memory:");
    await initializeDatabase(database);
    const user = await createUser();
    await database.execute(`CREATE TRIGGER reject_second_room BEFORE INSERT ON replay_room_runs
      WHEN NEW.total_time = 2 BEGIN SELECT RAISE(ABORT, 'rejected room'); END`);
    await expect(storeUpload({
      userId: user.id, playerName: "Changed Name", originalFilename: "run.rtmc",
      rooms: [sampleRoom(), sampleRoom(2)], gameVersion: "1.5.12620",
    }, database)).rejects.toThrow("rejected room");
    expect((await getUser(user.id, database))?.display_name).toBe("Player");
    expect(await listUserUploads(user.id, database)).toHaveLength(0);
    expect(await listLeaderboard("White_Palace_18", 100, database)).toHaveLength(0);
  });

  it("only lets the uploader delete an upload and deletes its room records together", async () => {
    database = openDatabase(":memory:");
    await initializeDatabase(database);
    const owner = await createUser();
    const other = await createUser("43");
    const saved = await upload(owner.id);
    expect(await deleteUpload(saved.upload_id, other.id, database)).toBe(false);
    expect((await getReplay(saved.run_ids[0], database))?.frames).toEqual([[1, 2], [2, 2]]);
    expect(await deleteUpload(saved.upload_id, owner.id, database)).toBe(true);
    expect(await getReplay(saved.run_ids[0], database)).toBeNull();
    expect(await listUserUploads(owner.id, database)).toHaveLength(0);
    expect(await listLeaderboard("White_Palace_18", 100, database)).toHaveLength(0);
  });

  it("keeps one OAuth identity and picks each player's best run", async () => {
    database = openDatabase(":memory:");
    await initializeDatabase(database);
    const user = await createUser();
    expect((await createUser()).id).toBe(user.id);
    const other = await createUser("43");
    expect(other.handle).not.toBe(user.handle);
    await upload(user.id, 3);
    const best = await upload(user.id, 1);
    await upload(other.id, 2);
    const runs = await listLeaderboard("White_Palace_18", 100, database);
    expect(runs.map(run => run.total_time)).toEqual([1, 2]);
    expect(runs[0].run_id).toBe(best.run_ids[0]);
    expect(await listLeaderboard("White_Palace_18", 1, database)).toHaveLength(1);
  });

  it("preserves the exact stored time through decimal network serialization", async () => {
    database = openDatabase(":memory:");
    await initializeDatabase(database);
    const user = await createUser();
    const totalTime = 24.769142150878906;
    const saved = await upload(user.id, totalTime);
    const stored = await database.execute("SELECT printf('%!.17g', total_time) AS exact_time FROM replay_room_runs");
    expect(stored.rows[0].exact_time).toBe(String(totalTime));
    expect((await listLeaderboard("White_Palace_18", 100, database))[0].total_time).toBe(totalTime);
    expect((await getReplay(saved.run_ids[0], database))?.total_time).toBe(totalTime);
  });

  it("keeps initialization repeatable without rewriting unchanged practice runs", async () => {
    database = openDatabase(":memory:");
    await initializeDatabase(database);
    for (const name of ["Player", "TestRunner", "MoveRunner"]) {
      await database.execute({ sql: `INSERT INTO room_runs
        (player_name, scene_name, entry_from_scene, exit_to_scene, total_time, frame_count, frames_json)
        VALUES (?, 'White_Palace_18', 'White_Palace_06', 'White_Palace_17', 1, 2, '[[1,2],[2,2]]')`, args: [name] });
    }
    await initializeDatabase(database);
    expect((await listPracticeRuns("White_Palace_18", database)).map(run => run.player_name)).toEqual(["Player"]);
    await database.execute(`CREATE TRIGGER reject_repeat_write BEFORE UPDATE ON room_runs
      BEGIN SELECT RAISE(ABORT, 'unnecessary update'); END`);
    await initializeDatabase(database);
  });
});

describe("player names", () => {
  it("trims, collapses whitespace and strips invisible characters", () => {
    expect(normalizePlayerName("  Hollow   Knight ")).toBe("Hollow Knight");
    expect(normalizePlayerName("a\u0000b\u202Ec\n")).toBe("abc");
    expect(normalizePlayerName("小骑士")).toBe("小骑士");
  });

  it("rejects empty, overlong and non-string names", () => {
    expect(normalizePlayerName("   ")).toBeNull();
    expect(normalizePlayerName("\u200B")).toBeNull();
    expect(normalizePlayerName("x".repeat(PLAYER_NAME_MAX_LENGTH))).toHaveLength(PLAYER_NAME_MAX_LENGTH);
    expect(normalizePlayerName("x".repeat(PLAYER_NAME_MAX_LENGTH + 1))).toBeNull();
    expect(normalizePlayerName(undefined)).toBeNull();
  });
});
