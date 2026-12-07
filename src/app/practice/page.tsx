import { ChevronRight, Download, Play, RotateCcw, SkipForward, X } from "lucide-react";
import Script from "next/script";

import { LOGIN_PROVIDERS, ProviderIcon, type LoginProvider } from "@/components/provider-icon";
import SocialReplayPanel from "@/components/social-replay-panel";

export const dynamic = "force-dynamic";

const versions = ["1.5.78.11833", "1.5.12620"] as const;
const loginProviders: LoginProvider[] = ["github", "discord", "x"];
// LiveSplit-style segments: name and icon (see public/static/icons/livesplit/SOURCE.md).
const timerSegments = [
  ["Normal Cycle", "cyclone-slash"],
  ["TAS R2", "monarch-wings"],
  ["Tss", "great-slash"],
  ["WR Cycle", "crystal-heart"],
] as const;
const debugActions = [
  ["ToggleNoclip", "Noclip", "F1"],
  ["ToggleInfiniteHealth", "Infinite health", "F2"],
  ["ToggleInfiniteSoul", "Infinite soul", "F3"],
  ["SetHazardRespawn", "Set hazard save", "F4"],
  ["ResetPracticeTimer", "Reset timer", "F5"],
  ["HazardRespawn", "Return to hazard save", "F6"],
] as const;

