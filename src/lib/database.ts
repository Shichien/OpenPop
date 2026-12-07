import "server-only";

import { randomUUID } from "node:crypto";

import type { Client, InStatement, Transaction } from "@libsql/client";
import { validateRoomRecording } from "./replay-validation";
import { connectDatabase } from "./database-client";
export { initializeDatabase } from "./database-schema";

import {
  ReplayParseError,
  buildActionSequence,
  refineActionsWithMotion,
  type ActionSegment,
  type FrameState,
  type RecordedRoom,
} from "@/lib/replay";

const HANDLE_PATTERN = /[^a-z0-9_-]+/gu;
const MAX_ROOM_FRAMES = 240_000;
const MAX_ROOM_SECONDS = 3_600;
let singleton: Client | null = null;

export function openDatabase(path?: string): Client {
  return connectDatabase(path);
}

export function getDatabase(): Client {
  singleton ??= openDatabase();
  return singleton;
}

function id(): string {
  return randomUUID().replaceAll("-", "");
}

type RoomRunRow = {
  player_name: string;
  entry_from_scene: string;
  exit_to_scene: string;
  total_time: number;
  frame_count: number;
  frames_json: string;
  states_json: string;
  actions_json: string;
  source_label: string | null;
  is_hidden: number;
  updated_at: string;
};

function roomRunPayload(row: RoomRunRow) {
  const frames = JSON.parse(row.frames_json) as Array<[number, number]>;
  let frameStates = JSON.parse(row.states_json || "[]") as Array<{
    x: number; y: number; facing_right: boolean; anim_clip: string; anim_frame: number; action: string;
  }>;
  let actionSequence = JSON.parse(row.actions_json || "[]") as Array<{
    start_frame: number; end_frame: number; action: string; clip: string;
  }>;
  if (!frameStates.length) {
    frameStates = frames.map(([x, y]) => ({ x, y, facing_right: true, anim_clip: "", anim_frame: 0, action: "move" }));
  }
  const hasClip = frameStates.some((state) => state.anim_clip.trim());
  if (!hasClip && frameStates.every((state) => ["move", "idle"].includes(state.action || "move"))) {
    const refined = refineActionsWithMotion(frameStates.map((state) => ({
      x: Number(state.x), y: Number(state.y), facingRight: Boolean(state.facing_right),
      animClip: String(state.anim_clip || ""), animFrame: Number(state.anim_frame || 0), action: String(state.action || "move"),
    })));
    frameStates = refined.map((state) => ({
      x: state.x, y: state.y, facing_right: state.facingRight,
      anim_clip: state.animClip, anim_frame: state.animFrame, action: state.action,
    }));
    actionSequence = buildActionSequence(refined).map((segment) => ({
      start_frame: segment.startFrame, end_frame: segment.endFrame, action: segment.action, clip: segment.clip,
    }));
  } else if (!actionSequence.length && frameStates.length) {
    actionSequence = [{ start_frame: 0, end_frame: frameStates.length - 1, action: frameStates[0].action, clip: frameStates[0].anim_clip }];
  }
  return {
    player_name: row.player_name,
    total_time: Number(row.total_time),
    frame_count: Number(row.frame_count),
    frames,
    frame_states: frameStates,
    action_sequence: actionSequence,
    source_label: row.source_label,
    is_hidden: Boolean(row.is_hidden),
    updated_at: row.updated_at,
    entry_from_scene: row.entry_from_scene,
    exit_to_scene: row.exit_to_scene,
  };
}

export async function listPracticeRuns(sceneName: string, database = getDatabase()) {
  const rows = (await database.execute({ sql: `
    SELECT player_name, entry_from_scene, exit_to_scene, printf('%!.17g', total_time) AS total_time, frame_count,
           frames_json, states_json, actions_json, source_label, is_hidden, updated_at
    FROM room_runs
    WHERE scene_name = ? AND COALESCE(is_hidden, 0) = 0
    ORDER BY total_time ASC, player_name ASC
  `, args: [sceneName] })).rows as unknown as RoomRunRow[];
  return rows.map(roomRunPayload);
}

export type PublicUser = {
  id: string;
  handle: string;
  display_name: string;
  avatar_url: string;
  created_at: string;
  providers: Array<{ provider: string; login: string }>;
};

export const PLAYER_NAME_MAX_LENGTH = 24;

// The name a player chose for the leaderboard. OAuth logins keep refreshing users.display_name
// from the provider, so the chosen name lives in its own column and wins whenever it is set.
const SHOWN_NAME = "COALESCE(NULLIF(users.player_name, ''), users.display_name)";

export function normalizePlayerName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.normalize("NFC").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "").replace(/\s+/gu, " ").trim();
  const length = [...name].length;
  return length >= 1 && length <= PLAYER_NAME_MAX_LENGTH ? name : null;
}

