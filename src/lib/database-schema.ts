import type { Client, InStatement } from "@libsql/client";

// Run explicitly during setup or upgrades, never on incoming requests.
export async function initializeDatabase(database: Client): Promise<void> {
  await database.executeMultiple(`
    CREATE TABLE IF NOT EXISTS room_runs (
      player_name TEXT NOT NULL,
      scene_name TEXT NOT NULL,
      entry_from_scene TEXT NOT NULL,
      exit_to_scene TEXT NOT NULL,
      total_time REAL NOT NULL,
      frame_count INTEGER NOT NULL,
      frames_json TEXT NOT NULL,
      states_json TEXT NOT NULL DEFAULT '[]',
      actions_json TEXT NOT NULL DEFAULT '[]',
      source_label TEXT,
      is_hidden INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (player_name, scene_name, entry_from_scene, exit_to_scene)
    );
    CREATE INDEX IF NOT EXISTS idx_room_runs_route
      ON room_runs(scene_name, entry_from_scene, exit_to_scene, total_time);

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      handle TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      player_name TEXT NOT NULL DEFAULT '',
      avatar_url TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      disabled_at TEXT
    );
    CREATE TABLE IF NOT EXISTS practice_profiles (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      game_version TEXT NOT NULL,
      profile_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, game_version)
    );
    CREATE TABLE IF NOT EXISTS oauth_identities (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      provider_user_id TEXT NOT NULL,
      provider_login TEXT NOT NULL,
      provider_avatar_url TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(provider, provider_user_id)
    );
    CREATE TABLE IF NOT EXISTS replay_uploads (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      original_filename TEXT NOT NULL,
      game_version TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS replay_room_runs (
      id TEXT PRIMARY KEY,
      upload_id TEXT NOT NULL REFERENCES replay_uploads(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      scene_name TEXT NOT NULL,
      entry_from_scene TEXT NOT NULL,
      exit_to_scene TEXT NOT NULL,
      total_time REAL NOT NULL,
      frame_count INTEGER NOT NULL,
      frames_json TEXT NOT NULL,
      states_json TEXT NOT NULL,
      actions_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_social_runs_scene_time
      ON replay_room_runs(scene_name, total_time, created_at);
    CREATE INDEX IF NOT EXISTS idx_social_runs_user
      ON replay_room_runs(user_id, created_at);
  `);
  const columns = new Set((await database.execute("PRAGMA table_info(room_runs)")).rows.map(row => row.name));
  if (!columns.has("states_json")) await database.execute("ALTER TABLE room_runs ADD COLUMN states_json TEXT NOT NULL DEFAULT '[]'");
  if (!columns.has("actions_json")) await database.execute("ALTER TABLE room_runs ADD COLUMN actions_json TEXT NOT NULL DEFAULT '[]'");
  if (!columns.has("is_hidden")) await database.execute("ALTER TABLE room_runs ADD COLUMN is_hidden INTEGER NOT NULL DEFAULT 0");
  const userColumns = new Set((await database.execute("PRAGMA table_info(users)")).rows.map(row => row.name));
  if (!userColumns.has("player_name")) await database.execute("ALTER TABLE users ADD COLUMN player_name TEXT NOT NULL DEFAULT ''");

  const names = ["Diag", "Deralive"];
  const prefixes = [
    "ActionFix_", "Batch_", "CoverFix_", "HeroPoseFix_", "HeroRoute", "HeroSpriteDbg_",
    "Move", "Proof_", "Search", "Test", "TimelineScrub", "TimelineSeek", "Tmp",
  ];
  const rows = (await database.execute("SELECT rowid, player_name, is_hidden FROM room_runs")).rows;
  const updates: InStatement[] = rows.flatMap(row => {
    const name = String(row.player_name).trim();
    const hidden = names.includes(name) || prefixes.some(prefix => name.startsWith(prefix)) ? 1 : 0;
    return Number(row.is_hidden) === hidden ? [] : [{
      sql: "UPDATE room_runs SET is_hidden = ? WHERE rowid = ?", args: [hidden, row.rowid],
    }];
  });
  if (updates.length) await database.batch(updates, "write");
}
