import "server-only";

import type { NextRequest } from "next/server";

import { requireUser } from "@/lib/auth";
import { PRACTICE_ROOMS, PRACTICE_ROUTES } from "@/lib/constants";
import {
  deleteUpload,
  getReplay,
  listLeaderboard,
  listUserUploads,
  normalizePlayerName,
  PLAYER_NAME_MAX_LENGTH,
  storeUpload,
  validateRooms,
} from "@/lib/database";
import { readReplayUpload, deleteReplayUpload } from "@/lib/r2";
import { HttpError } from "@/lib/http-error";
import { parseUpload, ReplayParseError } from "@/lib/replay";
import { errorJson, noStoreJson } from "@/lib/responses";

export async function uploadReplay(request: NextRequest) {
  try {
    const user = await requireUser(request);
    let filename: string;
    let content: Buffer;
    let gameVersion: string;
    let rawPlayerName: unknown;
    let assisted = false;
    if (request.headers.get("content-type")?.includes("application/json")) {
      let payload;
      try { payload = await request.json(); } catch { return errorJson("Invalid upload request", 400); }
      if (typeof payload?.upload_token !== "string") return errorJson("Invalid replay upload", 400);
      const uploaded = await readReplayUpload(user.id, payload.upload_token);
      filename = uploaded.filename;
      content = uploaded.content;
      gameVersion = String(payload.game_version || "");
      rawPlayerName = payload.player_name;
      assisted = payload.assisted === true;
      // Consume the staging object before writing a score. Cleanup failure must never make a saved
      // score look unsuccessful to the browser or cause a duplicate on retry.
      await deleteReplayUpload(uploaded.key);
    } else {
      const form = await request.formData();
      const file = form.get("replay_file");
      if (!(file instanceof File) || file.size <= 0) return errorJson("The uploaded file is empty", 400);
      if (file.size > 16 * 1024 * 1024) return errorJson("The replay file is larger than 16 MB", 413);
      filename = file.name || "replay.json";
      content = Buffer.from(await file.arrayBuffer());
      gameVersion = String(form.get("game_version") || "");
      rawPlayerName = form.get("player_name");
    }
    if (assisted) return errorJson("Debug-assisted recordings can be exported, but cannot be submitted to the leaderboard", 422);
    const playerName = rawPlayerName == null ? undefined : normalizePlayerName(rawPlayerName);
    if (playerName === null) return errorJson(`The name must be 1–${PLAYER_NAME_MAX_LENGTH} characters`, 400);
    const rooms = validateRooms(parseUpload(filename, content), PRACTICE_ROUTES);
    const upload = await storeUpload({ userId: user.id, originalFilename: filename, rooms,
      gameVersion: gameVersion.trim().slice(0, 32), playerName });
    return noStoreJson({ upload });
  } catch (error) {
    if (error instanceof HttpError) return errorJson(error.message, error.status);
    if (error instanceof ReplayParseError) return errorJson(error.message, 422);
    console.error("Replay upload failed", error);
    return errorJson("Could not save the recording. Please try uploading again.", 503);
  }
}

export async function leaderboard(sceneName: string, request: NextRequest) {
  if (!PRACTICE_ROOMS.includes(sceneName)) return errorJson("This room is not on the Path of Pain leaderboard", 404);
  const limit = Number(request.nextUrl.searchParams.get("limit") || 100);
  return noStoreJson({ scene_name: sceneName, runs: await listLeaderboard(sceneName, limit) });
}

export async function replay(runId: string) {
  const value = await getReplay(runId);
  return value ? noStoreJson({ replay: value }) : errorJson("Replay not found", 404);
}

export async function uploads(request: NextRequest) {
  try {
    const user = await requireUser(request);
    return noStoreJson({ uploads: await listUserUploads(user.id) });
  } catch (error) {
    if (error instanceof HttpError) return errorJson(error.message, error.status);
    console.error("Could not read or remove uploads", error);
    return errorJson("Upload records are temporarily unavailable. Please try again.", 503);
  }
}

export async function removeUpload(request: NextRequest, uploadId: string) {
  try {
    const user = await requireUser(request);
    return await deleteUpload(uploadId, user.id)
      ? noStoreJson({ ok: true })
      : errorJson("Upload not found", 404);
  } catch (error) {
    if (error instanceof HttpError) return errorJson(error.message, error.status);
    console.error("Could not read or remove uploads", error);
    return errorJson("Upload records are temporarily unavailable. Please try again.", 503);
  }
}