export async function getUser(userId: string, database = getDatabase()): Promise<PublicUser | null> {
  const row = (await database.execute({ sql: `
    SELECT id, handle, ${SHOWN_NAME} AS display_name, avatar_url, created_at
    FROM users WHERE id = ? AND disabled_at IS NULL
  `, args: [userId] })).rows[0] as unknown as Omit<PublicUser, "providers"> | undefined;
  if (!row) return null;
  const identities = (await database.execute({ sql: `
    SELECT provider, provider_login AS login FROM oauth_identities
    WHERE user_id = ? ORDER BY created_at
  `, args: [userId] })).rows as unknown as Array<{ provider: string; login: string }>;
  return { ...row, providers: identities };
}

function normalizeHandle(login: string): string {
  return String(login || "player").trim().toLowerCase().replace(HANDLE_PATTERN, "-").replace(/^[-_]+|[-_]+$/gu, "").slice(0, 28) || "player";
}

async function availableHandle(database: Transaction, login: string, providerUserId: string): Promise<string> {
  const base = normalizeHandle(login);
  const suffix = providerUserId.slice(-6).toLowerCase();
  let candidate = base;
  let index = 0;
  while ((await database.execute({ sql: "SELECT 1 FROM users WHERE handle = ?", args: [candidate] })).rows.length) {
    index += 1;
    const tail = index === 1 ? suffix : `${suffix}-${index}`;
    candidate = `${base.slice(0, Math.max(1, 31 - tail.length))}-${tail}`;
  }
  return candidate;
}

export async function upsertOAuthUser(input: {
  provider: string;
  providerUserId: string;
  providerLogin: string;
  displayName: string;
  avatarUrl: string;
}, database = getDatabase()): Promise<PublicUser> {
  const transaction = await database.transaction("write");
  let userId: string;
  try {
    const identity = (await transaction.execute({
      sql: "SELECT user_id FROM oauth_identities WHERE provider = ? AND provider_user_id = ?",
      args: [input.provider, input.providerUserId],
    })).rows[0];
    userId = identity ? String(identity.user_id) : id();
    if (identity) {
      await transaction.batch([
        { sql: "UPDATE users SET display_name = ?, avatar_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
          args: [input.displayName, input.avatarUrl, userId] },
        { sql: `UPDATE oauth_identities SET provider_login = ?, provider_avatar_url = ?, updated_at = CURRENT_TIMESTAMP
                WHERE provider = ? AND provider_user_id = ?`,
          args: [input.providerLogin, input.avatarUrl, input.provider, input.providerUserId] },
      ]);
    } else {
      const handle = await availableHandle(transaction, input.providerLogin, input.providerUserId);
      await transaction.batch([
        { sql: "INSERT INTO users (id, handle, display_name, avatar_url) VALUES (?, ?, ?, ?)",
          args: [userId, handle, input.displayName, input.avatarUrl] },
        { sql: `INSERT INTO oauth_identities (id, user_id, provider, provider_user_id, provider_login, provider_avatar_url)
                VALUES (?, ?, ?, ?, ?, ?)`,
          args: [id(), userId, input.provider, input.providerUserId, input.providerLogin, input.avatarUrl] },
      ]);
    }
    await transaction.commit();
  } finally {
    transaction.close();
  }
  const user = await getUser(userId, database);
  if (!user) throw new Error("OAuth user was not persisted");
  return user;
}

export function validateRooms(rooms: RecordedRoom[], allowedRoutes: Readonly<Record<string, readonly [string, string]>>): RecordedRoom[] {
  if (!rooms.length) throw new ReplayParseError("The replay contains no usable rooms");
  if (rooms.length > 8) throw new ReplayParseError("Too many rooms in a single upload");
  for (const room of rooms) {
    const route = allowedRoutes[room.key.sceneName];
    if (!route || route[0] !== room.key.entryFromScene || route[1] !== room.key.exitToScene) {
      throw new ReplayParseError(`Invalid replay room route: ${room.key.sceneName}`);
    }
    if (!Number.isFinite(room.totalTime) || room.totalTime <= 0 || room.totalTime > MAX_ROOM_SECONDS) {
      throw new ReplayParseError(`Invalid replay room time: ${room.key.sceneName}`);
    }
    if (room.frames.length < 2 || room.frames.length > MAX_ROOM_FRAMES) {
      throw new ReplayParseError(`Invalid replay frame count: ${room.key.sceneName}`);
    }
    validateRoomRecording(room);
  }
  return rooms;
}

function serializeStates(states: FrameState[]): string {
  return JSON.stringify(states.map((state) => ({
    x: state.x, y: state.y, facing_right: state.facingRight,
    anim_clip: state.animClip, anim_frame: state.animFrame, action: state.action,
  })));
}

function serializeActions(actions: ActionSegment[]): string {
  return JSON.stringify(actions.map((segment) => ({
    start_frame: segment.startFrame, end_frame: segment.endFrame,
    action: segment.action, clip: segment.clip,
  })));
}

