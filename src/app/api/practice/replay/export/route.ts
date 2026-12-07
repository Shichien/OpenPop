import { gunzipSync } from "node:zlib";
import { NextRequest } from "next/server";
import { z } from "zod";

import { PRACTICE_ROOMS, PRACTICE_ROUTES } from "@/lib/constants";
import { buildActionSequence, classifyAction, encodeReplayModJson, ReplayParseError, type RecordedRoom } from "@/lib/replay";
import { errorJson, noStoreJson } from "@/lib/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const frameSchema = z.object({
  elapsed: z.number().finite(),
  x: z.number().finite().min(-327.68).max(327.67),
  y: z.number().finite().min(-327.68).max(327.67),
  facingRight: z.boolean(),
  animClip: z.string().default(""),
  animFrame: z.number().finite().default(0),
});

const exportSchema = z.object({
  format: z.literal("original-practice-replay-v1"),
  gameVersion: z.string().min(1).max(32),
  playerName: z.string().max(24).default(""),
  sceneName: z.string(),
  entryFromScene: z.string(),
  exitToScene: z.string(),
  totalTime: z.number().finite().positive().max(3_600),
  frames: z.array(frameSchema).min(2).max(100_000),
});

export async function POST(request: NextRequest) {
  let input: unknown;
  try {
    input = request.headers.get("content-encoding") === "gzip"
      ? JSON.parse(gunzipSync(Buffer.from(await request.arrayBuffer()), { maxOutputLength: 32 * 1024 * 1024 }).toString("utf8"))
      : await request.json();
  } catch {
    return errorJson("Invalid replay recording format or frame data", 400);
  }
  const parsed = exportSchema.safeParse(input);
  if (!parsed.success) return errorJson("Invalid replay recording format or frame data", 400);
  const payload = parsed.data;
  const route = PRACTICE_ROUTES[payload.sceneName];
  if (!route || route[0] !== payload.entryFromScene || route[1] !== payload.exitToScene) {
    return errorJson("Invalid replay room route", 400);
  }

  let previousElapsed = -1;
  for (const frame of payload.frames) {
    if (frame.elapsed <= previousElapsed) return errorJson("Invalid replay frame times", 400);
    previousElapsed = frame.elapsed;
  }
  if (payload.frames.at(-1)!.elapsed > payload.totalTime + 0.000001) {
    return errorJson("Replay frames extend beyond the official room time", 400);
  }
  const clipCount = new Set(payload.frames.filter((frame) => frame.animClip).map((frame) => frame.animClip)).size;
  if (payload.frames[0].elapsed < 0 || clipCount > 255) return errorJson("Invalid replay time or animation data", 400);

  const frameStates = payload.frames.map((frame) => ({
    x: frame.x,
    y: frame.y,
    facingRight: !frame.facingRight,
    animClip: frame.animClip,
    animFrame: Math.max(0, Math.min(Math.trunc(frame.animFrame), 255)),
    action: classifyAction(frame.animClip),
  }));
  const room: RecordedRoom = {
    key: {
      sceneName: payload.sceneName,
      entryFromScene: payload.entryFromScene,
      exitToScene: payload.exitToScene,
    },
    totalTime: payload.totalTime,
    frames: frameStates.map((frame) => [frame.x, frame.y]),
    frameStates,
    actionSequence: buildActionSequence(frameStates),
  };
  let replayJson: ReturnType<typeof encodeReplayModJson>;
  try {
    replayJson = encodeReplayModJson([room]);
  } catch (error) {
    if (error instanceof ReplayParseError) return errorJson(error.message, 400);
    throw error;
  }
  const playerName = payload.playerName.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-").trim().replace(/[. ]+$/g, "");
  const roomName = `Room${PRACTICE_ROOMS.indexOf(payload.sceneName) + 1}`;
  return noStoreJson({
    filename: `${playerName ? `${playerName}-` : ""}${roomName}-${room.totalTime.toFixed(3)}s.json`,
    replayJson,
    sceneName: payload.sceneName,
    totalTime: room.totalTime,
    frameCount: room.frames.length,
  });
}
