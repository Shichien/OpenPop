"use client";

import { readJsonResponse } from "../../public/static/replay-transfer.js";
import { uploadReplayFile } from "../../public/static/replay-transfer.js";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

import { LOGIN_PROVIDERS, ProviderIcon, type LoginProvider } from "@/components/provider-icon";

type Provider = LoginProvider;
type User = {
  id: string;
  handle: string;
  display_name: string;
  avatar_url: string;
  providers?: Array<{ provider: Provider; login: string }>;
};
type LeaderboardRun = {
  rank: number;
  run_id: string;
  total_time: number;
  frame_count: number;
  created_at: string;
  user: User & { provider: Provider | "" };
};
type SelectedReplay = { runId: string; color: string; opacity: number };
type ProviderState = { enabled: boolean; login_url: string };

const ROOM_LABELS: Record<string, string> = {
  White_Palace_18: "Room 1", White_Palace_17: "Room 2", White_Palace_19: "Room 3", White_Palace_20: "Room 4",
};
const COPY = {
  leaderboard: "Room leaderboard", lobby: "Start room", logout: "Log out", upload: "Upload",
  empty: "No runs have been posted for this room", loading: "Loading Replay", signIn: "Sign in to upload runs",
  signInWith: "Sign in with {name}", providerOff: "{name} sign-in is not enabled",
  validating: "Validating and uploading", uploadFailed: "Upload failed",
  board: "Open the full leaderboard", follow: "Follow this run as a ghost", unfollow: "Stop following this run",
  boardHint: "Tick any knight to race their run as a shade",
  expand: "Show the whole board", collapse: "Show only the top three", opacity: "Shade opacity",
};
const COLORS = ["#5be7c4", "#ffd166", "#8ab4ff", "#ff8fab", "#c7a7ff", "#f9a65a", "#76e5ff", "#c7f464"];
// The panel keeps the podium; the rest of the board lives in the window it opens.
const TOP_COUNT = 3;
// A shade bright enough to read against the room, dim enough not to hide your own knight.
const DEFAULT_OPACITY = 0.5;
const MIN_OPACITY = 0.2;
const MAX_OPACITY = 0.8;
const OPACITY_STEP = 0.05;

function formatTime(seconds: number): string {
  const value = Math.max(0, Number(seconds) || 0);
  const minutes = Math.floor(value / 60);
  const remainder = value - minutes * 60;
  return minutes ? `${minutes}:${remainder.toFixed(2).padStart(5, "0")}` : remainder.toFixed(2);
}

const DEFAULT_AVATAR = "/static/icons/livesplit/knight.png";

// The provider hands us the picture at sign-in; only a missing one falls back to the knight.
function avatar(user: User): string {
  return (user.avatar_url || "").trim() || DEFAULT_AVATAR;
}

// A broken or blocked provider picture degrades to the knight instead of an empty circle.
function Avatar({ user }: { user: User }) {
  const source = avatar(user);
  return (
    <img
      src={source}
      alt=""
      data-avatar={source === DEFAULT_AVATAR ? "default" : "provider"}
      referrerPolicy="no-referrer"
      onError={(event) => {
        const image = event.currentTarget;
        if (image.dataset.avatar === "default") return;
        image.dataset.avatar = "default";
        image.src = DEFAULT_AVATAR;
      }}
    />
  );
}

async function fetchJson<T>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  const response = await fetch(input, init);
  const text = await response.text();
  if (!text.trim()) throw new Error(`The server returned an empty response: ${response.status}`);
  if (!(response.headers.get("content-type") || "").toLowerCase().includes("json")) {
    throw new Error(`The server returned non-JSON content: ${response.status}`);
  }
  let payload: { detail?: string } & T;
  try { payload = JSON.parse(text) as { detail?: string } & T; }
  catch { throw new Error(`The server returned malformed JSON: ${response.status}`); }
  if (!response.ok) {
    throw new Error(payload.detail || `Request failed: ${response.status}`);
  }
  return payload as T;
}