export default function PracticePage() {
  return (
    <>
      <link rel="stylesheet" href="/static/unity-practice.css?v=resolution-20261207" />
      <link rel="stylesheet" href="/static/social/social.css" />
      <aside id="extension-notice" className="extension-notice" role="status" aria-live="polite" hidden>
        <p id="extension-notice-text" />
        <button id="extension-notice-close" type="button" aria-label="Dismiss extension notice"><X size={18} aria-hidden="true" /></button>
      </aside>
      <main className="practice-stage">
        <section id="game-host" className="game-host" aria-label="Path of Pain practice scene">
          <canvas id="replay-ghost-canvas" className="replay-ghost-canvas" aria-hidden="true" />
          <section id="live-timer" className="live-timer" aria-label="Path of Pain timer" hidden>
            <header className="live-timer-header">
              <h1>Hollow Knight<span>Path of Pain</span></h1>
              <span id="timer-attempts">0</span>
            </header>
            <ol id="timer-splits" className="timer-splits">
              {timerSegments.map(([label, icon], index) => (
                <li data-segment-index={index} key={label}>
                  <span><img className="split-icon" src={`/static/icons/livesplit/${icon}.png`} alt="" width={18} height={18} />{label}</span>
                  <time className="split-room-time" aria-label="Room time" title="Room time">—</time>
                  <time className="split-total-time" aria-label="Total time" title="Total time">—</time>
                  <button className="split-export" type="button" data-replay-room-export={index} disabled title={`No recording for Room ${index + 1} yet`} aria-label={`Export Room ${index + 1} recording`}>
                    <Download size={13} aria-hidden="true" />
                    <output className="sr-only" role="status" />
                  </button>
                </li>
              ))}
            </ol>
            <div className="live-timer-clocks">
              <div className="live-timer-clock"><output id="timer-clock" aria-label="Game time" aria-live="off">0.00</output></div>
              <div className="live-timer-real"><output id="timer-real-clock" aria-label="Real time">0.00</output></div>
            </div>
            <footer className="live-timer-footer">
              <dl className="timer-details">
                <div><dt>Sum of Best Segments</dt><dd id="timer-sum-best">—</dd></div>
                <div><dt>Total Playtime</dt><dd id="timer-total-playtime">0:00:00</dd></div>
                <div><dt>Success Chance</dt><dd id="timer-success-chance">0.00%</dd></div>
              </dl>
              <div className="timer-actions">
                <button id="timer-toggle" type="button" title="Start or pause the timer" aria-label="Start or pause the timer"><Play size={12} /></button>
                <button id="timer-split" type="button" title="Split manually" aria-label="Split manually"><SkipForward size={12} /></button>
                <button id="timer-reset" type="button" title="Reset the timer" aria-label="Reset the timer"><RotateCcw size={12} /></button>
              </div>
            </footer>

            {/* Extra last row, shown when a room is finished. Sign-in and the name unfold beneath it. */}
            <section id="replay-export-prompt" className="timer-replay" aria-labelledby="replay-export-title" hidden>
              <div className="timer-replay-row">
                <strong id="replay-export-title" aria-live="polite">JSON recorded</strong>
                <div className="timer-replay-buttons" data-replay-step="choose">
                  <button type="button" className="timer-replay-primary" data-replay-action="download" title="Save replay file">Export</button>
                  <button type="button" className="timer-replay-primary" data-replay-action="save" title="Save this run to the leaderboard">Save</button>
                  <button type="button" className="timer-replay-icon" data-replay-action="dismiss" title="Don't save" aria-label="Don't save"><X size={11} aria-hidden="true" /></button>
                </div>
                <div className="timer-replay-buttons" data-replay-step="login" hidden>
                  {loginProviders.map((provider) => (
                    <button type="button" className="timer-replay-icon" data-replay-action="login" data-provider={provider} data-provider-name={LOGIN_PROVIDERS[provider].name} aria-label={`Sign in with ${LOGIN_PROVIDERS[provider].name}`} key={provider}>
                      <ProviderIcon provider={provider} />
                    </button>
                  ))}
                  <button type="button" className="timer-replay-icon" data-replay-action="back" title="Back" aria-label="Back"><X size={11} aria-hidden="true" /></button>
                </div>
                <div className="timer-replay-buttons" data-replay-step="name" hidden>
                  <button type="submit" form="replay-save-form" className="timer-replay-primary">Save</button>
                  <button type="button" className="timer-replay-icon" data-replay-action="back" title="Back" aria-label="Back"><X size={11} aria-hidden="true" /></button>
                </div>
                <div className="timer-replay-buttons" data-replay-step="done" hidden>
                  <button type="button" className="timer-replay-icon" data-replay-action="close" title="Close" aria-label="Close"><X size={11} aria-hidden="true" /></button>
                </div>
              </div>

              <p id="replay-login-hint" className="timer-replay-text" data-replay-step="login" hidden>Sign in to save</p>

              <form id="replay-save-form" data-replay-step="name" hidden>
                <label className="timer-replay-text" htmlFor="replay-player-name">Leaderboard name</label>
                <input id="replay-player-name" name="player_name" type="text" maxLength={24} required autoComplete="nickname" spellCheck={false} />
              </form>

              <p className="timer-replay-text timer-replay-done" data-replay-step="done" role="status" hidden>
                Saved as <strong id="replay-save-name" />
              </p>

              <button id="replay-export-download" type="button" className="timer-replay-link timer-replay-export" data-replay-action="download" hidden>Export file instead</button>
              <p id="replay-export-error" role="alert" hidden />
            </section>
          </section>

          <div id="loading-screen" className="loading-screen" role="status" aria-live="polite">
            <div className="seal" aria-hidden="true" />
            <p id="loading-title">Checking official game build</p>
            <div className="progress-track" aria-hidden="true"><span id="progress-fill" /></div>
            <p id="loading-detail" className="loading-detail" />
          </div>
          <div id="error-screen" className="error-screen" role="alert" hidden>
            <p>Launch failed</p>
            <strong id="error-message" />
          </div>
        </section>

        <aside id="debug-panel" className="debug-panel" aria-label="Debug panel">
          <div id="panel-resize" className="panel-resize" role="separator" tabIndex={0} aria-label="Debug panel" aria-orientation="vertical" aria-controls="debug-panel" aria-valuemin={240} aria-valuemax={560} aria-valuenow={276} title="Drag to resize · Double-click to reset" />
          <button id="panel-toggle" className="panel-toggle" type="button" aria-expanded="true" aria-controls="debug-content" aria-label="Collapse debug panel" title="Collapse debug panel">
            <ChevronRight size={17} aria-hidden="true" />
          </button>
          <div className="panel-scenery" aria-hidden="true">
            <img className="scenery-saw saw-a" src="/static/saw-blade.png" alt="" />
            <img className="scenery-saw saw-b" src="/static/saw-blade.png" alt="" />
            <img className="scenery-thorn thorn-a" src="/static/thorn-mid-back-02.png" alt="" />
            <img className="scenery-thorn thorn-b" src="/static/thorn-mid-back-02.png" alt="" />
            <img className="scenery-thorn thorn-c" src="/static/thorn-mid-back-02.png" alt="" />
            <img className="scenery-thorn thorn-d" src="/static/thorn-mid-back-02.png" alt="" />
          </div>
          <div id="debug-content" className="debug-content">
            <header className="practice-header">
              <img className="panel-knight" src="/static/hk-kingsbrand.png" alt="" />
            </header>

            <h2 className="panel-label">Version</h2>
            <fieldset className="version-picker" aria-label="Game version">
              {versions.map((version) => (
                <label className="version-option" key={version}>
                  <input type="radio" name="game-version" value={version} />
                  <span><strong>{version}</strong></span>
                </label>
              ))}
            </fieldset>

            <h2 className="panel-label">Resolution</h2>
            <fieldset className="version-picker resolution-picker" aria-label="Render resolution">
              {[720, 1080, 1440, 2160].map((height) => (
                <label className="version-option" key={height}>
                  <input type="radio" name="render-resolution" value={height} defaultChecked={height === 720} />
                  <span><strong>{height === 2160 ? "4K" : `${height}p`}</strong></span>
                </label>
              ))}
            </fieldset>
            <output id="resolution-status" className="resolution-status" aria-live="polite">1280 × 720</output>

            <h2 className="panel-label">Debug</h2>
            <fieldset className="debug-actions" aria-label="Debug actions">
              {debugActions.map(([method, label, key], index) => (
                <button type="button" data-debug-method={method} aria-pressed={method.startsWith("Toggle") ? "false" : undefined} key={method}><span className="debug-label">{label}</span><kbd data-practice-command={12 + index} data-noclip-hotkey={method === "ToggleNoclip" ? "true" : undefined} hidden={method === "ToggleNoclip"}>{key}</kbd></button>
              ))}
            </fieldset>

            <h2 className="panel-label marker-heading">Markers</h2>
            <div id="marker-slots" className="marker-slots" aria-label="Return point slots">
              {Array.from({ length: 9 }, (_, index) => (
                <button key={index} type="button" data-marker-slot={index + 1} aria-pressed={index === 0} disabled>
                  <kbd data-practice-command={index + 1}>{index + 1}</kbd><span className="marker-location">Empty</span>
                </button>
              ))}
            </div>
            <div className="marker-actions">
              <button type="button" data-debug-method="CreateSelectedPracticeReturnPoint" data-marker-control disabled>Mark <kbd data-practice-command="10">+ / F7</kbd></button>
              <button type="button" data-debug-method="ReturnToSelectedPracticeReturnPoint" data-marker-control disabled>Return <kbd data-practice-command="11">{String.fromCharCode(96)}</kbd></button>
            </div>
            <p id="practice-save-status" role="status" hidden />
            <div className="pause-hotkey">Pause <kbd data-practice-command="19">Esc</kbd></div>

            <div id="social-replay-root" aria-label="Replay community"><SocialReplayPanel /></div>
            <div hidden aria-hidden="true">
              <input id="replay-ghost-toggle" type="checkbox" />
              <select id="replay-ghost-run" defaultValue="" />
              <input id="replay-ghost-opacity" type="range" min="0.2" max="0.85" step="0.05" defaultValue="0.55" />
              <p id="replay-ghost-status" />
            </div>
          </div>
        </aside>
      </main>
      <Script src="/static/panel-layout.js?v=panel-layout-20261207" strategy="afterInteractive" />
      <Script src="/static/timer-layout.js?v=timer-layout-20261207" strategy="afterInteractive" />
      <Script type="module" src="/static/extension-notice.js?v=20261207" strategy="afterInteractive" />
      <Script type="module" src="/static/unity-practice.js?v=resolution-20261207&savestate=1" strategy="afterInteractive" />
    </>
  );
}
