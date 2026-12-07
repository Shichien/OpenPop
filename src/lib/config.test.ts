import { afterEach, expect, it, vi } from "vitest";
import { resolve } from "node:path";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

it("keeps game assets and relative database paths in the project when standalone changes its working directory", async () => {
  const root = resolve("project-fixture");
  vi.spyOn(process, "cwd").mockReturnValue(resolve(root, ".next", "standalone"));
  vi.stubEnv("POP_PROJECT_ROOT", root);
  vi.stubEnv("POP_DATABASE_PATH", "data/replays.sqlite3");
  vi.resetModules();
  const config = await import("@/lib/config");
  expect(config.unityBuildDirectory).toBe(resolve(root, "runtime", "unity-webgl"));
  expect(config.databasePath).toBe(resolve(root, "data", "replays.sqlite3"));
  expect(config.dataDirectory).toBe(resolve(root, "data"));
});

it("honors an absolute database location independently of the project directory", async () => {
  const database = resolve("persistent-volume", "replays.sqlite3");
  vi.stubEnv("POP_PROJECT_ROOT", resolve("project-fixture"));
  vi.stubEnv("POP_DATABASE_PATH", database);
  vi.resetModules();
  const config = await import("@/lib/config");
  expect(config.databasePath).toBe(database);
});
it("uses the configured session secret without touching the read-only deployment directory", async () => {
  // Any attempt to create package.json/data fails because package.json is a file.
  vi.stubEnv("POP_PROJECT_ROOT", resolve("package.json"));
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("SESSION_SECRET", "configured-session-secret");
  const config = await import("@/lib/config");
  expect(new TextDecoder().decode(config.sessionSecret())).toBe("configured-session-secret");
});

it("requires a fixed session secret on Vercel", async () => {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("SESSION_SECRET", "");
  const config = await import("@/lib/config");
  expect(() => config.sessionSecret()).toThrow("SESSION_SECRET");
});
