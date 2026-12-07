import { dispatchPracticeKey, renderPracticeBindings } from "./practice-keybindings.js";
import { uploadReplayFile } from "./replay-transfer.js";
"use strict";

// When the replay save prompt opens the OAuth flow in a popup, the callback lands back on this page.
// Tell the page that opened us the session is ready and get out of the way.
if (window.opener && new URLSearchParams(window.location.search).get("login") === "success") {
  try {
    window.opener.postMessage({ type: "pop-login-complete" }, window.location.origin);
  } catch {
    // The opener went away; this window simply stays as a normal practice page.
  }
  window.close();
}

const gameHost = document.getElementById("game-host");
const loadingScreen = document.getElementById("loading-screen");
const loadingTitle = document.getElementById("loading-title");
const loadingDetail = document.getElementById("loading-detail");
const progressFill = document.getElementById("progress-fill");
const errorScreen = document.getElementById("error-screen");
const errorMessage = document.getElementById("error-message");
const versionInputs = Array.from(document.querySelectorAll('input[name="game-version"]'));
const resolutionInputs = Array.from(document.querySelectorAll('input[name="render-resolution"]'));
let renderHeight = 720;
const resolutionStatus = document.getElementById("resolution-status");
const debugButtons = Array.from(document.querySelectorAll("[data-debug-method]"));
const statefulDebugMethods = new Set([
  "ToggleNoclip",
  "ToggleInfiniteHealth",
  "ToggleInfiniteSoul",
]);
const liveTimer = document.getElementById("live-timer");
const timerClock = document.getElementById("timer-clock");
const timerToggle = document.getElementById("timer-toggle");
const timerSplit = document.getElementById("timer-split");
const timerReset = document.getElementById("timer-reset");
const timerRealClock = document.getElementById("timer-real-clock");
const timerAttempts = document.getElementById("timer-attempts");
const timerSumBest = document.getElementById("timer-sum-best");
const timerTotalPlaytime = document.getElementById("timer-total-playtime");
const timerSuccessChance = document.getElementById("timer-success-chance");
const timerRows = Array.from(document.querySelectorAll("#timer-splits li"));
const replayGhostCanvas = document.getElementById("replay-ghost-canvas");
const replayGhostContext = replayGhostCanvas.getContext("2d");
const replayGhostToggle = document.getElementById("replay-ghost-toggle");
const replayGhostRun = document.getElementById("replay-ghost-run");
const replayGhostOpacity = document.getElementById("replay-ghost-opacity");
const replayGhostStatus = document.getElementById("replay-ghost-status");
const replayExportPrompt = document.getElementById("replay-export-prompt");
const replayExportTitle = document.getElementById("replay-export-title");
const replayExportDownload = document.getElementById("replay-export-download");
const replayExportError = document.getElementById("replay-export-error");
const replayStepNodes = Array.from(replayExportPrompt.querySelectorAll("[data-replay-step]"));
const replayLoginHint = document.getElementById("replay-login-hint");
const replayLoginButtons = Array.from(replayExportPrompt.querySelectorAll('[data-replay-action="login"]'));
const replaySaveForm = document.getElementById("replay-save-form");
const replayPlayerName = document.getElementById("replay-player-name");
const replaySaveName = document.getElementById("replay-save-name");
// Hints the replay row changes while it runs; everything else is static markup.
const TEXT = {
  loginRequired: "Sign in to save",
  loginUnavailable: "Sign-in is not set up on this site",
  loginWaiting: "Finish signing in in the pop-up…",
  loginTimeout: "Sign-in timed out. Try again",
  popupBlocked: "Pop-up blocked. Allow pop-ups and try again",
  signInWith: "Sign in with {name}",
  providerOff: "{name} sign-in is not enabled",
  nameRequired: "Enter a name first",
};

async function readJsonResponse(response, context) {
  const text = await response.text();
  if (!text.trim()) throw new Error(`${context}: the server returned an empty response`);
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("json")) {
    throw new Error(`${context}: the server returned non-JSON content`);
  }
  try { return JSON.parse(text); }
  catch { throw new Error(`${context}: the server returned malformed JSON`); }
}

const TIMER_SEGMENTS = [
  { room: "White_Palace_18", name: "Normal Cycle" },
  { room: "White_Palace_17", name: "TAS R2" },
  { room: "White_Palace_19", name: "Tss" },
  { room: "White_Palace_20", name: "WR Cycle" },
];
const TIMER_ROOM_NAMES = new Set(TIMER_SEGMENTS.map((segment) => segment.room));
const TIMER_STATS_KEY = "path-of-pain-timer-stats-v1";

// Attempts, best segments and playtime shown by the LiveSplit-style timer; kept in this browser.
function loadTimerStats() {
  try {
    const stored = JSON.parse(localStorage.getItem(TIMER_STATS_KEY) || "null");
    return {
      attempts: Math.max(0, Number(stored?.attempts) || 0),
      successes: Math.max(0, Number(stored?.successes) || 0),
      totalPlaytimeMs: Math.max(0, Number(stored?.totalPlaytimeMs) || 0),
      bestSegments: Array.isArray(stored?.bestSegments) ? stored.bestSegments : [],
      lastRealElapsedMs: 0,
      lastPhase: "waiting",
      savePending: false,
    };
  } catch {
    return { attempts: 0, successes: 0, totalPlaytimeMs: 0, bestSegments: [], lastRealElapsedMs: 0, lastPhase: "waiting", savePending: false };
  }
}

const timerStats = loadTimerStats();

const state = {
  builds: new Map(),
  selectedVersion: null,
  runningVersion: null,
  frame: null,
  switching: false,
  status: "initializing",
  progress: 0,
  practice: null,
  debugFlags: new Map(),
  timer: {
    phase: "waiting",
    elapsedMs: 0,
    realElapsedMs: 0,
    completedSplits: [],
    currentRoom: null,
    activeSplitIndex: 0,
    runtimePaused: true,
    pauseReason: "Waiting for the official entrance",
    eventSerial: 0,
    lastEvent: "",
  },
  replayGhost: {
    enabled: false,
    opacity: Number(replayGhostOpacity.value),
    roomName: null,
    roomPayload: null,
    selectedRun: null,
    selectedRuns: new Map(),
    loadFailures: [],
    requestToken: 0,
    manifest: null,
    atlasImages: new Map(),
    atlasPromises: new Map(),
    elapsedMs: 0,
    lastFrameMs: performance.now(),
    statusText: "",
  },
  replayCapture: {
    current: null,
    queue: [],
    latestByRoom: new Map(),
    exporting: false,
    step: "choose",
    loginPopup: null,
    loginTimer: 0,
    loginDeadline: 0,
    loginChecking: false,
    doneTimer: 0,
  },
  markersAvailable: false,
  markers: { selected: 1, slots: Array.from({ length: 9 }, (_, index) => ({ slot: index + 1, occupied: false })) },
};

const PRACTICE_ROOM_LABELS = new Map([
  ["White_Palace_18", "Room 1"],
  ["White_Palace_17", "Room 2"],
  ["White_Palace_19", "Room 3"],
  ["White_Palace_20", "Room 4"],
]);

const REPLAY_LOGIN_POLL_MS = 1500;
const REPLAY_LOGIN_TIMEOUT_MS = 10 * 60 * 1000; // the server's OAuth state cookie lives this long
const REPLAY_DONE_CLOSE_MS = 4000;

function showReplayError(error) {
  replayExportError.textContent = error instanceof Error ? error.message : String(error);
  replayExportError.hidden = false;
}

function clearReplayError() {
  replayExportError.hidden = true;
  replayExportError.textContent = "";
}

