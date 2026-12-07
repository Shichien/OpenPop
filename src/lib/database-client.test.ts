import { afterEach, expect, it, vi } from "vitest";
import { connectDatabase } from "./database-client";

afterEach(() => { vi.unstubAllEnvs(); });

it("uses HTTP for Turso without creating a local database", () => {
  vi.stubEnv("TURSO_DATABASE_URL", "libsql://test-database.turso.io");
  vi.stubEnv("TURSO_AUTH_TOKEN", "test-token");
  vi.stubEnv("VERCEL", "1");
  const database = connectDatabase();
  expect(database.protocol).toBe("http");
  database.close();
});

it("requires the remote token instead of silently using local storage", () => {
  vi.stubEnv("TURSO_DATABASE_URL", "libsql://test-database.turso.io");
  vi.stubEnv("TURSO_AUTH_TOKEN", "");
  expect(() => connectDatabase()).toThrow("TURSO_AUTH_TOKEN");
});

it("requires Turso configuration on Vercel", () => {
  vi.stubEnv("TURSO_DATABASE_URL", "");
  vi.stubEnv("VERCEL", "1");
  expect(() => connectDatabase()).toThrow("TURSO_DATABASE_URL");
});
