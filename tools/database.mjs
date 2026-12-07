import { connectDatabase } from "../src/lib/database-client.ts";
import { initializeDatabase } from "../src/lib/database-schema.ts";

const command = process.argv[2];
if (!["init", "check"].includes(command)) throw new Error("Usage: database.mjs init|check");
const database = connectDatabase();
try {
  if (command === "init") {
    await initializeDatabase(database);
    console.log("数据库结构已准备好。");
  } else {
    const tables = ["users", "oauth_identities", "replay_uploads", "replay_room_runs", "room_runs", "practice_profiles"];
    for (const table of tables) {
      const { rows } = await database.execute(`SELECT count(*) AS count FROM ${table}`);
      console.log(`${table}: ${rows[0].count}`);
    }
    const { rows } = await database.execute("PRAGMA foreign_key_check");
    if (rows.length) throw new Error(`数据库存在 ${rows.length} 处关联错误`);
    console.log("数据库连接和表结构检查通过。");
  }
} finally {
  database.close();
}
