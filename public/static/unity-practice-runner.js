import { matchesPracticeBinding } from "./practice-keybindings.js";
import { createPracticeProfileStore } from "./practice-profile.js";
"use strict";

const canvas = document.getElementById("unity-canvas");
const container = document.getElementById("unity-container");
const warningBanner = document.getElementById("unity-warning");
const version = new URLSearchParams(window.location.search).get("version");
const PRACTICE_ASPECT_WIDTH = 16;
const PRACTICE_ASPECT_HEIGHT = 9;
const RENDER_HEIGHTS = new Set([720, 1080, 1440, 2160]);
let renderHeight = 720;

function setRenderResolution(height) {
  if (!RENDER_HEIGHTS.has(height)) return;
  renderHeight = height;
  const width = height * PRACTICE_ASPECT_WIDTH / PRACTICE_ASPECT_HEIGHT;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  send("practice-runner-resolution", { width, height });
}

function fitPracticeCanvas() {
  const bounds = container.getBoundingClientRect();
  const maxWidth = Math.max(0, Math.floor(bounds.width));
  const maxHeight = Math.max(0, Math.floor(bounds.height));
  let width = Math.floor(maxWidth / PRACTICE_ASPECT_WIDTH) * PRACTICE_ASPECT_WIDTH;
  let height = (width / PRACTICE_ASPECT_WIDTH) * PRACTICE_ASPECT_HEIGHT;
  if (height > maxHeight) {
    height = Math.floor(maxHeight / PRACTICE_ASPECT_HEIGHT) * PRACTICE_ASPECT_HEIGHT;
    width = (height / PRACTICE_ASPECT_HEIGHT) * PRACTICE_ASPECT_WIDTH;
  }
  if (width < PRACTICE_ASPECT_WIDTH || height < PRACTICE_ASPECT_HEIGHT) {
    width = PRACTICE_ASPECT_WIDTH;
    height = PRACTICE_ASPECT_HEIGHT;
  }
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
}

fitPracticeCanvas();
new ResizeObserver(() => fitPracticeCanvas()).observe(container);

let profileLoaded = false;
let practiceControllerReady = false;
let profileLoading = false;
let profileRequested = false;
const profileStore = createPracticeProfileStore(version, { onError: error => send("practice-runner-save-error", { message: error.message }) });
window.OriginalPracticeReceiveProfile = async json => {
  if (!profileLoaded) return;
  try {
    const profile = JSON.parse(json);
    profile.slots = profile.slots.map(slot => slot?.scene ? slot : null);
    await profileStore.save(profile);
    send("practice-runner-profile-saved");
  } catch (error) {
    send("practice-runner-save-error", { message: error.message });
  }
};
async function loadProfile() {
  if (profileLoading) return;
  profileLoading = true;
  profileRequested = true;
  profileLoaded = false;
  window.__practiceProfileReady = false;
  try {
    const profile = await profileStore.load();
    unityInstance.SendMessage("Original WebGL Practice Launcher", "ImportPracticeProfile", JSON.stringify(profile));
  } catch (error) {
    profileLoading = false;
    send("practice-runner-save-error", { message: error.message });
  }
}
let unityInstance = null;
let loaderScript = null;
let quitting = false;
let statePollId = null;
let lastStateKey = "";
let originalPracticeState = null;
let replayRecording = null;
let replayAttemptId = null;
let pendingReplayTransition = null;
let closedReplayScene = null;
let lastBridgedState = null;
let practiceVisible = false;
let recoveryActive = false;
const PRACTICE_SCENES = new Set(["White_Palace_06", "White_Palace_18", "White_Palace_17", "White_Palace_19", "White_Palace_20"]);

async function readJsonResponse(response, context) {
  const text = await response.text();
  if (!text.trim()) throw new Error(`${context}: server returned an empty response`);
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("json")) throw new Error(`${context}: server returned non-JSON content`);
  try { return JSON.parse(text); }
  catch { throw new Error(`${context}: server returned malformed JSON`); }
}

