import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ currentUser: vi.fn(), load: vi.fn(), save: vi.fn() }));
vi.mock("@/lib/auth", () => ({ currentUser: mocks.currentUser }));
vi.mock("@/lib/practice-profile", async importOriginal => ({ ...await importOriginal<typeof import("@/lib/practice-profile")>(), loadPracticeProfile: mocks.load, savePracticeProfile: mocks.save }));
import { GET, PUT } from "./route";
const profile = { schemaVersion: 1, selected: 0, slots: Array(9).fill(null), noclip: false, infiniteHealth: false, infiniteSoul: false };
function put(userId = "alice", origin = "http://localhost") {
  return new NextRequest("http://localhost/api/practice/profile", { method: "PUT", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify({ userId, version: "1.5.12620", profile }) });
}
beforeEach(() => { vi.clearAllMocks(); mocks.currentUser.mockResolvedValue({ id: "alice" }); mocks.load.mockResolvedValue(profile); });
describe("practice profile API", () => {
  it("uses the authenticated account, never a requested user ID", async () => {
    const response = await GET(new NextRequest("http://localhost/api/practice/profile?version=1.5.12620&userId=bob"));
    expect(await response.json()).toEqual({ userId: "alice", profile });
    expect(mocks.load).toHaveBeenCalledWith("alice", "1.5.12620");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
  it("rejects cross-origin writes and account changes", async () => {
    expect((await PUT(put("alice", "https://other.example"))).status).toBe(403);
    expect((await PUT(put("bob"))).status).toBe(409);
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("returns guest identity and rejects anonymous writes", async () => {
    mocks.currentUser.mockResolvedValue(null);
    expect(await (await GET(new NextRequest("http://localhost/api/practice/profile?version=1.5.12620"))).json()).toEqual({ userId: null, profile: null });
    expect((await PUT(put())).status).toBe(401);
    expect(mocks.load).not.toHaveBeenCalled();
  });
  it("rejects JSON scalars without throwing", async () => {
    const request = new NextRequest("http://localhost/api/practice/profile", { method: "PUT", headers: { origin: "http://localhost", "Content-Type": "application/json" }, body: "null" });
    expect((await PUT(request)).status).toBe(400);
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("saves authenticated validated profiles", async () => {
    expect((await PUT(put())).status).toBe(200);
    expect(mocks.save).toHaveBeenCalledWith("alice", "1.5.12620", profile);
  });
});
