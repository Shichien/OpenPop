import { describe, expect, it, vi } from "vitest";
// @ts-expect-error Browser ES module intentionally ships without compilation.
import { createPracticeProfileStore, emptyProfile } from "../../public/static/practice-profile.js";
function storage() {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) };
}
describe("browser practice persistence", () => {
  it("retains guest slots and assists across a new browser store without uploading", async () => {
    const local = storage();
    const fetch = vi.fn(async () => Response.json({ userId: null, profile: null }));
    const first = createPracticeProfileStore("1.5.12620", { fetch, storage: local });
    await first.load(); const saved = { ...emptyProfile(), selected: 5, noclip: true };
    await first.save(saved);
    expect(await createPracticeProfileStore("1.5.12620", { fetch, storage: local }).load()).toEqual(saved);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("preserves failed account saves across refresh and retries only for that account", async () => {
    const local = storage(); const onError = vi.fn();
    const saved = { ...emptyProfile(), infiniteSoul: true };
    const first = createPracticeProfileStore("1.5.12620", { storage: local, onError, fetch: async (_url: string, options: RequestInit) => options?.method === "PUT" ? Response.json({ detail: "offline" }, { status: 503 }) : Response.json({ userId: "alice", profile: null }) });
    await first.load(); await expect(first.save(saved)).rejects.toThrow("offline");
    const bobFetch = vi.fn(async () => Response.json({ userId: "bob", profile: null }));
    expect(await createPracticeProfileStore("1.5.12620", { storage: local, fetch: bobFetch }).load()).toEqual(emptyProfile());
    expect(bobFetch).toHaveBeenCalledTimes(1);
    const aliceFetch = vi.fn(async (_url: string, options: RequestInit) => options?.method === "PUT" ? Response.json({ saved: true }) : Response.json({ userId: "alice", profile: null }));
    expect(await createPracticeProfileStore("1.5.12620", { storage: local, fetch: aliceFetch }).load()).toEqual(saved);
    expect(aliceFetch).toHaveBeenCalledTimes(2);
  });
  it("serializes account writes and removes pending data only after the latest save", async () => {
    const local = storage(); const sent: number[] = [];
    let release!: () => void;
    const blocked = new Promise<void>(resolve => { release = resolve; });
    const store = createPracticeProfileStore("1.5.12620", { storage: local, fetch: async (_url: string, options: RequestInit) => {
      if (!options?.method) return Response.json({ userId: "alice", profile: null });
      const body = JSON.parse(String(options.body)); sent.push(body.profile.selected);
      if (body.profile.selected === 1) await blocked;
      return Response.json({ saved: true });
    }});
    await store.load(); const first = store.save({ ...emptyProfile(), selected: 1 });
    const second = store.save({ ...emptyProfile(), selected: 2 });
    await Promise.resolve(); expect(sent).toEqual([1]);
    release(); await Promise.all([first, second]); expect(sent).toEqual([1, 2]);
    expect(local.getItem("openpop-practice:pending:alice:1.5.12620:v1")).toBeNull();
  });
});
