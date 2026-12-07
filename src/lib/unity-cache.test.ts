import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const workerSource = readFileSync(new URL("../../public/unity-cache-sw.js", import.meta.url), "utf8");
const assetUrl = "https://assets.example/unity-practice-builds/version/Build/game.data.br";

function worker(fetchAsset: (request: Request) => Promise<Response>) {
  const handlers = new Map<string, (event: unknown) => void>();
  const entries = new Map<string, Response>();
  const cache = {
    match: async (request: Request) => entries.get(request.url)?.clone(),
    put: async (request: Request, response: Response) => {
      // Consume the body just as Cache Storage does, to catch reused response streams.
      entries.set(request.url, new Response(await response.arrayBuffer(), { status: response.status }));
    },
  };
  runInNewContext(workerSource, {
    self: { location: { origin: "https://example.com" }, addEventListener: (type: string, handler: (event: unknown) => void) => handlers.set(type, handler) },
    caches: { open: async () => cache }, fetch: fetchAsset, URL, Request, Map, Promise,
  });
  function request(url = assetUrl, method = "GET") {
    const writes: Promise<unknown>[] = [];
    let response: Promise<Response> | undefined;
    handlers.get("fetch")!({
      request: new Request(url, { method }),
      waitUntil: (write: Promise<unknown>) => writes.push(write),
      respondWith: (result: Promise<Response>) => { response = result; },
    });
    return { response, writes };
  }
  return { request, entries };
}

describe("Unity asset cache", () => {
  it("shares concurrent downloads before response headers arrive and keeps each body readable", async () => {
    let finish!: (response: Response) => void;
    const fetchAsset = vi.fn((_request: Request) => new Promise<Response>((resolve) => { finish = resolve; }));
    const { request, entries } = worker(fetchAsset);
    const first = request();
    const second = request();
    await vi.waitFor(() => expect(fetchAsset).toHaveBeenCalledTimes(1));
    expect(fetchAsset.mock.calls[0][0].mode).toBe("cors");
    expect(fetchAsset.mock.calls[0][0].credentials).toBe("omit");
    finish(new Response("game bytes"));
    const responses = await Promise.all([first.response!, second.response!]);
    expect(await Promise.all(responses.map((response) => response.text()))).toEqual(["game bytes", "game bytes"]);
    await Promise.all([...first.writes, ...second.writes]);
    expect(entries.size).toBe(1);
    expect(await (await request().response!).text()).toBe("game bytes");
    expect(fetchAsset).toHaveBeenCalledTimes(1);
  });

  it("does not store failed responses and downloads again on a later request", async () => {
    const fetchAsset = vi.fn().mockResolvedValueOnce(new Response("missing", { status: 404 }))
      .mockResolvedValueOnce(new Response("game bytes"));
    const { request, entries } = worker(fetchAsset);
    const failed = request();
    expect((await failed.response!).status).toBe(404);
    await Promise.all(failed.writes);
    expect(entries.size).toBe(0);
    const next = request();
    expect(await (await next.response!).text()).toBe("game bytes");
    await Promise.all(next.writes);
    expect(fetchAsset).toHaveBeenCalledTimes(2);
  });

  it("leaves API requests, mutable scripts and writes outside the game cache", () => {
    const fetchAsset = vi.fn();
    const { request } = worker(fetchAsset);
    expect(request("https://example.com/api/auth/me").response).toBeUndefined();
    expect(request("https://example.com/static/unity-practice.js").response).toBeUndefined();
    expect(request(assetUrl, "POST").response).toBeUndefined();
    expect(fetchAsset).not.toHaveBeenCalled();
  });
});