// One control, used by the panel and by the window, so the shade strength always agrees with itself.
function OpacitySlider({ value, onChange, className }: { value: number; onChange: (next: number) => void; className: string }) {
  return (
    <label className={className} title={COPY.opacity}>
      <span>{COPY.opacity}</span>
      <input
        type="range"
        min={MIN_OPACITY}
        max={MAX_OPACITY}
        step={OPACITY_STEP}
        value={value}
        aria-label={COPY.opacity}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <output>{Math.round(value * 100)}%</output>
    </label>
  );
}

export default function SocialReplayPanel() {
  const [user, setUser] = useState<User | null>(null);
  const [providers, setProviders] = useState<Record<Provider, ProviderState>>({
    github: { enabled: false, login_url: "/auth/github" },
    discord: { enabled: false, login_url: "/auth/discord" },
    x: { enabled: false, login_url: "/auth/x" },
  });
  const [scene, setScene] = useState<string>("");
  const [runs, setRuns] = useState<LeaderboardRun[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [opacity, setOpacity] = useState(DEFAULT_OPACITY);
  const [panelStatus, setPanelStatus] = useState("");
  const [leaderboardStatus, setLeaderboardStatus] = useState("");
  const [ghostStatus, setGhostStatus] = useState("");
  const [loading, setLoading] = useState(false);
  // Bumped when the practice page signs in or saves a run, so account and leaderboard are re-read.
  const [refreshToken, setRefreshToken] = useState(0);
  const [boardOpen, setBoardOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [mounted, setMounted] = useState(false);
  // Chosen shades are remembered per room, so walking back in brings the same ghost along.
  const roomSelections = useRef<Record<string, string[]>>({});
  // So is the strength chosen for them: one room's fussy faint shade shouldn't decide another's.
  const roomOpacity = useRef<Record<string, number>>({});
  const sceneRef = useRef("");

  const selectedPayload = useMemo<SelectedReplay[]>(() => {
    return [...selected].map((runId, index) => ({
      runId,
      color: COLORS[index % COLORS.length],
      opacity,
    }));
  }, [selected, opacity]);

  // The panel opens on the podium; the arrow shows the whole board. A shade picked further down
  // stays in sight — and cancellable — even when the list is folded again.
  const panelRuns = useMemo(() => {
    if (expanded) return runs;
    return runs.filter((run, index) => index < TOP_COUNT || selected.has(run.run_id));
  }, [runs, selected, expanded]);

  useEffect(() => {
    fetchJson<{ user: User | null; providers: Record<Provider, ProviderState> }>("/api/auth/me", { credentials: "same-origin" })
      .then((payload) => {
        setUser(payload.user || null);
        setProviders(payload.providers || {});
        setPanelStatus("");
      })
      .catch(() => setPanelStatus("Could not read account status"));
  }, [refreshToken]);

  useEffect(() => {
    const onRefresh = () => setRefreshToken((value) => value + 1);
    window.addEventListener("practice-social-refresh", onRefresh);
    return () => window.removeEventListener("practice-social-refresh", onRefresh);
  }, []);

  useEffect(() => {
    const onRoomChange = (event: Event) => {
      const nextScene = (event as CustomEvent<{ sceneName?: string }>).detail?.sceneName || "";
      setScene(nextScene);
      // Entering a room brings back the shade picked there; leaving it drops the ghost. Keeping the
      // same set when nothing changed matters: the room announces itself again whenever a replay is
      // loaded, and a new set every time would send the selection straight back out.
      setSelected((current) => {
        const next = nextScene ? roomSelections.current[nextScene] || [] : [];
        if (current.size === next.length && next.every((runId) => current.has(runId))) return current;
        return new Set(next);
      });
      // The strength belongs to the room too, and a new room starts folded on its podium. A room
      // repeats itself whenever a replay is loaded, so only a real move resets these.
      const moved = sceneRef.current !== nextScene;
      sceneRef.current = nextScene;
      setOpacity(nextScene ? roomOpacity.current[nextScene] ?? DEFAULT_OPACITY : DEFAULT_OPACITY);
      if (moved) setExpanded(false);
    };
    window.addEventListener("practice-room-change", onRoomChange);
    return () => window.removeEventListener("practice-room-change", onRoomChange);
  }, []);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!boardOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setBoardOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [boardOpen]);

  useEffect(() => {
    const onGhostStatus = (event: Event) => {
      setGhostStatus((event as CustomEvent<{ message?: string }>).detail?.message || "");
    };
    window.addEventListener("practice-replay-selection-status", onGhostStatus);
    return () => window.removeEventListener("practice-replay-selection-status", onGhostStatus);
  }, []);

  useEffect(() => {
    if (!scene || !ROOM_LABELS[scene]) {
      setRuns([]);
      setLeaderboardStatus("");
      return;
    }
    const controller = new AbortController();
    setRuns([]);
    setLoading(true);
    setLeaderboardStatus("");
    fetchJson<{ runs: LeaderboardRun[] }>(`/api/social/leaderboards/${encodeURIComponent(scene)}`, { credentials: "same-origin", signal: controller.signal })
      .then((payload) => { if (!controller.signal.aborted) setRuns(Array.isArray(payload.runs) ? payload.runs : []); })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setRuns([]);
        setLeaderboardStatus(error instanceof Error ? error.message : "Could not load the leaderboard");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [scene, refreshToken]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent("practice-replay-selection-change", {
      detail: { sceneName: scene, selected: selectedPayload },
    }));
  }, [scene, selectedPayload]);

  function toggleRun(runId: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(runId)) next.delete(runId);
      else if (next.size < 8) next.add(runId);
      if (scene) roomSelections.current[scene] = [...next];
      return next;
    });
  }

  // Each room keeps the strength it was given, so stepping back in restores that room's shades.
  function changeOpacity(next: number) {
    setOpacity(next);
    if (scene) roomOpacity.current[scene] = next;
  }

  async function logout() {
    try {
      await fetchJson<{ ok: boolean }>("/auth/logout", { method: "POST", credentials: "same-origin" });
      setUser(null);
      window.dispatchEvent(new CustomEvent("practice-account-changed"));
      setPanelStatus("");
    } catch (error) {
      setPanelStatus(error instanceof Error ? error.message : "Log out failed");
    }
  }

  async function upload(file: File | undefined) {
    if (!file) return;
    setPanelStatus(COPY.validating);
    try {
      const response = await uploadReplayFile(file);
      const payload = await readJsonResponse(response, "Replay upload");
      if (!response.ok) throw new Error(payload.detail || `Upload failed: ${response.status}`);
      setPanelStatus(`Rooms saved: ${payload.upload.room_count}`);
      setRefreshToken(value => value + 1);
    } catch (error) {
      setPanelStatus(error instanceof Error ? error.message : COPY.uploadFailed);
    }
  }

  return (
    <section className="social-panel" aria-label={COPY.leaderboard}>
      <header className="social-header">
        <h2>
          <button type="button" className="social-heading" onClick={() => setBoardOpen(true)} title={`${COPY.board} · Community records; replay checks do not certify anti-cheat verification`} aria-label={COPY.board}>{COPY.leaderboard}</button>
        </h2>
        <span className="social-room">{ROOM_LABELS[scene] || COPY.lobby}</span>
      </header>

      {user ? (
        <div className="social-user">
          <Avatar user={user} />
          <span>{user.display_name}</span>
          <label className="social-upload" title={COPY.upload}>
            {COPY.upload}
            <input type="file" accept=".json,.txt,.rtmc" onChange={(event) => upload(event.target.files?.[0])} />
          </label>
          <button type="button" onClick={logout} title={COPY.logout}>{COPY.logout}</button>
        </div>
      ) : (
        <div className="social-login">
          <span className="social-login-hint">{COPY.signIn}</span>
          <div className="social-login-buttons">
            {(["github", "discord", "x"] as Provider[]).map((provider) => {
              const enabled = Boolean(providers[provider]?.enabled);
              const label = (enabled ? COPY.signInWith : COPY.providerOff).replace("{name}", LOGIN_PROVIDERS[provider].name);
              return enabled ? (
                <a key={provider} className={`oauth-button oauth-${provider}`} href={providers[provider].login_url} aria-label={label} title={label}>
                  <ProviderIcon provider={provider} />
                </a>
              ) : (
                <button key={provider} type="button" className={`oauth-button oauth-${provider}`} aria-label={label} title={label} disabled>
                  <ProviderIcon provider={provider} />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {panelStatus ? <p className="social-status" role="status">{panelStatus}</p> : null}

      <div className="social-runs" id="social-run-list">
        {leaderboardStatus ? <p className="social-empty is-error">{leaderboardStatus}</p> : null}
        {scene && ROOM_LABELS[scene] && !loading && !runs.length ? <p className="social-empty">{COPY.empty}</p> : null}
        {panelRuns.map((run) => (
          <label className={`social-run ${selected.has(run.run_id) ? "is-selected" : ""}`} key={run.run_id} title={selected.has(run.run_id) ? COPY.unfollow : COPY.follow}>
            <input type="checkbox" checked={selected.has(run.run_id)} onChange={() => toggleRun(run.run_id)} />
            <span className="social-rank">{String(run.rank).padStart(2, "0")}</span>
            <Avatar user={run.user} />
            <span className="social-run-user">{run.user.display_name}<small>@{run.user.handle}</small></span>
            <time>{formatTime(run.total_time)}</time>
          </label>
        ))}
      </div>
      {runs.length > TOP_COUNT ? (
        <button
          type="button"
          className={`social-board-toggle${expanded ? " is-expanded" : ""}`}
          onClick={() => setExpanded((current) => !current)}
          aria-expanded={expanded}
          aria-controls="social-run-list"
          title={expanded ? COPY.collapse : COPY.expand}
          aria-label={expanded ? COPY.collapse : COPY.expand}
        >
          <span className="board-caret" aria-hidden="true" />
        </button>
      ) : null}
      {runs.length ? <OpacitySlider className="social-ghost-opacity" value={opacity} onChange={changeOpacity} /> : null}
      {selected.size ? <p className="social-status" role="status">{ghostStatus || COPY.loading}</p> : null}

      {mounted && boardOpen ? createPortal(
        <div className="board-modal" role="dialog" aria-modal="true" aria-labelledby="board-title">
          <button type="button" className="board-scrim" onClick={() => setBoardOpen(false)} aria-label="Close the leaderboard" tabIndex={-1} />
          <div className="board-window">
            <button type="button" className="board-close" onClick={() => setBoardOpen(false)} aria-label="Close" title="Close"><X size={14} aria-hidden="true" /></button>
            <header className="board-head">
              <img className="board-crest" src="/static/hk-kingsbrand.png" alt="" />
              <h2 id="board-title">{COPY.leaderboard}</h2>
              <span className="board-room">{ROOM_LABELS[scene] || COPY.lobby}</span>
            </header>
            <div className="board-body">
              {runs.length ? (
                <ol className="board-runs">
                  {runs.map((run) => {
                    const picked = selected.has(run.run_id);
                    return (
                      <li key={run.run_id}>
                        <button
                          type="button"
                          className={`board-run ${picked ? "is-selected" : ""}`}
                          data-rank={run.rank}
                          onClick={() => toggleRun(run.run_id)}
                          aria-pressed={picked}
                          title={picked ? COPY.unfollow : COPY.follow}
                        >
                          <span className="board-check" aria-hidden="true" data-checked={picked ? "true" : "false"} />
                          <span className="board-rank">{String(run.rank).padStart(2, "0")}</span>
                          <Avatar user={run.user} />
                          <span className="board-name">{run.user.display_name}<small>@{run.user.handle}</small></span>
                          <time>{formatTime(run.total_time)}</time>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <p className="board-empty">{loading ? COPY.loading : COPY.empty}</p>
              )}
            </div>
            <footer className="board-foot">
              <span>{COPY.boardHint}</span>
              <OpacitySlider className="board-opacity" value={opacity} onChange={changeOpacity} />
            </footer>
          </div>
        </div>, document.body) : null}
    </section>
  );
}