const PRACTICE_REPLAY_ROUTES = new Map([
  ["White_Palace_18", { entry: "White_Palace_06", exit: "White_Palace_17" }],
  ["White_Palace_17", { entry: "White_Palace_18", exit: "White_Palace_19" }],
  ["White_Palace_19", { entry: "White_Palace_17", exit: "White_Palace_20" }],
  ["White_Palace_20", { entry: "White_Palace_19", exit: "White_Palace_06" }],
]);

const PRACTICE_REPLAY_SPLIT_INDEX = new Map([
  ["White_Palace_18", 1],
  ["White_Palace_17", 2],
  ["White_Palace_19", 3],
  ["White_Palace_20", 4],
]);

const activeAssists = new Set();
let attemptAssisted = false;

const originalConsoleLog = console.log.bind(console);
console.log = (...values) => {
  const line = values.map((value) => String(value)).join(" ");
  if (line.includes("ORIGINAL_PRACTICE_DEBUG_READY")) practiceControllerReady = true;
  if (line.includes("ORIGINAL_PRACTICE_PROFILE_LOADED")) {
    profileLoaded = true;
    profileLoading = false;
    window.__practiceProfileReady = true;
    send("practice-runner-profile-loaded");
  }
  const debugMatch = line.match(/ORIGINAL_PRACTICE_DEBUG_(NOCLIP|INFINITE_HEALTH|INFINITE_SOUL)\s+(enabled|disabled)/);
  if (debugMatch) {
    const methods = {
      NOCLIP: "ToggleNoclip",
      INFINITE_HEALTH: "ToggleInfiniteHealth",
      INFINITE_SOUL: "ToggleInfiniteSoul",
    };
    if (debugMatch[2] === "enabled") { activeAssists.add(debugMatch[1]); attemptAssisted = true; }
    else activeAssists.delete(debugMatch[1]);
    send("practice-runner-debug-state", {
      method: methods[debugMatch[1]],
      enabled: debugMatch[2] === "enabled",
    });
  }
  const markerSlotsIndex = line.indexOf("ORIGINAL_PRACTICE_MARKER_SLOTS ");
  if (markerSlotsIndex >= 0) {
    const record = line.slice(markerSlotsIndex);
    const selectedMatch = record.match(/selected=(\d+)/);
    const slotsText = record.split(" slots=")[1] || "";
    const slots = slotsText.split("|").filter(Boolean).map((entry) => {
      const [slot, occupied, scene, x, y] = entry.split(",");
      return { slot: Number(slot), occupied: occupied === "1", scene, x: Number(x) || 0, y: Number(y) || 0 };
    });
    send("practice-runner-marker-state", { selected: Number(selectedMatch?.[1]) || 1, slots });
  }
  const unexpectedIndex = line.indexOf("ORIGINAL_PRACTICE_UNEXPECTED_ROOM_ENTERED ");
  if (unexpectedIndex >= 0) send("practice-runner-recovery", { room: line.slice(unexpectedIndex).match(/scene=([^\s]+)/)?.[1] || "" });
  const markerIndex = line.indexOf("ORIGINAL_PRACTICE_STATE ");
  if (markerIndex >= 0) {
    const fields = {};
    const record = line.slice(markerIndex);
    for (const match of record.matchAll(/(\w+)=([^\s]+)/g)) {
      fields[match[1]] = match[2];
    }
    const acceptingInput = fields.acceptingInput === "True";
    originalPracticeState = {
      currentRoom: fields.scene || null,
      roomIndex: 0,
      roomCount: 4,
      mode: acceptingInput ? "playing" : "paused",
      paused: !acceptingInput,
      enteringScene: !acceptingInput,
      playerX: Number(fields.heroX) || 0,
      playerY: Number(fields.heroY) || 0,
      enemiesAlive: 0,
    };
    return;
  }
  originalConsoleLog(...values);
};

function send(type, payload = {}) {
  window.parent.postMessage({ type, version, ...payload }, window.location.origin);
}

function discardReplayRecording() {
  replayRecording = null;
  pendingReplayTransition = null;
}