function setReplayBusy(busy) {
  state.replayCapture.exporting = busy;
  replayExportPrompt.setAttribute("aria-busy", String(busy));
  for (const [index, row] of timerRows.entries()) {
    row.querySelector("[data-replay-room-export]").disabled = busy || !state.replayCapture.latestByRoom.has(TIMER_SEGMENTS[index].room);
  }
}

function stopReplayLoginWatch() {
  window.clearInterval(state.replayCapture.loginTimer);
  state.replayCapture.loginTimer = 0;
  state.replayCapture.loginPopup = null;
}

// Steps: choose (save or not) -> login (only when signed out) -> name -> done.
function setReplayStep(step) {
  state.replayCapture.step = step;
  for (const node of replayStepNodes) node.hidden = node.dataset.replayStep !== step;
  replayExportDownload.hidden = step !== "login" && step !== "name"; // "Export file instead" sits under those two
  if (step !== "login") stopReplayLoginWatch();
}

function showNextReplayExport() {
  if (!state.replayCapture.current) {
    state.replayCapture.current = state.replayCapture.queue.shift() || null;
    window.clearTimeout(state.replayCapture.doneTimer);
    clearReplayError();
    setReplayStep("choose");
  }
  const replay = state.replayCapture.current;
  replayExportPrompt.hidden = !replay;
  if (!replay) return;
  const room = PRACTICE_ROOM_LABELS.get(replay.sceneName) || replay.sceneName;
  replayExportTitle.textContent = `${room} · ${formatTimer(Number(replay.totalTime) * 1000)}`;
  replayExportTitle.title = `${room} · ${formatTimer(Number(replay.totalTime) * 1000)} · ${replay.frames?.length || 0} frames`;
}

function queueReplayExport(replay) {
  if (!replay || !Array.isArray(replay.frames) || replay.frames.length < 2) return;
  state.replayCapture.latestByRoom.set(replay.sceneName, replay);
  const index = TIMER_SEGMENTS.findIndex(segment => segment.room === replay.sceneName);
  if (index >= 0) {
    const button = timerRows[index].querySelector("[data-replay-room-export]");
    button.disabled = state.replayCapture.exporting;
    button.title = `Export ${PRACTICE_ROOM_LABELS.get(replay.sceneName)} · ${formatTimer(Number(replay.totalTime) * 1000)}`;
    button.removeAttribute("data-export-error");
    button.querySelector("output").textContent = "";
  }
  state.replayCapture.queue.push(replay);
  liveTimer.hidden = false; // the prompt is the timer's last row
  showNextReplayExport();
  if (!replayExportPrompt.hidden && !replayExportPrompt.getClientRects().length) {
    console.error("Replay prompt was queued but is not visible", replay.sceneName);
  }
}

function closeCurrentReplayExport() {
  const hadFocus = replayExportPrompt.contains(document.activeElement);
  state.replayCapture.current = null;
  showNextReplayExport();
  // Typing a name moved keyboard focus out of the game; hand it back once nothing is left to answer.
  if (hadFocus && replayExportPrompt.hidden) focusRunner();
}