export async function storeUpload(input: {
  userId: string;
  originalFilename: string;
  rooms: RecordedRoom[];
  gameVersion: string;
  /** Already normalized with normalizePlayerName; updates the uploader's leaderboard name. */
  playerName?: string;
}, database = getDatabase()) {
  const uploadId = id();
  const runIds: string[] = [];
  const statements: InStatement[] = [];
  if (input.playerName) {
    statements.push({
      sql: "UPDATE users SET player_name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      args: [input.playerName, input.userId],
    });
  }
  statements.push({
    sql: "INSERT INTO replay_uploads (id, user_id, original_filename, game_version) VALUES (?, ?, ?, ?)",
    args: [uploadId, input.userId, input.originalFilename, input.gameVersion],
  });
  for (const room of input.rooms) {
    const runId = id();
    runIds.push(runId);
    statements.push({
      sql: `INSERT INTO replay_room_runs (
        id, upload_id, user_id, scene_name, entry_from_scene, exit_to_scene,
        total_time, frame_count, frames_json, states_json, actions_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [runId, uploadId, input.userId, room.key.sceneName, room.key.entryFromScene,
        room.key.exitToScene, String(room.totalTime), room.frames.length, JSON.stringify(room.frames),
        serializeStates(room.frameStates), serializeActions(room.actionSequence)],
    });
  }
  await database.batch(statements, "write");
  return { upload_id: uploadId, run_ids: runIds, room_count: runIds.length };
}

export async function listLeaderboard(sceneName: string, limit = 100, database = getDatabase()) {
  const rows = (await database.execute({ sql: `
    WITH ranked AS (
      SELECT runs.id, runs.user_id, runs.total_time, runs.frame_count,
             runs.entry_from_scene, runs.exit_to_scene, runs.created_at, ROW_NUMBER() OVER (
        PARTITION BY runs.user_id ORDER BY runs.total_time ASC, runs.created_at ASC
      ) AS user_rank
      FROM replay_room_runs AS runs WHERE runs.scene_name = ?
    )
    SELECT ranked.id, printf('%!.17g', ranked.total_time) AS total_time, ranked.frame_count, ranked.entry_from_scene,
           ranked.exit_to_scene, ranked.created_at, users.id AS user_id, users.handle,
           ${SHOWN_NAME} AS display_name, users.avatar_url,
           COALESCE((SELECT provider FROM oauth_identities
             WHERE oauth_identities.user_id = users.id ORDER BY created_at LIMIT 1), '') AS provider
    FROM ranked JOIN users ON users.id = ranked.user_id
    WHERE ranked.user_rank = 1 AND users.disabled_at IS NULL
    ORDER BY ranked.total_time ASC, users.handle ASC LIMIT ?
  `, args: [sceneName, Number.isFinite(limit) ? Math.max(1, Math.min(Math.trunc(limit), 100)) : 100] })).rows as Array<Record<string, string | number>>;
  return rows.map((row, index) => ({
    rank: index + 1,
    run_id: row.id,
    total_time: Number(row.total_time),
    frame_count: Number(row.frame_count),
    entry_from_scene: row.entry_from_scene,
    exit_to_scene: row.exit_to_scene,
    created_at: row.created_at,
    user: {
      id: row.user_id, handle: row.handle, display_name: row.display_name,
      avatar_url: row.avatar_url, provider: row.provider,
    },
  }));
}

export async function getReplay(runId: string, database = getDatabase()) {
  const row = (await database.execute({ sql: `
    SELECT runs.id, runs.user_id, runs.scene_name, runs.entry_from_scene, runs.exit_to_scene,
           printf('%!.17g', runs.total_time) AS total_time, runs.frame_count,
           runs.frames_json, runs.states_json, runs.actions_json, runs.created_at,
           users.handle, ${SHOWN_NAME} AS display_name, users.avatar_url
    FROM replay_room_runs AS runs JOIN users ON users.id = runs.user_id
    WHERE runs.id = ? AND users.disabled_at IS NULL
  `, args: [runId] })).rows[0] as Record<string, string | number> | undefined;
  if (!row) return null;
  return {
    run_id: row.id,
    scene_name: row.scene_name,
    entry_from_scene: row.entry_from_scene,
    exit_to_scene: row.exit_to_scene,
    total_time: Number(row.total_time),
    frame_count: Number(row.frame_count),
    frames: JSON.parse(String(row.frames_json)),
    frame_states: JSON.parse(String(row.states_json)),
    action_sequence: JSON.parse(String(row.actions_json)),
    player_name: row.display_name,
    user: { id: row.user_id, handle: row.handle, display_name: row.display_name, avatar_url: row.avatar_url },
    created_at: row.created_at,
  };
}

export async function listUserUploads(userId: string, database = getDatabase()) {
  return (await database.execute({ sql: `
    SELECT uploads.id, uploads.original_filename, uploads.game_version, uploads.created_at,
           COUNT(runs.id) AS room_count
    FROM replay_uploads AS uploads LEFT JOIN replay_room_runs AS runs ON runs.upload_id = uploads.id
    WHERE uploads.user_id = ? GROUP BY uploads.id ORDER BY uploads.created_at DESC
  `, args: [userId] })).rows;
}

export async function deleteUpload(uploadId: string, userId: string, database = getDatabase()): Promise<boolean> {
  return (await database.execute({
    sql: "DELETE FROM replay_uploads WHERE id = ? AND user_id = ?", args: [uploadId, userId],
  })).rowsAffected > 0;
}
