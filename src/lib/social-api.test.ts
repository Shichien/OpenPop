import { afterEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { HttpError } from "./http-error";
import { requireUser } from "@/lib/auth";
import { deleteUpload, getReplay, getUser, listLeaderboard, listUserUploads, storeUpload } from "@/lib/database";
import { readReplayUpload, deleteReplayUpload } from "@/lib/r2";
import { leaderboard, removeUpload, replay, uploadReplay, uploads } from "./social-api";

vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/database", () => ({
  deleteUpload: vi.fn(), getReplay: vi.fn(), getUser: vi.fn(), listLeaderboard: vi.fn(),
  listUserUploads: vi.fn(), storeUpload: vi.fn(), normalizePlayerName: vi.fn(),
  PLAYER_NAME_MAX_LENGTH: 24, validateRooms: (rooms: unknown) => rooms,
}));
vi.mock("@/lib/r2", () => ({ readReplayUpload: vi.fn(), deleteReplayUpload: vi.fn() }));
vi.mock("@/lib/replay", () => ({ parseUpload: () => [], ReplayParseError: class extends Error {} }));
afterEach(() => vi.resetAllMocks());

it("waits for remote leaderboard and replay results before producing JSON", async () => {
  vi.mocked(listLeaderboard).mockResolvedValue([{ rank: 1 }] as never);
  const board = await leaderboard("White_Palace_18", new NextRequest("https://pop.test/api/social/leaderboards/White_Palace_18"));
  expect(await board.json()).toEqual({ scene_name: "White_Palace_18", runs: [{ rank: 1 }] });
  vi.mocked(getReplay).mockResolvedValue({ run_id: "run" } as never);
  expect(await (await replay("run")).json()).toEqual({ replay: { run_id: "run" } });
  vi.mocked(getReplay).mockResolvedValue(null);
  expect((await replay("missing")).status).toBe(404);
});

it("waits for remote upload listings and checks the resolved delete result", async () => {
  vi.mocked(requireUser).mockResolvedValue({ id: "user" } as never);
  vi.mocked(listUserUploads).mockResolvedValue([{ id: "upload" }] as never);
  const request = new NextRequest("https://pop.test/api/social/uploads");
  expect(await (await uploads(request)).json()).toEqual({ uploads: [{ id: "upload" }] });
  vi.mocked(deleteUpload).mockResolvedValue(false);
  expect((await removeUpload(request, "missing")).status).toBe(404);
  vi.mocked(deleteUpload).mockResolvedValue(true);
  expect(await (await removeUpload(request, "upload")).json()).toEqual({ ok: true });
});

it("returns the persisted upload after an asynchronous save", async () => {
  vi.mocked(requireUser).mockResolvedValue({ id: "user" } as never);
  const saved = { upload_id: "upload", run_ids: ["run"], room_count: 1 };
  vi.mocked(storeUpload).mockResolvedValue(saved);
  vi.mocked(getUser).mockResolvedValue({ id: "user", display_name: "Knight" } as never);
  const form = new FormData();
  form.set("replay_file", new File(["replay"], "run.rtmc"));
  const response = await uploadReplay(new NextRequest("https://pop.test/api/social/replays", { method: "POST", body: form }));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ upload: saved });
});

it("validates a directly uploaded file and removes its temporary object", async () => {
  vi.mocked(requireUser).mockResolvedValue({ id: "user" } as never);
  vi.mocked(readReplayUpload).mockResolvedValue({ filename: "run.rtmc", content: Buffer.from("replay"), key: "replay-incoming/user/one" });
  vi.mocked(storeUpload).mockResolvedValue({ upload_id: "upload", run_ids: ["run"], room_count: 1 });
  const response = await uploadReplay(new NextRequest("https://pop.test/api/social/replays", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ upload_token: "signed-token" }),
  }));
  expect(response.status).toBe(200);
  expect(readReplayUpload).toHaveBeenCalledWith("user", "signed-token");
  expect(deleteReplayUpload).toHaveBeenCalledWith("replay-incoming/user/one");
});

it("returns a readable JSON error when a correctly signed upload permission expires", async () => {
  vi.mocked(requireUser).mockResolvedValue({ id: "user" } as never);
  vi.mocked(readReplayUpload).mockRejectedValue(new HttpError("Upload permission expired. Please upload the file again.", 410));
  const response = await uploadReplay(new NextRequest("https://pop.test/api/social/replays", {
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({upload_token:"expired"}),
  }));
  expect(response.status).toBe(410);
  expect((await response.json()).detail).toContain("expired");
  expect(storeUpload).not.toHaveBeenCalled();
});
it("rejects a debug-assisted attempt before it reaches the leaderboard", async () => {
  vi.mocked(requireUser).mockResolvedValue({ id: "user" } as never);
  vi.mocked(readReplayUpload).mockResolvedValue({ filename:"run.rtmc",content:Buffer.from("recording"),key:"replay-incoming/user/assisted" });
  const response = await uploadReplay(new NextRequest("https://pop.test/api/social/replays", {
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({upload_token:"signed",assisted:true}),
  }));
  expect(response.status).toBe(422);
  expect(storeUpload).not.toHaveBeenCalled();
  expect(deleteReplayUpload).toHaveBeenCalledWith("replay-incoming/user/assisted");
});
it("keeps authentication errors as JSON rather than an empty server response", async () => {
  vi.mocked(requireUser).mockRejectedValue(new HttpError("Sign in first",401));
  const response = await uploadReplay(new NextRequest("https://pop.test/api/social/replays",{method:"POST"}));
  expect(response.status).toBe(401);
  expect(await response.json()).toEqual({detail:"Sign in first"});
});