function finishReplayRecording(recording, exitScene, completed, timerState) {
  if (!recording) return;
  const finishedScene = recording.scene;
  const route = PRACTICE_REPLAY_ROUTES.get(finishedScene);
  const isOfficialExit = route?.exit === exitScene;
  const requiresCompletion = finishedScene === "White_Palace_20";
  const expectedSplitIndex = PRACTICE_REPLAY_SPLIT_INDEX.get(finishedScene) || 0;
  const splitAdvanced = Boolean(
    timerState
    && Number(timerState.activeSplitIndex) === expectedSplitIndex
    && Number(timerState.eventSerial) > Number(recording.startEventSerial)
    && (requiresCompletion
      ? timerState.phase === "finished" && completed
      : timerState.lastEvent === "split")
  );
  if (
    isOfficialExit
    && splitAdvanced
    && (!requiresCompletion || completed)
    && recording.frames.length >= 2
  ) {
    const frames = recording.frames;
    const splitTimes = timerState.splitTimes;
    const totalTime = Number(splitTimes[expectedSplitIndex - 1])
      - (expectedSplitIndex === 1 ? 0 : Number(splitTimes[expectedSplitIndex - 2]));
    send("practice-runner-replay-complete", {
      replay: {
        format: "original-practice-replay-v1",
        gameVersion: version,
        assisted: attemptAssisted || activeAssists.size > 0,
        sceneName: recording.scene,
        entryFromScene: route.entry,
        exitToScene: route.exit,
        totalTime,
        frames,
      },
    });
  }
  closedReplayScene = finishedScene;
}

window.OriginalPracticeReceiveReplayFrame = (rawFrame) => {
  try {
    const frame = JSON.parse(rawFrame);
    if (frame.attemptId != null && frame.attemptId !== replayAttemptId) {
      discardReplayRecording();
      closedReplayScene = null;
      replayAttemptId = frame.attemptId;
      attemptAssisted = activeAssists.size > 0;
    }
    const route = PRACTICE_REPLAY_ROUTES.get(frame.scene);
    if (!route) return;
    if (closedReplayScene === frame.scene) return;
    if (closedReplayScene && closedReplayScene !== frame.scene) {
      closedReplayScene = null;
    }
    if (replayRecording?.scene !== frame.scene) {
      if (replayRecording) {
        pendingReplayTransition = {
          recording: replayRecording,
          exitScene: frame.scene,
        };
      }
      replayRecording = {
        scene: frame.scene,
        frames: [],
        startEventSerial: Number(lastBridgedState?.timer?.eventSerial) || 0,
      };
    }
    replayRecording.frames.push({
      elapsed: Number(frame.elapsed) || 0,
      x: Number(frame.x) || 0,
      y: Number(frame.y) || 0,
      facingRight: Boolean(frame.facingRight),
      animClip: String(frame.clip || ""),
      animFrame: Math.max(0, Math.floor(Number(frame.animFrame) || 0)),
    });
  } catch (error) {
    console.error("Could not read replay frame", error);
  }
};

function showBanner(message, type) {
  const item = document.createElement("div");
  item.textContent = message;
  item.dataset.type = type || "warning";
  warningBanner.appendChild(item);
  if (type !== "error") {
    window.setTimeout(() => item.remove(), 5000);
  }
}

