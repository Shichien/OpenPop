import { gzipSync, inflateRawSync } from "node:zlib";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { POST } from "@/app/api/practice/replay/export/route";
import { parseUpload } from "@/lib/replay";

function request(body: unknown) {
  return new NextRequest("http://localhost/api/practice/replay/export", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("practice replay export", () => {
  it("encodes a valid recorded room", async () => {
    const response = await POST(request({
      format: "original-practice-replay-v1",
      gameVersion: "1.5.12620",
      sceneName: "White_Palace_18",
      entryFromScene: "White_Palace_06",
      exitToScene: "White_Palace_17",
      totalTime: 0.1,
      frames: [
        { elapsed: 0, x: 1, y: 2, facingRight: true, animClip: "Idle", animFrame: 0 },
        { elapsed: 0.1, x: 1.2, y: 2, facingRight: true, animClip: "Run", animFrame: 1 },
      ],
    }));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.filename).toBe("Room1-0.100s.json");
    expect(payload.frameCount).toBe(2);
    expect(payload.replayJson.entries).toHaveLength(1);
    const entry = payload.replayJson.entries[0];
    expect(entry).toMatchObject({
      sceneName: "White_Palace_18", entryFromScene: "White_Palace_06",
      exitToScene: "White_Palace_17", totalTime: 0.1,
    });
    expect(inflateRawSync(Buffer.from(entry.data, "base64")).subarray(0, 4).toString()).toBe("RTM3");
    const [room] = parseUpload(payload.filename, Buffer.from(JSON.stringify(payload.replayJson)));
    expect(room.key).toEqual({
      sceneName: "White_Palace_18",
      entryFromScene: "White_Palace_06",
      exitToScene: "White_Palace_17",
    });
    expect(room.frames).toHaveLength(2);
  });

  it("rejects a room with the wrong route", async () => {
    const response = await POST(request({
      format: "original-practice-replay-v1",
      gameVersion: "1.5.12620",
      sceneName: "White_Palace_18",
      entryFromScene: "White_Palace_17",
      exitToScene: "White_Palace_19",
      totalTime: 0.1,
      frames: [
        { elapsed: 0, x: 1, y: 2, facingRight: true, animClip: "Idle", animFrame: 0 },
        { elapsed: 0.1, x: 1.2, y: 2, facingRight: true, animClip: "Run", animFrame: 1 },
      ],
    }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ detail: "Invalid replay room route" });
  });

  it("preserves the official split time instead of shortening it to the last sampled frame", async () => {
    const response = await POST(request({
      format: "original-practice-replay-v1", gameVersion: "1.5.12620",
      sceneName: "White_Palace_20", entryFromScene: "White_Palace_19", exitToScene: "White_Palace_06",
      totalTime: 12.345, playerName: "Alex",
      frames: [
        { elapsed: 0, x: 281, y: 122, facingRight: true },
        { elapsed: 12.333333333333334, x: 282, y: 122, facingRight: true },
      ],
    }));
    const payload = await response.json();
    expect(response.status).toBe(200);
    expect(payload.totalTime).toBe(12.345);
    expect(payload.filename).toBe("Alex-Room4-12.345s.json");
    const [room] = parseUpload(payload.filename, Buffer.from(JSON.stringify(payload.replayJson)));
    expect(room.totalTime).toBeCloseTo(12.345, 4);
  });

  it("rejects a score shorter than its recording", async () => {
    const response = await POST(request({
      format: "original-practice-replay-v1", gameVersion: "1.5.12620",
      sceneName: "White_Palace_18", entryFromScene: "White_Palace_06", exitToScene: "White_Palace_17",
      totalTime: 1,
      frames: [
        { elapsed: 0, x: 1, y: 2, facingRight: true },
        { elapsed: 2, x: 2, y: 2, facingRight: true },
      ],
    }));
    expect(response.status).toBe(400);
  });
});

it("accepts compressed browser recordings", async () => {
  const body = { format: "original-practice-replay-v1", gameVersion: "1.5.12620",
    sceneName: "White_Palace_18", entryFromScene: "White_Palace_06", exitToScene: "White_Palace_17", totalTime: 1,
    frames: [{ elapsed: 0, x: 1, y: 2, facingRight: true }, { elapsed: 1, x: 2, y: 2, facingRight: true }] };
  const response = await POST(new NextRequest("http://localhost/api/practice/replay/export", {
    method: "POST", headers: { "Content-Type": "application/json", "Content-Encoding": "gzip" }, body: new Uint8Array(gzipSync(JSON.stringify(body))),
  }));
  expect(response.status).toBe(200);
  expect((await response.json()).frameCount).toBe(2);
});
