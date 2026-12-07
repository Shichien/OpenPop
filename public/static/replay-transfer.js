export async function readJsonResponse(response, context) {
  const text = await response.text();
  if (!text.trim()) throw new Error(`${context}: server returned HTTP ${response.status} without a response. Please try again.`);
  if (!(response.headers.get("content-type") || "").toLowerCase().includes("json")) throw new Error(`${context}: server returned HTTP ${response.status}. Please try again.`);
  try { return JSON.parse(text); }
  catch { throw new Error(`${context}: the server response was incomplete. Please try again.`); }
}

export async function uploadReplayFile(file, metadata = {}) {
  if (file.size < 1 || file.size > 16 * 1024 * 1024) throw new Error("Replay files must be between 1 byte and 16 MB");
  const prepared = await fetch("/api/social/replays/prepare", {
    method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filename: file.name, size: file.size }),
  });
  if (!prepared.ok) return prepared;
  const { url, token } = await readJsonResponse(prepared, "Replay upload");
  const uploaded = await fetch(url, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: file });
  if (!uploaded.ok) throw new Error(`Replay file transfer failed: ${uploaded.status}`);
  return fetch("/api/social/replays", {
    method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...metadata, upload_token: token }),
  });
}
