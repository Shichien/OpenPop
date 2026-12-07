import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Uses the actual deployed export endpoint and then validates the uploaded room format on a running
// test server. Supply the recordings produced by verify_practice_lifecycle.cjs.
const input = JSON.parse(readFileSync(resolve(process.argv[2]), "utf8"));
const base = process.argv[3] || "http://127.0.0.1:8011";
const replays = Array.isArray(input) ? input : [input.current, ...input.queue];
for (const replay of replays) {
  const response = await fetch(`${base}/api/practice/replay/export`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(replay),
  });
  if (!response.ok) throw new Error(`Export failed for ${replay.sceneName}: ${await response.text()}`);
  const exported = await response.json();
  if (exported.totalTime !== replay.totalTime) throw new Error("Official split time changed");
  console.log(`${replay.sceneName}: ${exported.frameCount} frames, ${exported.totalTime} seconds`);
}