function readCompactPracticeState() {
  if (typeof window.__originalPracticeState === "string" && window.__originalPracticeState) {
    const officialState = JSON.parse(window.__originalPracticeState);
    const gameState = officialState.gameState || "INACTIVE";
    const uiState = officialState.uiState || "INACTIVE";
    const transitionState = officialState.transitionState || "WAITING_TO_ENTER_LEVEL";
    const acceptingInput = Boolean(officialState.acceptingInput);
    const paused = (
      ((gameState === "PLAYING" || gameState === "ENTERING_LEVEL") && uiState !== "PLAYING")
      || (gameState !== "PLAYING" && !acceptingInput)
      || gameState === "EXITING_LEVEL"
      || gameState === "LOADING"
      || transitionState === "WAITING_TO_ENTER_LEVEL"
    );
    return {
      currentRoom: officialState.scene || null,
      unifiedHotkeys: Boolean(window.__originalPracticeKeyBindings) || typeof window.OriginalPracticeHandleKeyDown === "function",
      nextScene: officialState.nextScene || "",
      roomIndex: 0,
      roomCount: 4,
      mode: paused ? "paused" : "playing",
      gameState,
      uiState,
      transitionState,
      acceptingInput,
      paused,
      enteringScene: Boolean(officialState.enteringScene),
      completed: Boolean(officialState.completed),
      atBench: Boolean(officialState.atBench),
      playerX: Number(officialState.heroX) || 0,
      playerY: Number(officialState.heroY) || 0,
      cameraX: Number(officialState.cameraX) || 0,
      cameraY: Number(officialState.cameraY) || 0,
      health: Number(officialState.health) || 0,
      maxHealth: Number(officialState.maxHealth) || 0,
      maxHealthBase: Number(officialState.maxHealthBase) || 0,
      maxHealthCap: Number(officialState.maxHealthCap) || 0,
      mpCharge: Number(officialState.MPCharge) || 0,
      maxMP: Number(officialState.maxMP) || 0,
      mpReserve: Number(officialState.MPReserve) || 0,
      mpReserveMax: Number(officialState.MPReserveMax) || 0,
      mpReserveCap: Number(officialState.MPReserveCap) || 0,
      hasShadowDash: Boolean(officialState.hasShadowDash),
      canShadowDash: Boolean(officialState.canShadowDash),
      fireballLevel: Number(officialState.fireballLevel) || 0,
      quakeLevel: Number(officialState.quakeLevel) || 0,
      screamLevel: Number(officialState.screamLevel) || 0,
      shadeFireballLevel: Number(officialState.shadeFireballLevel) || 0,
      shadeQuakeLevel: Number(officialState.shadeQuakeLevel) || 0,
      shadeScreamLevel: Number(officialState.shadeScreamLevel) || 0,
      hasDoubleJump: Boolean(officialState.hasDoubleJump),
      hasWalljump: Boolean(officialState.hasWalljump),
      hasSuperDash: Boolean(officialState.hasSuperDash),
      enemiesAlive: 0,
      cameraTeleporting: Boolean(officialState.cameraTeleporting),
      hazardRespawning: Boolean(officialState.hazardRespawning),
      tilemapDirty: Boolean(officialState.tilemapDirty),
      usesSceneTransitionRoutine: Boolean(officialState.usesSceneTransitionRoutine),
      timer: officialState.timer || null,
    };
  }
  if (typeof window.__unityPracticeState !== "string" || !window.__unityPracticeState) {
    return originalPracticeState;
  }
  const practiceState = JSON.parse(window.__unityPracticeState);
  const enemies = Array.isArray(practiceState.enemies) ? practiceState.enemies : [];
  return {
    currentRoom: practiceState.current_room || null,
    nextScene: practiceState.next_scene || "",
    roomIndex: Number(practiceState.room_index) || 0,
    roomCount: Number(practiceState.room_count) || 0,
    mode: practiceState.mode || "playing",
    paused: Boolean(practiceState.input?.paused),
    enteringScene: Boolean(practiceState.player?.entering_scene),
    completed: Boolean(practiceState.completed),
    playerX: Number(practiceState.player?.x) || 0,
    playerY: Number(practiceState.player?.y) || 0,
    cameraX: Number(practiceState.camera?.x) || 0,
    cameraY: Number(practiceState.camera?.y) || 0,
    health: Number(practiceState.player?.health) || 0,
    maxHealth: Number(practiceState.player?.max_health) || 0,
    maxHealthBase: Number(practiceState.player?.max_health_base) || 0,
    maxHealthCap: Number(practiceState.player?.max_health_cap) || 0,
    mpCharge: Number(practiceState.player?.mp_charge) || 0,
    maxMP: Number(practiceState.player?.max_mp) || 0,
    mpReserve: Number(practiceState.player?.mp_reserve) || 0,
    mpReserveMax: Number(practiceState.player?.mp_reserve_max) || 0,
    mpReserveCap: Number(practiceState.player?.mp_reserve_cap) || 0,
    hasShadowDash: Boolean(practiceState.player?.has_shadow_dash),
    canShadowDash: Boolean(practiceState.player?.can_shadow_dash),
    fireballLevel: Number(practiceState.player?.fireball_level) || 0,
    quakeLevel: Number(practiceState.player?.quake_level) || 0,
    screamLevel: Number(practiceState.player?.scream_level) || 0,
    shadeFireballLevel: Number(practiceState.player?.shade_fireball_level) || 0,
    shadeQuakeLevel: Number(practiceState.player?.shade_quake_level) || 0,
    shadeScreamLevel: Number(practiceState.player?.shade_scream_level) || 0,
    hasDoubleJump: Boolean(practiceState.player?.has_double_jump),
    hasWalljump: Boolean(practiceState.player?.has_walljump),
    hasSuperDash: Boolean(practiceState.player?.has_super_dash),
    enemiesAlive: enemies.filter((enemy) => Number(enemy.hp) > 0).length,
    cameraTeleporting: false,
    hazardRespawning: false,
    tilemapDirty: false,
    usesSceneTransitionRoutine: false,
    timer: null,
  };
}

