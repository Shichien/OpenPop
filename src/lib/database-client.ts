import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createClient, type Client } from "@libsql/client";
import { createClient as createRemoteClient } from "@libsql/client/web";

export function connectDatabase(localPath?: string): Client {
  const url = String(process.env.TURSO_DATABASE_URL || "").trim();
  if (localPath === undefined && url) {
    if (!["libsql:", "https:"].includes(new URL(url).protocol)) {
      throw new Error("TURSO_DATABASE_URL must use libsql:// or https://");
    }
    const authToken = String(process.env.TURSO_AUTH_TOKEN || "").trim();
    if (!authToken) throw new Error("TURSO_AUTH_TOKEN is required for Turso");
    return createRemoteClient({ url, authToken });
  }
  if (localPath === undefined && process.env.VERCEL) {
    throw new Error("Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN before deploying to Vercel");
  }
  const projectRoot = resolve(/* turbopackIgnore: true */ process.env.POP_PROJECT_ROOT || process.cwd());
  const path = localPath ?? resolve(projectRoot, process.env.POP_DATABASE_PATH || "data/replays.sqlite3");
  if (path === ":memory:") return createClient({ url: "file::memory:" });
  const absolutePath = resolve(projectRoot, path);
  mkdirSync(dirname(absolutePath), { recursive: true });
  return createClient({ url: pathToFileURL(absolutePath).href, timeout: 5000 });
}
