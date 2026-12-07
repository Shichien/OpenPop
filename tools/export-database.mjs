import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { connectDatabase } from "../src/lib/database-client.ts";

const root = resolve(process.env.POP_PROJECT_ROOT || process.cwd());
const source = resolve(root, process.env.POP_DATABASE_PATH || "data/replays.sqlite3");
const destination = resolve(root, process.argv[2] || "data/turso-import.sqlite3");
if (!existsSync(source)) throw new Error("本地数据库不存在，无法导出。");
if (existsSync(destination)) throw new Error("导出目标已存在，请指定一个新的文件名。");
const database = connectDatabase(source);
try {
  // VACUUM INTO makes a consistent snapshot including committed WAL data.
  await database.execute({ sql: "VACUUM INTO ?", args: [destination] });
  console.log(`已导出本地数据：${destination}`);
} finally {
  database.close();
}