function downloadReplayFile(filename, replay) {
  const url = URL.createObjectURL(new Blob([`${JSON.stringify(replay)}\n`], { type: "application/json;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

async function encodeReplayForExport(replay) {
  const response = await fetch("/api/practice/replay/export", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Content-Encoding": "gzip" },
    body: await new Response(new Blob([JSON.stringify({
      ...replay,
      playerName: replay === state.replayCapture.current && state.replayCapture.step === "name" ? replayPlayerName.value.trim() : "",
    })]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer(),
  });
  const payload = await readJsonResponse(response, "Replay export");
  if (!response.ok) {
    throw new Error(payload.detail || `Replay export failed: ${response.status}`);
  }
  return payload;
}

async function exportReplay(replay, button = null) {
  if (!replay || state.replayCapture.exporting) return;
  setReplayBusy(true);
  if (!button) clearReplayError();
  try {
    const payload = await encodeReplayForExport(replay);
    downloadReplayFile(payload.filename, payload.replayJson);
    if (!button) closeCurrentReplayExport();
    else {
      button.removeAttribute("data-export-error");
      button.title = `Export ${PRACTICE_ROOM_LABELS.get(replay.sceneName)} · ${formatTimer(Number(replay.totalTime) * 1000)}`;
      button.querySelector("output").textContent = "Recording exported";
    }
  } catch (error) {
    if (!button) showReplayError(error);
    else {
      const message = error instanceof Error ? error.message : String(error);
      button.title = message;
      button.setAttribute("data-export-error", "");
      button.querySelector("output").textContent = message;
    }
  } finally {
    setReplayBusy(false);
  }
}

async function fetchAccount() {
  const response = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store" });
  const payload = await readJsonResponse(response, "Account");
  if (!response.ok) {
    throw new Error(payload.detail || `Could not read account status: ${response.status}`);
  }
  return payload;
}

function showReplayLoginStep(providers) {
  let available = 0;
  for (const button of replayLoginButtons) {
    const enabled = Boolean(providers?.[button.dataset.provider]?.enabled);
    if (enabled) available += 1;
    button.disabled = !enabled;
    const label = (enabled ? TEXT.signInWith : TEXT.providerOff).replace("{name}", button.dataset.providerName);
    button.title = label;
    button.setAttribute("aria-label", label);
  }
  replayLoginHint.textContent = available ? TEXT.loginRequired : TEXT.loginUnavailable;
  setReplayStep("login");
}

function showReplayNameStep(user) {
  replayPlayerName.value = String(user?.display_name || "").slice(0, replayPlayerName.maxLength);
  setReplayStep("name");
  replayPlayerName.focus();
  replayPlayerName.select();
}

// "Save" was chosen: signed-in players go straight to the name field, everyone else signs in first.
async function beginReplaySave() {
  if (!state.replayCapture.current || state.replayCapture.exporting) return;
  if (state.replayCapture.current.assisted) { showReplayError("Debug-assisted recordings can be exported, but cannot be submitted to the leaderboard"); return; }
  setReplayBusy(true);
  clearReplayError();
  try {
    const account = await fetchAccount();
    if (account.user) showReplayNameStep(account.user);
    else showReplayLoginStep(account.providers);
  } catch (error) {
    showReplayError(error);
  } finally {
    setReplayBusy(false);
  }
}

// Sign-in runs in a popup so the game and the captured replay stay alive in this page. The popup
// reference can be severed by the provider's pages, so the session is detected by asking the server.
function startReplayLogin(provider) {
  if (state.replayCapture.step !== "login") return;
  clearReplayError();
  const popup = window.open(`/auth/${encodeURIComponent(provider)}`, "pop-login", "popup=yes,width=520,height=720");
  if (!popup) {
    showReplayError(TEXT.popupBlocked);
    return;
  }
  stopReplayLoginWatch();
  state.replayCapture.loginPopup = popup;
  state.replayCapture.loginDeadline = Date.now() + REPLAY_LOGIN_TIMEOUT_MS;
  state.replayCapture.loginTimer = window.setInterval(checkReplayLogin, REPLAY_LOGIN_POLL_MS);
  replayLoginHint.textContent = TEXT.loginWaiting;
}

async function checkReplayLogin() {
  const capture = state.replayCapture;
  if (capture.step !== "login" || !capture.loginTimer || capture.loginChecking) return;
  capture.loginChecking = true;
  try {
    const account = await fetchAccount();
    if (capture.step !== "login" || !capture.loginTimer) return;
    if (account.user) {
      try {
        capture.loginPopup?.close();
      } catch {
        // Already closed or no longer ours to close.
      }
      clearReplayError();
      window.dispatchEvent(new CustomEvent("practice-social-refresh"));
      showReplayNameStep(account.user);
    } else if (Date.now() > capture.loginDeadline) {
      stopReplayLoginWatch();
      replayLoginHint.textContent = TEXT.loginTimeout;
    }
  } catch (error) {
    showReplayError(error); // keep waiting; the next poll clears this once the server answers
  } finally {
    capture.loginChecking = false;
  }
}

async function submitReplaySave() {
  const replay = state.replayCapture.current;
  if (!replay || state.replayCapture.exporting || state.replayCapture.step !== "name") return;
  const playerName = replayPlayerName.value.replace(/\s+/g, " ").trim();
  if (!playerName) {
    showReplayError(TEXT.nameRequired);
    replayPlayerName.focus();
    return;
  }
  setReplayBusy(true);
  clearReplayError();
  try {
    // Same encoding and validation path as a manually uploaded export file.
    const exported = await encodeReplayForExport(replay);
    const response = await uploadReplayFile(new File([JSON.stringify(exported.replayJson)], exported.filename, { type: "application/json" }), {
      game_version: String(replay.gameVersion || ""), player_name: playerName, assisted: replay.assisted === true,
    });
    const payload = await readJsonResponse(response, "Replay save");
    if (response.status === 401) {
      // The session expired between the two steps: sign in again, the replay is still here.
      showReplayLoginStep((await fetchAccount()).providers);
      showReplayError(payload.detail || `Replay save failed: ${response.status}`);
      return;
    }
    if (!response.ok) {
      throw new Error(payload.detail || `Replay save failed: ${response.status}`);
    }
    replaySaveName.textContent = payload.user?.display_name || playerName;
    setReplayStep("done");
    window.dispatchEvent(new CustomEvent("practice-social-refresh"));
    state.replayCapture.doneTimer = window.setTimeout(closeCurrentReplayExport, REPLAY_DONE_CLOSE_MS);
  } catch (error) {
    showReplayError(error);
  } finally {
    setReplayBusy(false);
  }
}

function setReplayGhostStatus(message) {
  if (state.replayGhost.statusText === message) return;
  state.replayGhost.statusText = message;
  replayGhostStatus.textContent = message;
  window.dispatchEvent(new CustomEvent("practice-replay-selection-status", {
    detail: { message },
  }));
}

function clearReplayGhostCanvas() {
  replayGhostContext.setTransform(1, 0, 0, 1, 0, 0);
  replayGhostContext.clearRect(0, 0, replayGhostCanvas.width, replayGhostCanvas.height);
}

function normalizeReplayClipName(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
}

function formatReplayRunTime(seconds) {
  const milliseconds = Math.max(0, Number(seconds) || 0) * 1000;
  return formatTimer(milliseconds);
}

async function loadReplayHeroManifest() {
  const response = await fetch("/api/hero-animation?game=hollow_knight", { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Could not load the official character animation: ${response.status}`);
  }
  const payload = await readJsonResponse(response, "Hero animation manifest");
  if (!payload.hero?.clips || !payload.hero?.collections || !payload.hero?.atlases) {
    throw new Error("The official character animation manifest is incomplete");
  }
  state.replayGhost.manifest = payload.hero;
}

function replayRunLabel(run) {
  const entry = run.entry_from_scene || "entry";
  const exit = run.exit_to_scene || "exit";
  return `${run.player_name} · ${formatReplayRunTime(run.total_time)} · ${entry} → ${exit}`;
}

function selectReplayRun(index, resetClock = true) {
  const runs = state.replayGhost.roomPayload?.runs || [];
  const normalizedIndex = Math.max(0, Math.min(Number(index) || 0, runs.length - 1));
  state.replayGhost.selectedRun = runs[normalizedIndex] || null;
  state.replayGhost.selectedRuns = state.replayGhost.selectedRun
    ? new Map([[`legacy-${normalizedIndex}`, { run: state.replayGhost.selectedRun, color: "#7ee7ff", opacity: state.replayGhost.opacity }]])
    : new Map();
  replayGhostRun.value = state.replayGhost.selectedRun ? String(normalizedIndex) : "";
  if (resetClock) {
    state.replayGhost.elapsedMs = 0;
    state.replayGhost.lastFrameMs = performance.now();
  }
}

async function loadReplayRoom(sceneName) {
  const requestToken = state.replayGhost.requestToken + 1;
  state.replayGhost.requestToken = requestToken;
  state.replayGhost.roomName = sceneName;
  state.replayGhost.roomPayload = null;
  state.replayGhost.selectedRun = null;
  state.replayGhost.selectedRuns = new Map();
  state.replayGhost.loadFailures = [];
  state.replayGhost.elapsedMs = 0;
  state.replayGhost.lastFrameMs = performance.now();
  replayGhostRun.disabled = true;
  clearReplayGhostCanvas();
  window.dispatchEvent(new CustomEvent("practice-room-change", { detail: { sceneName } }));

  if (!TIMER_ROOM_NAMES.has(sceneName)) {
    replayGhostRun.innerHTML = '<option value="">Loads automatically inside the Path of Pain</option>';
    setReplayGhostStatus(state.replayGhost.enabled ? "Waiting to enter the Path of Pain" : "Ghost off");
    return;
  }

  replayGhostRun.innerHTML = '<option value="">Loading replays for this room</option>';
  setReplayGhostStatus("Loading replays for this room");

  try {
    const response = await fetch(`/api/practice/replay?scene_name=${encodeURIComponent(sceneName)}`, {
      cache: "no-store",
    });
    if (!response.ok) {
      throw new Error(`Could not load replays for this room: ${response.status}`);
    }
    const payload = await readJsonResponse(response, "Room replay");
    if (requestToken !== state.replayGhost.requestToken || state.replayGhost.roomName !== sceneName) {
      return;
    }
    state.replayGhost.roomPayload = payload;
    const runs = Array.isArray(payload.runs) ? payload.runs : [];
    if (!runs.length) {
      replayGhostRun.innerHTML = '<option value="">No replay data for this room</option>';
      setReplayGhostStatus("No replays to show for this room");
      return;
    }
    replayGhostRun.innerHTML = runs
      .map((run, index) => `<option value="${index}">${replayRunLabel(run)}</option>`)
      .join("");
    replayGhostRun.disabled = !state.replayGhost.enabled;
    selectReplayRun(0, true);
    setReplayGhostStatus(`Replays loaded: ${runs.length}`);
  } catch (error) {
    if (requestToken !== state.replayGhost.requestToken) return;
    replayGhostRun.innerHTML = '<option value="">Could not load replays</option>';
    setReplayGhostStatus(error instanceof Error ? error.message : String(error));
  }
}

function replayHeroFrame(frameState) {
  const manifest = state.replayGhost.manifest;
  if (!manifest || !frameState) return null;
  const sourceClipName = String(frameState.anim_clip || "").trim();
  const clipName = manifest.clips[sourceClipName]
    ? sourceClipName
    : manifest.clip_lookup?.[normalizeReplayClipName(sourceClipName)];
  const clip = manifest.clips?.[clipName];
  if (!clip?.frames?.length) return null;

  const rawFrame = Math.max(0, Math.floor(Number(frameState.anim_frame) || 0));
  const frameIndex = clip.loop
    ? rawFrame % clip.frames.length
    : Math.min(rawFrame, clip.frames.length - 1);
  const frame = clip.frames[frameIndex];
  const collection = manifest.collections?.[String(frame.collection_id)];
  const sprite = collection?.sprites?.[String(frame.sprite_id)];
  if (!sprite || sprite.packed_rotation !== "none") return null;
  const atlas = manifest.atlases?.[String(sprite.atlas_texture_id)];
  if (!atlas?.image_url) return null;
  return { clipName, sprite, atlas };
}

function ensureReplayAtlasImage(atlas) {
  const key = String(atlas.texture_id);
  const loaded = state.replayGhost.atlasImages.get(key);
  if (loaded?.complete && loaded.naturalWidth > 0) return Promise.resolve(loaded);
  if (!state.replayGhost.atlasPromises.has(key)) {
    const promise = new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        state.replayGhost.atlasImages.set(key, image);
        resolve(image);
      };
      image.onerror = () => reject(new Error(`Could not load the official character atlas: ${atlas.image_name || key}`));
      image.src = atlas.image_url;
    });
    state.replayGhost.atlasPromises.set(key, promise);
  }
  return state.replayGhost.atlasPromises.get(key);
}

function replayAtlasImage(atlas) {
  const key = String(atlas.texture_id);
  const loaded = state.replayGhost.atlasImages.get(key);
  if (loaded?.complete && loaded.naturalWidth > 0) return loaded;
  ensureReplayAtlasImage(atlas).catch((error) => {
    setReplayGhostStatus(error instanceof Error ? error.message : String(error));
  });
  return null;
}

function resizeReplayGhostCanvas() {
  const width = Math.max(1, gameHost.clientWidth);
  const height = Math.max(1, gameHost.clientHeight);
  const pixelRatio = Math.max(1, window.devicePixelRatio || 1);
  const targetWidth = Math.round(width * pixelRatio);
  const targetHeight = Math.round(height * pixelRatio);
  if (replayGhostCanvas.width !== targetWidth || replayGhostCanvas.height !== targetHeight) {
    replayGhostCanvas.width = targetWidth;
    replayGhostCanvas.height = targetHeight;
  }
  replayGhostContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  replayGhostContext.clearRect(0, 0, width, height);
  return { width, height };
}

function replayProjectionViewport(width, height, projection) {
  const actualAspect = width / Math.max(1, height);
  const minimumAspect = Number(projection.minimum_aspect);
  const maximumAspect = Number(projection.maximum_aspect);
  const clampedAspect = Math.max(minimumAspect, Math.min(maximumAspect, actualAspect));
  if (actualAspect > clampedAspect) {
    const viewportWidth = height * clampedAspect;
    return { x: (width - viewportWidth) / 2, y: 0, width: viewportWidth, height };
  }
  if (actualAspect < clampedAspect) {
    const viewportHeight = width / clampedAspect;
    return { x: 0, y: (height - viewportHeight) / 2, width, height: viewportHeight };
  }
  return { x: 0, y: 0, width, height };
}

function renderReplayGhost(now) {
  const viewportSize = resizeReplayGhostCanvas();
  const ghost = state.replayGhost;
  const practice = state.practice;
  const projection = ghost.roomPayload?.projection;
  const selectedRuns = [...ghost.selectedRuns.values()];

  const canAdvance = ghost.enabled
    && state.status === "running"
    && practice
    && !practice.paused
    && !practice.enteringScene
    && !document.hidden
    && selectedRuns.length > 0;
  if (canAdvance) {
    ghost.elapsedMs += Math.max(0, Math.min(100, now - ghost.lastFrameMs));
  }
  ghost.lastFrameMs = now;

  if (!ghost.enabled || !practice || !selectedRuns.length || !projection || state.status !== "running") {
    return;
  }
  if (!ghost.manifest) {
    setReplayGhostStatus("Loading the official character animation");
    return;
  }

  const baselineWorldHeight = Number(projection.baseline_world_height);
  if (!(baselineWorldHeight > 0)) return;
  const viewport = replayProjectionViewport(viewportSize.width, viewportSize.height, projection);
  const pixelsPerUnit = viewport.height / baselineWorldHeight;
  let rendered = 0;
  for (const entry of selectedRuns) {
    const run = entry.run;
    const frameCount = Math.min(Number(run.frame_count) || 0, run.frame_states?.length || 0);
    if (frameCount <= 0 || !(Number(run.total_time) > 0)) continue;
    const frameIntervalMs = Number(run.total_time) * 1000 / Math.max(1, frameCount - 1);
    const frameIndex = Math.min(frameCount - 1, Math.floor(ghost.elapsedMs / frameIntervalMs));
    const frameState = run.frame_states[frameIndex];
    const heroFrame = replayHeroFrame(frameState);
    if (!heroFrame) continue;
    const atlasImage = replayAtlasImage(heroFrame.atlas);
    if (!atlasImage) continue;
    const screenX = viewport.x + viewport.width / 2
      + (Number(frameState.x) - Number(practice.cameraX)) * pixelsPerUnit;
    const screenY = viewport.y + viewport.height / 2
      - (Number(frameState.y) - Number(practice.cameraY)) * pixelsPerUnit;
    const src = heroFrame.sprite.src_rect;
    const bounds = heroFrame.sprite.local_bounds;
    const unitWidth = Number(bounds.max_x) - Number(bounds.min_x);
    const unitHeight = Number(bounds.max_y) - Number(bounds.min_y);
    if (!(unitWidth > 0) || !(unitHeight > 0)) continue;
    const semantics = String(ghost.manifest.facing_right_semantics || "inverted");
    const facingRight = semantics === "natural" ? frameState.facing_right === true : frameState.facing_right === false;
    replayGhostContext.save();
    replayGhostContext.translate(screenX, screenY);
    replayGhostContext.scale(facingRight ? 1 : -1, 1);
    replayGhostContext.globalAlpha = Number(entry.opacity) || ghost.opacity;
    replayGhostContext.globalCompositeOperation = "screen";
    replayGhostContext.shadowColor = entry.color || "rgba(126, 231, 255, 0.9)";
    replayGhostContext.shadowBlur = 8;
    replayGhostContext.imageSmoothingEnabled = true;
    replayGhostContext.drawImage(atlasImage, Number(src.x), Number(src.y), Number(src.width), Number(src.height), Number(bounds.min_x) * pixelsPerUnit, -Number(bounds.max_y) * pixelsPerUnit, unitWidth * pixelsPerUnit, unitHeight * pixelsPerUnit);
    replayGhostContext.restore();
    rendered += 1;
  }
  if (rendered) {
    const failed = ghost.loadFailures.length;
    setReplayGhostStatus(failed
      ? `Replays playing: ${rendered}, failed: ${failed}`
      : `Replays playing: ${rendered}`);
  }
}

function formatTimer(milliseconds) {
  const hundredths = Math.floor(Math.max(0, milliseconds) / 10);
  const minutes = Math.floor(hundredths / 6000);
  const seconds = Math.floor(hundredths / 100) % 60;
  const fraction = hundredths % 100;
  if (minutes === 0) return `${seconds}.${String(fraction).padStart(2, "0")}`;
  return `${minutes}:${String(seconds).padStart(2, "0")}.${String(fraction).padStart(2, "0")}`;
}

function timerIsPaused() {
  return state.timer.runtimePaused;
}

function currentComparison() {
  return "neutral";
}

function formatTimerHours(milliseconds) {
  const hours = Math.floor(Math.max(0, milliseconds) / 3600000);
  const minutes = Math.floor(milliseconds / 60000) % 60;
  const seconds = Math.floor(milliseconds / 1000) % 60;
  return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function saveTimerStats() {
  if (timerStats.savePending) return;
  timerStats.savePending = true;
  window.setTimeout(() => {
    timerStats.savePending = false;
    try {
      localStorage.setItem(TIMER_STATS_KEY, JSON.stringify(timerStats));
    } catch {
      // A blocked storage API must not interrupt the official game timer.
    }
  }, 1000);
}

function updateTimerStats() {
  const timer = state.timer;
  const elapsedMs = Math.max(0, timer.realElapsedMs);
  const phase = timer.phase;
  if (phase === "running" && timerStats.lastPhase !== "running") {
    timerStats.attempts += 1;
  }
  if (elapsedMs > timerStats.lastRealElapsedMs) {
    timerStats.totalPlaytimeMs += elapsedMs - timerStats.lastRealElapsedMs;
  }
  if (phase === "finished" && timerStats.lastPhase !== "finished") {
    timerStats.successes += 1;
  }
  timer.completedSplits.forEach((milliseconds, index) => {
    const previous = timer.completedSplits[index - 1] || 0;
    const segmentMs = Math.max(0, milliseconds - previous);
    const best = Number(timerStats.bestSegments[index]);
    if (segmentMs > 0 && (!best || segmentMs < best)) timerStats.bestSegments[index] = segmentMs;
  });
  const changed = elapsedMs !== timerStats.lastRealElapsedMs || phase !== timerStats.lastPhase;
  timerStats.lastRealElapsedMs = elapsedMs;
  timerStats.lastPhase = phase;
  if (changed) saveTimerStats();
}

function renderTimer() {
  updateTimerStats();
  const completed = state.timer.completedSplits.length;
  const displayState = state.timer.phase === "running" && timerIsPaused()
    ? "paused"
    : state.timer.phase;
  liveTimer.dataset.timerState = displayState;
  liveTimer.dataset.comparison = currentComparison();
  timerClock.textContent = formatTimer(state.timer.elapsedMs);
  timerRealClock.textContent = formatTimer(state.timer.realElapsedMs);
  timerAttempts.textContent = String(timerStats.attempts);
  timerTotalPlaytime.textContent = formatTimerHours(timerStats.totalPlaytimeMs);
  timerSuccessChance.textContent = `${(timerStats.attempts ? timerStats.successes / timerStats.attempts * 100 : 0).toFixed(2)}%`;
  const bestSegments = TIMER_SEGMENTS.map((_, index) => Number(timerStats.bestSegments[index]) || 0);
  timerSumBest.textContent = bestSegments.every((value) => value > 0)
    ? formatTimer(bestSegments.reduce((sum, value) => sum + value, 0))
    : "\u2014";
  timerToggle.innerHTML = state.timer.phase === "running" ? "&#9208;" : "&#9654;";
  timerToggle.disabled = true;
  timerSplit.disabled = true;

  timerRows.forEach((row, index) => {
    const actual = state.timer.completedSplits[index];
    row.classList.toggle("completed", actual != null);
    row.classList.toggle(
      "current",
      state.timer.phase !== "finished" && index === Math.min(completed, TIMER_SEGMENTS.length - 1),
    );
    const roomTimeLabel = row.querySelector(".split-room-time");
    const totalTimeLabel = row.querySelector(".split-total-time");
    const previous = index === 0 ? 0 : state.timer.completedSplits[index - 1];
    roomTimeLabel.textContent = actual != null
      ? formatTimer(actual - previous)
      : "\u2014";
    totalTimeLabel.textContent = actual != null ? formatTimer(actual) : "\u2014";
  });
}

function resetPracticeTimer() {
  state.timer.phase = "waiting";
  state.timer.elapsedMs = 0;
  state.timer.realElapsedMs = 0;
  state.timer.completedSplits = [];
  state.timer.currentRoom = null;
  state.timer.activeSplitIndex = 0;
  state.timer.runtimePaused = true;
  state.timer.pauseReason = "Waiting for the official entrance";
  state.timer.eventSerial = 0;
  state.timer.lastEvent = "";
  state.practice = null;
  state.replayGhost.roomName = null;
  state.replayGhost.roomPayload = null;
  state.replayGhost.selectedRun = null;
  state.replayGhost.elapsedMs = 0;
  state.replayGhost.lastFrameMs = performance.now();
  replayGhostRun.disabled = true;
  replayGhostRun.innerHTML = '<option value="">Waiting to enter a room</option>';
  clearReplayGhostCanvas();
  setReplayGhostStatus(state.replayGhost.enabled ? "Waiting to enter a room" : "Ghost off");
  renderTimer();
}

function requestOfficialTimerReset() {
  resetPracticeTimer();
  sendDebugCommand("ResetPracticeTimer");
}

function startPracticeTimer() {
  // Timer start is owned by the official Unity state publisher.
}

function completeTimerSegment() {
  // Automatic splits are emitted by Unity; a browser click cannot fabricate one.
}

function applyPracticeState(practiceState) {
  const noclipKey = document.querySelector("[data-noclip-hotkey]");
  if (noclipKey) noclipKey.hidden = !practiceState.unifiedHotkeys && !state.frame?.contentWindow?.__originalPracticeKeyBindings;
  const previousRoom = state.timer.currentRoom;
  const pauseChanged = state.practice?.paused !== practiceState.paused;
  state.practice = practiceState;
  if (pauseChanged) {
    window.dispatchEvent(new CustomEvent("practice-pointer-mode", {
      detail: { editable: Boolean(practiceState.paused) },
    }));
  }
  state.timer.currentRoom = practiceState.currentRoom;
  if (previousRoom !== practiceState.currentRoom) {
    state.replayGhost.elapsedMs = 0;
    state.replayGhost.lastFrameMs = performance.now();
    if (practiceState.currentRoom) {
      loadReplayRoom(practiceState.currentRoom);
    }
  }
  const officialTimer = practiceState.timer;
  if (officialTimer) {
    state.timer.phase = officialTimer.phase || "waiting";
    state.timer.elapsedMs = Math.max(0, Number(officialTimer.gameTimeSeconds) || 0) * 1000;
    state.timer.realElapsedMs = Math.max(0, Number(officialTimer.realTimeSeconds) || 0) * 1000;
    state.timer.activeSplitIndex = Math.max(0, Number(officialTimer.activeSplitIndex) || 0);
    state.timer.completedSplits = Array.isArray(officialTimer.splitTimes)
      ? officialTimer.splitTimes.map((value) => Math.max(0, Number(value) || 0) * 1000)
      : [];
    state.timer.runtimePaused = Boolean(officialTimer.paused);
    state.timer.pauseReason = String(officialTimer.pauseReason || "");
    state.timer.eventSerial = Number(officialTimer.eventSerial) || 0;
    state.timer.lastEvent = String(officialTimer.lastEvent || "");
  } else {
    state.timer.runtimePaused = true;
    state.timer.pauseReason = state.status === "running" ? "Waiting for the official timer state" : "Loading the game build";
  }
  renderTimer();
}

function resetDebugButtonStates() {
  state.debugFlags.clear();
  for (const button of debugButtons) {
    if (!statefulDebugMethods.has(button.dataset.debugMethod)) continue;
    button.classList.remove("enabled");
    button.setAttribute("aria-pressed", "false");
  }
}

function setDebugButtonState(method, enabled) {
  if (!statefulDebugMethods.has(method)) return;
  const button = debugButtons.find((candidate) => candidate.dataset.debugMethod === method);
  if (!button) return;
  const active = Boolean(enabled);
  state.debugFlags.set(method, active);
  button.classList.toggle("enabled", active);
  button.setAttribute("aria-pressed", String(active));
}

function timerFrame(now) {
  renderTimer();
  renderReplayGhost(now);
  window.requestAnimationFrame(timerFrame);
}

function focusRunner() {
  state.frame?.focus();
  state.frame?.contentWindow?.focus();
}

function setLoading(title, detail = "", progress = 0) {
  loadingScreen.hidden = false;
  errorScreen.hidden = true;
  loadingTitle.textContent = title;
  loadingDetail.textContent = detail;
  progressFill.style.width = `${Math.max(0, Math.min(100, progress * 100))}%`;
  state.status = "loading";
  state.progress = progress;
  state.timer.runtimePaused = true;
  clearReplayGhostCanvas();
  renderTimer();
}

function showError(message) {
  loadingScreen.hidden = true;
  errorScreen.hidden = false;
  errorMessage.textContent = message;
  state.status = "error";
  state.timer.runtimePaused = true;
  clearReplayGhostCanvas();
  renderTimer();
}

function setReady(version) {
  loadingScreen.hidden = true;
  errorScreen.hidden = true;
  state.status = "running";
  state.progress = 1;
  liveTimer.hidden = false;
  state.timer.runtimePaused = Boolean(state.practice?.paused);
  if (state.practice?.currentRoom) {
    loadReplayRoom(state.practice.currentRoom);
  }
  renderTimer();
}

function waitForRunnerMounted(frame) {
  if (frame.dataset.mounted === "true") {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      window.removeEventListener("message", handleMessage);
      reject(new Error("The previous version's runner is not ready; switch cancelled"));
    }, 10000);

    function handleMessage(event) {
      if (
        event.source !== frame.contentWindow ||
        event.origin !== window.location.origin ||
        event.data?.type !== "practice-runner-mounted"
      ) {
        return;
      }
      window.clearTimeout(timeoutId);
      window.removeEventListener("message", handleMessage);
      frame.dataset.mounted = "true";
      resolve();
    }

    window.addEventListener("message", handleMessage);
  });
}

async function waitForRunnerQuit(frame) {
  await waitForRunnerMounted(frame);
  return new Promise((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      window.removeEventListener("message", handleMessage);
      reject(new Error("The previous version did not quit within 30 seconds; switch cancelled"));
    }, 30000);

    function handleMessage(event) {
      if (event.source !== frame.contentWindow || event.origin !== window.location.origin) {
        return;
      }
      if (event.data?.type === "practice-runner-quit-complete") {
        window.clearTimeout(timeoutId);
        window.removeEventListener("message", handleMessage);
        resolve();
      } else if (event.data?.type === "practice-runner-quit-error") {
        window.clearTimeout(timeoutId);
        window.removeEventListener("message", handleMessage);
        reject(new Error(event.data.message || "The previous version failed to quit"));
      }
    }

    window.addEventListener("message", handleMessage);
    frame.contentWindow.postMessage({ type: "practice-runner-quit" }, window.location.origin);
  });
}

async function destroyCurrentRunner() {
  const frame = state.frame;
  if (!frame) {
    return;
  }
  await waitForRunnerQuit(frame);
  frame.remove();
  state.frame = null;
  state.runningVersion = null;
  resetDebugButtonStates();
  resetPracticeTimer();
}

function createRunner(version) {
  const frame = document.createElement("iframe");
  frame.className = "game-runner";
  frame.title = `Hollow Knight ${version}`;
  frame.allow = "autoplay; fullscreen";
  frame.dataset.mounted = "false";
  frame.src = `/practice/runner?version=${encodeURIComponent(version)}&layout=16x9`;
  gameHost.prepend(frame);
  state.frame = frame;
  state.runningVersion = version;
}

async function switchVersion(version) {
  if (state.switching || version === state.runningVersion) {
    return;
  }

  const build = state.builds.get(version);
  state.selectedVersion = version;
  window.localStorage.setItem("hk-practice-version", version);
  window.localStorage.setItem("hk-practice-version-revision", "2");
  if (!build?.available) {
    showError(build?.error || `The official build for ${version} is unavailable`);
    return;
  }

  state.switching = true;
  for (const input of versionInputs) {
    input.disabled = true;
  }

  try {
    if (state.frame) {
      setLoading("Closing the current version", "Waiting for Unity to release the canvas, input and memory", 0);
      await destroyCurrentRunner();
    }
    setLoading(`Loading ${version}`, "Using this version's official assemblies and scenes", 0);
    createRunner(version);
  } catch (error) {
    showError(error instanceof Error ? error.message : String(error));
  } finally {
    state.switching = false;
    for (const input of versionInputs) {
      input.disabled = !state.builds.get(input.value)?.available;
    }
  }
}

function handleRunnerMessage(event) {
  if (!state.frame || event.source !== state.frame.contentWindow || event.origin !== window.location.origin) {
    return;
  }
  const message = event.data || {};
  if (message.version !== state.runningVersion) {
    return;
  }
  if (message.type === "practice-runner-mounted") {
    state.frame.contentWindow.postMessage({
      type: "practice-runner-build",
      version: message.version,
      build: state.builds.get(message.version),
      renderHeight,
    }, window.location.origin);
    state.frame.dataset.mounted = "true";
    resetDebugButtonStates();
    state.markersAvailable = false;
    renderMarkerSlots();
  } else if (message.type === "practice-runner-resolution") {
    resolutionStatus.textContent = `${message.width} × ${message.height}`;
  } else if (message.type === "practice-runner-progress") {
    setLoading(`Loading ${message.version}`, "Using this version's official assemblies and scenes", Number(message.progress) || 0);
  } else if (message.type === "practice-runner-ready") {
    setReady(message.version);
    focusRunner();
  } else if (message.type === "practice-runner-pointer-mode") {
    window.dispatchEvent(new CustomEvent("practice-pointer-mode", {
      detail: { editable: Boolean(message.editable) },
    }));
  } else if (message.type === "practice-runner-save-error") {
    const status = document.getElementById("practice-save-status");
    status.hidden = false;
    status.textContent = "Practice save: " + message.message;
  } else if (message.type === "practice-runner-profile-saved" || message.type === "practice-runner-profile-loaded") {
    document.getElementById("practice-save-status").hidden = true;
  } else if (message.type === "practice-runner-state") {
    applyPracticeState(message);
  } else if (message.type === "practice-runner-debug-state") {
    setDebugButtonState(String(message.method || ""), Boolean(message.enabled));
  } else if (message.type === "practice-runner-marker-state") {
    state.markers = { selected: Number(message.selected) || 1, slots: Array.isArray(message.slots) ? message.slots : [] };
    state.markersAvailable = true;
    renderMarkerSlots();
    } else if (message.type === "practice-runner-recovery") {
    setLoading("Returning to the start bench", message.room || "", 0.9);
  } else if (message.type === "practice-runner-replay-complete") {
    queueReplayExport(message.replay);
  } else if (message.type === "practice-runner-timer-command") {
    if (message.command === "reset") {
      resetPracticeTimer();
    }
  } else if (message.type === "practice-runner-error") {
    showError(message.message || `${message.version} failed to start`);
  }
}

function renderMarkerSlots() {
  for (const button of document.querySelectorAll("[data-marker-slot]")) {
    const slot = Number(button.dataset.markerSlot);
    const marker = state.markers.slots.find((entry) => entry.slot === slot);
    button.disabled = !state.markersAvailable;
    button.setAttribute("aria-pressed", String(slot === state.markers.selected));
    button.dataset.occupied = String(Boolean(marker?.occupied));
    const room = marker?.occupied ? (PRACTICE_ROOM_LABELS.get(marker.scene) || "Start") : "Empty";
    button.querySelector(".marker-location").textContent = room;
    button.title = marker?.occupied ? "Slot " + slot + ": " + room + " (" + marker.x.toFixed(1) + ", " + marker.y.toFixed(1) + ")" : "Slot " + slot + ": empty";
  }
  for (const button of document.querySelectorAll("[data-marker-control]")) {
    const selected = state.markers.slots.find((entry) => entry.slot === state.markers.selected);
    button.disabled = !state.markersAvailable || (button.dataset.debugMethod === "ReturnToSelectedPracticeReturnPoint" && !selected?.occupied);
  }
}

for (const button of document.querySelectorAll("[data-marker-slot]")) {
  button.addEventListener("click", () => sendDebugCommand("HandlePracticeSlotCommand", "select:" + button.dataset.markerSlot));
}

function sendDebugCommand(method, argument = "") {
  if (!state.frame?.contentWindow || state.status !== "running") {
    return false;
  }
  state.frame.contentWindow.postMessage(
    { type: "practice-debug-command", method, argument },
    window.location.origin,
  );
  focusRunner();
  return true;
}

let replayHeroManifestPromise;

function ensureReplayHeroManifest() {
  if (!replayHeroManifestPromise) replayHeroManifestPromise = loadReplayHeroManifest();
  return replayHeroManifestPromise;
}

async function ensureUnityAssetCache() {
  if (!("serviceWorker" in navigator)) return false;
  await navigator.serviceWorker.register("/unity-cache-sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) {
    await new Promise((resolve) => {
      navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true });
    });
  }
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => false);
  return true;
}

async function initialize() {
  const [, response] = await Promise.all([
    ensureUnityAssetCache(),
    fetch("/api/practice/builds", { cache: "no-store" }),
  ]);
  if (!response.ok) {
    throw new Error(`Could not load the version list: ${response.status}`);
  }
  const manifest = await readJsonResponse(response, "Build manifest");
  for (const build of manifest.versions || []) {
    state.builds.set(build.id, build);
    const input = versionInputs.find((candidate) => candidate.value === build.id);
    if (input) {
      input.disabled = !build.available;
    }
  }

  const preferenceRevision = window.localStorage.getItem("hk-practice-version-revision");
  const savedVersion = preferenceRevision === "2" ? window.localStorage.getItem("hk-practice-version") : null;
  const savedBuild = state.builds.get(savedVersion);
  const initialVersion = savedBuild?.available && savedBuild.replayCaptureAvailable ? savedVersion : manifest.defaultVersion;
  window.localStorage.setItem("hk-practice-version-revision", "2");
  const initialInput = versionInputs.find((input) => input.value === initialVersion);
  if (initialInput) {
    initialInput.checked = true;
  }
  await switchVersion(initialVersion);
}

for (const input of resolutionInputs) {
  input.addEventListener("change", () => {
    if (!input.checked) return;
    renderHeight = Number(input.value);
    if (state.frame?.dataset.mounted === "true") {
      state.frame.contentWindow.postMessage({ type: "practice-runner-resolution", height: renderHeight }, window.location.origin);
    }
  });
}

for (const input of versionInputs) {
  input.addEventListener("change", () => {
    if (input.checked) {
      switchVersion(input.value);
    }
  });
}

timerToggle.addEventListener("click", () => {
  focusRunner();
});

timerSplit.addEventListener("click", () => {
  focusRunner();
});

timerReset.addEventListener("click", () => {
  requestOfficialTimerReset();
  focusRunner();
});

window.addEventListener("keydown", (event) => {
  const frameWindow = state.frame?.contentWindow;
  if (frameWindow?.__originalPracticeKeyBindings) {
    dispatchPracticeKey(event, frameWindow);
    return;
  }
  // Previously published builds retain their existing keyboard bridge until the new package loads.
  const target = event.target;
  if (target instanceof Element && (target.closest("input, textarea, select") || target.isContentEditable)) return;
  const handleKey = frameWindow?.OriginalPracticeHandleKeyDown;
  if (typeof handleKey === "function") { handleKey(event); return; }
  if (event.code === "Escape" && state.frame && state.status === "running") {
    event.preventDefault();
    if (!event.repeat) {
      focusRunner();
      frameWindow.postMessage({ type: "practice-runner-escape", eventType: "keydown" }, window.location.origin);
    }
  }
});

window.addEventListener("message", (event) => {
  if (event.origin !== window.location.origin || event.source !== state.frame?.contentWindow) return;
  if (event.data?.type === "practice-keybindings") renderPracticeBindings(document, event.data.state);
});

document.addEventListener("visibilitychange", () => {
  state.replayGhost.lastFrameMs = performance.now();
  renderTimer();
});

replayGhostToggle.addEventListener("change", () => {
  state.replayGhost.enabled = replayGhostToggle.checked;
  replayGhostRun.disabled = !state.replayGhost.enabled || !(state.replayGhost.roomPayload?.runs?.length);
  state.replayGhost.elapsedMs = 0;
  state.replayGhost.lastFrameMs = performance.now();
  if (!state.replayGhost.enabled) {
    clearReplayGhostCanvas();
    setReplayGhostStatus("Ghost off");
  } else if (state.practice?.currentRoom) {
    ensureReplayHeroManifest().catch((error) => {
      setReplayGhostStatus(error instanceof Error ? error.message : String(error));
    });
    setReplayGhostStatus(state.replayGhost.selectedRun ? "Ghost on" : "Loading replays for this room");
    if (!state.replayGhost.roomPayload) loadReplayRoom(state.practice.currentRoom);
  } else {
    setReplayGhostStatus("Waiting to enter the Path of Pain");
  }
});

let socialSelectionToken = 0;
window.addEventListener("practice-replay-selection-change", async (event) => {
  const detail = event.detail || {};
  const sceneName = String(detail.sceneName || "");
  const selections = Array.isArray(detail.selected) ? detail.selected.slice(0, 8) : [];
  socialSelectionToken += 1;
  const token = socialSelectionToken;
  // A strength-only change (the slider) sends the same runs again: retune the shades that are
  // already running and leave their clock alone, instead of reloading and starting the race over.
  const sameRuns = selections.length > 0
    && selections.length === state.replayGhost.selectedRuns.size
    && selections.every((selection) => state.replayGhost.selectedRuns.has(String(selection.runId || "")));
  if (sameRuns) {
    for (const selection of selections) {
      const entry = state.replayGhost.selectedRuns.get(String(selection.runId || ""));
      const strength = Number(selection.opacity);
      if (Number.isFinite(strength)) entry.opacity = Math.max(0.2, Math.min(0.85, strength));
      if (selection.color) entry.color = String(selection.color);
    }
    state.replayGhost.enabled = true;
    setReplayGhostStatus(`Replays loaded: ${state.replayGhost.selectedRuns.size}`);
    return;
  }
  state.replayGhost.enabled = selections.length > 0;
  state.replayGhost.selectedRun = null;
  state.replayGhost.selectedRuns = new Map();
  state.replayGhost.loadFailures = [];
  state.replayGhost.elapsedMs = 0;
  state.replayGhost.lastFrameMs = performance.now();
  if (!selections.length) {
    clearReplayGhostCanvas();
    setReplayGhostStatus("Ghost off");
    return;
  }
  try {
    await ensureReplayHeroManifest();
  } catch (error) {
    setReplayGhostStatus(error instanceof Error ? error.message : String(error));
    return;
  }
  if (token !== socialSelectionToken) return;
  if (state.replayGhost.roomName !== sceneName || !state.replayGhost.roomPayload) {
    await loadReplayRoom(sceneName);
  }
  if (token !== socialSelectionToken) return;
  if (!state.replayGhost.roomPayload) {
    state.replayGhost.loadFailures = selections.map((selection) => ({
      runId: String(selection.runId || ""),
      message: "Could not load this room's base data",
    }));
    setReplayGhostStatus("Could not load this room's base data");
    return;
  }
  state.replayGhost.selectedRun = null;
  state.replayGhost.selectedRuns = new Map();
  setReplayGhostStatus(`Loading replays: ${selections.length}`);
  const results = await Promise.all(selections.map(async (selection) => {
    const runId = String(selection.runId || "");
    try {
      const response = await fetch(`/api/social/replays/${encodeURIComponent(String(selection.runId))}`, { cache: "no-store" });
      const payload = await readJsonResponse(response, "Build manifest");
      if (!response.ok) throw new Error(payload.detail || `Could not load the replay: ${response.status}`);
      const replay = payload.replay;
      if (replay?.scene_name !== sceneName) throw new Error("The replay's room does not match the current scene");
      const atlases = new Map();
      for (const frame of replay.frame_states || []) {
        const heroFrame = replayHeroFrame(frame);
        if (heroFrame) atlases.set(heroFrame.atlas.texture_id, heroFrame.atlas);
      }
      await Promise.all([...atlases.values()].map(ensureReplayAtlasImage));
      return {
        runId,
        entry: {
          run: replay,
          color: String(selection.color || "#7ee7ff"),
          opacity: Math.max(0.2, Math.min(0.85, Number(selection.opacity) || 0.58)),
        },
      };
    } catch (error) {
      return {
        runId,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }));
  if (token !== socialSelectionToken) return;
  const loaded = results.filter((result) => result.entry);
  state.replayGhost.selectedRuns = new Map(loaded.map((result) => [result.runId, result.entry]));
  state.replayGhost.loadFailures = results
    .filter((result) => result.error)
    .map((result) => ({ runId: result.runId, message: result.error }));
  const failed = state.replayGhost.loadFailures.length;
  setReplayGhostStatus(failed
    ? `Replays loaded: ${loaded.length}, failed: ${failed}`
    : `Replays loaded: ${loaded.length}`);
});

replayGhostRun.addEventListener("change", () => {
  selectReplayRun(replayGhostRun.value, true);
  if (state.replayGhost.enabled) setReplayGhostStatus("Ghost on");
});

replayGhostOpacity.addEventListener("input", () => {
  state.replayGhost.opacity = Math.max(0.2, Math.min(0.85, Number(replayGhostOpacity.value) || 0.55));
});

for (const button of debugButtons) {
  button.addEventListener("click", () => sendDebugCommand(button.dataset.debugMethod));
}

for (const [index, row] of timerRows.entries()) {
  const button = row.querySelector("[data-replay-room-export]");
  button.addEventListener("click", () => {
    exportReplay(state.replayCapture.latestByRoom.get(TIMER_SEGMENTS[index].room), button);
  });
}

// Delegated so the choices keep working even if Unity temporarily replaces focusable DOM around the overlay.
document.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target.closest("#replay-export-prompt [data-replay-action]") : null;
  if (!target || state.replayCapture.exporting) return;
  const action = target.dataset.replayAction;
  if (action === "save") beginReplaySave();
  else if (action === "login") startReplayLogin(target.dataset.provider); // must stay synchronous for window.open
  else if (action === "download") exportReplay(state.replayCapture.current);
  else if (action === "dismiss" || action === "close") closeCurrentReplayExport();
  else if (action === "back") {
    clearReplayError();
    setReplayStep("choose");
  }
});

replaySaveForm.addEventListener("submit", (event) => {
  event.preventDefault();
  submitReplaySave();
});

// Sent by the sign-in popup when it lands back on this site (see the top of this file).
window.addEventListener("message", (event) => {
  if (event.origin !== window.location.origin || event.data?.type !== "pop-login-complete") return;
  state.frame?.contentWindow.postMessage({ type: "practice-reload-profile" }, window.location.origin);
  window.dispatchEvent(new CustomEvent("practice-social-refresh"));
  checkReplayLogin();
});

window.addEventListener("message", handleRunnerMessage);
window.addEventListener("beforeunload", () => {
  if (state.frame?.contentWindow) {
    state.frame.contentWindow.postMessage({ type: "practice-runner-quit" }, window.location.origin);
  }
});

window.render_game_to_text = () => JSON.stringify({
  mode: state.status,
  selectedVersion: state.selectedVersion,
  runningVersion: state.runningVersion,
  switching: state.switching,
  progress: state.progress,
  locale: "en",
  markers: state.markers,
  practice: state.practice
    ? {
      currentRoom: state.practice.currentRoom,
      playerX: state.practice.playerX,
      playerY: state.practice.playerY,
      cameraX: state.practice.cameraX,
      cameraY: state.practice.cameraY,
      paused: state.practice.paused,
      enteringScene: state.practice.enteringScene,
    }
    : null,
  timer: {
    phase: state.timer.phase,
    elapsedSeconds: state.timer.elapsedMs / 1000,
    realElapsedSeconds: state.timer.realElapsedMs / 1000,
    currentRoom: state.timer.currentRoom,
    activeSegmentIndex: state.timer.activeSplitIndex,
    runtimePaused: state.timer.runtimePaused,
    pauseReason: state.timer.pauseReason,
    eventSerial: state.timer.eventSerial,
    lastEvent: state.timer.lastEvent,
    finishSignal: "Official PlayerData.newDataBindingSeal",
    splits: TIMER_SEGMENTS.map((segment, index) => ({
      name: segment.name,
      room: segment.room,
      actualSeconds: state.timer.completedSplits[index] == null
        ? null
        : state.timer.completedSplits[index] / 1000,
    })),
  },
  replayGhost: {
    enabled: state.replayGhost.enabled,
    room: state.replayGhost.roomName,
    player: state.replayGhost.selectedRun?.player_name || null,
    frame: state.replayGhost.selectedRun
      ? Math.min(
        Math.max(0, state.replayGhost.selectedRun.frame_count - 1),
        Math.floor(
          state.replayGhost.elapsedMs
          / Math.max(
            1,
            Number(state.replayGhost.selectedRun.total_time) * 1000
            / Math.max(1, state.replayGhost.selectedRun.frame_count - 1),
          ),
        ),
      )
      : null,
    opacity: state.replayGhost.opacity,
    status: state.replayGhost.statusText,
    selectedCount: state.replayGhost.selectedRuns.size,
    selectedRunIds: [...state.replayGhost.selectedRuns.keys()],
    loadFailures: state.replayGhost.loadFailures,
  },
  replayCapture: {
    pendingCount: state.replayCapture.queue.length + (state.replayCapture.current ? 1 : 0),
    currentRoom: state.replayCapture.current?.sceneName || null,
    exporting: state.replayCapture.exporting,
  },
  availableVersions: Array.from(state.builds.values()).map((build) => ({
    id: build.id,
    available: build.available,
    error: build.error || null,
  })),
  coordinateSystem: "Unity game coordinates are owned by the official runtime inside the child frame",
});

window.advanceTime = (milliseconds) => {
  state.replayGhost.elapsedMs += state.replayGhost.enabled
    ? Math.max(0, Number(milliseconds) || 0)
    : 0;
  state.replayGhost.lastFrameMs = performance.now();
  renderTimer();
  renderReplayGhost(state.replayGhost.lastFrameMs);
};

resetPracticeTimer();
window.requestAnimationFrame(timerFrame);

initialize().catch((error) => {
  showError(error instanceof Error ? error.message : String(error));
});

window.addEventListener("practice-account-changed", () => {
  state.frame?.contentWindow.postMessage({ type: "practice-reload-profile" }, window.location.origin);
});