function startStateBridge() {
  window.clearInterval(statePollId);
  statePollId = window.setInterval(() => {
    try {
      const compactState = readCompactPracticeState();
      if (!compactState) return;
      if (practiceVisible && compactState.currentRoom && compactState.currentRoom !== "Room_Sly_Storeroom" && !PRACTICE_SCENES.has(compactState.currentRoom) && !recoveryActive) {
        recoveryActive = true;
        discardReplayRecording();
        send("practice-runner-recovery", { room: compactState.currentRoom });
        unityInstance?.SendMessage("Original WebGL Practice Launcher", "ReturnToPracticeSpawn");
      }
      if (compactState.currentRoom === "White_Palace_06" && compactState.atBench === true) {
        const becameReady = !practiceVisible || recoveryActive;
        practiceVisible = true;
        recoveryActive = false;
        canvas.style.setProperty("visibility", "visible", "important");
        if (becameReady) {
          canvas.focus();
          send("practice-runner-ready");
        }
      }
      if (practiceVisible && practiceControllerReady && !profileRequested) loadProfile();
      if (closedReplayScene && closedReplayScene !== compactState.currentRoom) {
        closedReplayScene = null;
      }
      if (pendingReplayTransition && pendingReplayTransition.exitScene === compactState.currentRoom) {
        finishReplayRecording(
          pendingReplayTransition.recording,
          pendingReplayTransition.exitScene,
          compactState.completed,
          compactState.timer,
        );
        pendingReplayTransition = null;
      } else if (
        replayRecording?.scene === "White_Palace_20"
        && compactState.completed
        && !lastBridgedState?.completed
      ) {
        finishReplayRecording(replayRecording, "White_Palace_06", true, compactState.timer);
      }
      const stateKey = JSON.stringify(compactState);
      if (stateKey === lastStateKey) return;
      lastStateKey = stateKey;
      lastBridgedState = compactState;
      send("practice-runner-state", compactState);
    } catch (error) {
      console.error("Could not read the Path of Pain timer state", error);
    }
  }, 100);
}

function handleTimerHotkey(event) {
  const bindings = window.__originalPracticeKeyBindings;
  if (bindings) {
    if (bindings.listening || bindings.actions.some(action => action.bindings.some(binding => matchesPracticeBinding(event, binding)))) {
      // Native InControl executes the action; suppress only the browser's default (e.g. F5 reload).
      event.preventDefault();
    }
    return;
  }
  if (typeof window.OriginalPracticeHandleKeyDown === "function") return;
  if (event.code !== "F5" && event.code !== "F6") return;
  event.preventDefault();
  if (!event.repeat && event.code === "F5" && unityInstance) unityInstance.SendMessage("Original WebGL Practice Launcher", "ResetPracticeTimer");
}
window.addEventListener("practice-keybindings", (event) => send("practice-keybindings", { state: event.detail }));

