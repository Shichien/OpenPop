import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { connectDatabase } from "../src/lib/database-client.ts";

const verifyOnly = process.argv.includes("--verify");
const sourcePath = resolve(process.argv.slice(2).find(argument => argument !== "--verify") || "data/turso-import.sqlite3");
if (!existsSync(sourcePath)) throw new Error("待迁移的 SQLite 快照不存在。");
if (!process.env.TURSO_DATABASE_URL || !process.env.TURSO_AUTH_TOKEN) {
  throw new Error("请先配置 Turso 地址和读写令牌。");
}
const tables = ["users", "oauth_identities", "replay_uploads", "replay_room_runs", "room_runs", "practice_profiles"];
const source = connectDatabase(sourcePath);
const target = connectDatabase();
try {
  if (target.protocol !== "http") throw new Error("迁移目标必须是远程 Turso 数据库。");
  const statements = [];
  const snapshots = new Map();
  for (const table of tables) {
    const existing = await target.execute(`SELECT 1 FROM ${table} LIMIT 1`);
    if (!verifyOnly && existing.rows.length) throw new Error(`目标表 ${table} 已有数据，停止迁移。`);
    const result = await source.execute(`SELECT * FROM ${table}`);
    snapshots.set(table, result);
    const columns = result.columns.map(column => `"${column}"`).join(", ");
    for (const row of result.rows) {
      statements.push({
        sql: `INSERT INTO ${table} (${columns}) VALUES (${result.columns.map(() => "?").join(", ")})`,
        // Bind numbers as decimal text so JSON float parsing cannot change stored times.
        args: result.columns.map(column => typeof row[column] === "number" ? String(row[column]) : row[column]),
      });
    }
  }
  // All tables move together so references and original IDs remain intact.
  if (!verifyOnly && statements.length) await target.batch(statements, "write");
  for (const table of tables) {
    const columns = snapshots.get(table).columns;
    const info = await source.execute(`PRAGMA table_info(${table})`);
    const numeric = new Set(info.rows.filter(column => /INT|REAL|FLOA|DOUB|NUMERIC/i.test(String(column.type))).map(column => column.name));
    const projection = columns.map(column => numeric.has(column)
      ? `CASE WHEN "${column}" IS NULL THEN NULL ELSE printf('%!.17g', "${column}") END AS "${column}"`
      : `"${column}"`).join(", ");
    const sql = `SELECT ${projection} FROM ${table}`;
    const expected = await source.execute(sql);
    const actual = await target.execute(sql);
    const rows = result => result.rows.map(row => JSON.stringify(columns.map(column => row[column]))).sort();
    if (JSON.stringify(rows(expected)) !== JSON.stringify(rows(actual))) {
      throw new Error(`迁移后 ${table} 的数据不一致。`);
    }
    console.log(`${table}: ${actual.rows.length} 条，内容一致`);
  }
  const foreignKeys = await target.execute("PRAGMA foreign_key_check");
  if (foreignKeys.rows.length) throw new Error("迁移后存在外键关联错误。");
  console.log(verifyOnly ? "云端数据与本地快照完全一致。" : "旧数据已完整迁入 Turso。");
} finally {
  source.close();
  target.close();
}