async function readBuild() {
  const response = await fetch("/api/practice/builds", { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Could not load the version list: ${response.status}`);
  }
  const manifest = await readJsonResponse(response, "Build manifest");
  const build = (manifest.versions || []).find((candidate) => candidate.id === version);
  if (!build) {
    throw new Error(`Unknown game version: ${version || "not specified"}`);
  }
  if (!build.available) {
    throw new Error(build.error || `The official build for ${version} is unavailable`);
  }
  return build;
}

function loadScript(url) {
  return new Promise((resolve, reject) => {
    loaderScript = document.createElement("script");
    loaderScript.src = url;
    loaderScript.onload = resolve;
    loaderScript.onerror = () => reject(new Error(`Could not load the Unity loader for ${version}`));
    document.body.appendChild(loaderScript);
  });
}

async function start(build) {
  if (!build) build = await readBuild();
  await loadScript(build.loaderUrl);
  if (typeof window.createUnityInstance !== "function") {
    throw new Error(`The Unity loader for ${version} does not provide a start function`);
  }

  const config = {
    arguments: [],
    dataUrl: build.dataUrl,
    frameworkUrl: build.frameworkUrl,
    codeUrl: build.codeUrl,
    streamingAssetsUrl: build.streamingAssetsUrl,
    companyName: build.companyName,
    productName: build.productName,
    productVersion: build.productVersion,
    showBanner,
    matchWebGLToCanvasSize: false,
    devicePixelRatio: 1,
  };
  fitPracticeCanvas();
  setRenderResolution(renderHeight);
  unityInstance = await window.createUnityInstance(canvas, config, (progress) => {
    send("practice-runner-progress", { progress });
  });
  startStateBridge();
}

async function quit() {
  if (quitting) {
    return;
  }
  quitting = true;
  try {
    await profileStore.flush();
    if (unityInstance) {
      await unityInstance.Quit();
      unityInstance = null;
    }
    window.clearInterval(statePollId);
    statePollId = null;
    lastStateKey = "";
    lastBridgedState = null;
    practiceVisible = false;
    closedReplayScene = null;
    discardReplayRecording();
    delete window.OriginalPracticeReceiveReplayFrame;
    window.removeEventListener("message", handleMessage);
    loaderScript?.remove();
    loaderScript = null;
    canvas.remove();
    warningBanner.replaceChildren();
    container.replaceChildren();
    send("practice-runner-quit-complete");
  } catch (error) {
    quitting = false;
    send("practice-runner-quit-error", {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

function handleMessage(event) {
  if (event.source !== window.parent || event.origin !== window.location.origin) {
    return;
  }
  if (event.data?.type === "practice-runner-build" && event.data.version === version) {
    setRenderResolution(event.data.renderHeight ?? 720);
    start(event.data.build).catch(reportStartError);
  } else if (event.data?.type === "practice-runner-resolution") {
    setRenderResolution(event.data.height);
  } else if (event.data?.type === "practice-runner-quit") {
    quit();
  } else if (event.data?.type === "practice-reload-profile") {
    loadProfile();
  } else if (event.data?.type === "practice-runner-escape") {
    if (event.data.eventType !== "keydown" || !unityInstance) return;
    canvas.focus();
    unityInstance.SendMessage("_UIManager", "TogglePauseGame");
  } else if (event.data?.type === "practice-debug-command") {
    if (!unityInstance || !profileLoaded) {
      return;
    }
    const method = String(event.data.method || "");
    const allowedMethods = new Set([
      "DumpPracticeRenderState",
      "ToggleNoclip",
      "ToggleInfiniteHealth",
      "ToggleInfiniteSoul",
      "SetHazardRespawn",
      "SetPracticeReturnPoint",
      "HazardRespawn",
      "ResetPracticeTimer",
      "ReturnToPracticeSpawn",
      "ReturnToMarkedPoint",
      "CreateSelectedPracticeReturnPoint",
      "ReturnToSelectedPracticeReturnPoint",
      "HandlePracticeSlotCommand",
    ]);
    if (allowedMethods.has(method)) {
      const argument = String(event.data.argument || "");
      if (method === "HandlePracticeSlotCommand") unityInstance.SendMessage("Original WebGL Practice Launcher", method, argument);
      else unityInstance.SendMessage("Original WebGL Practice Launcher", method);
    }
  }
}

window.addEventListener("message", handleMessage);
window.addEventListener("keydown", handleTimerHotkey, { capture: true });
document.addEventListener("pointerlockchange", () => {
  send("practice-runner-pointer-mode", { editable: !document.pointerLockElement });
});
function reportStartError(error) {
  send("practice-runner-error", {
    message: error instanceof Error ? error.message : String(error),
  });
}

if (window.parent === window) start().catch(reportStartError);
else send("practice-runner-mounted");
