import Script from "next/script";

export const dynamic = "force-dynamic";
export const metadata = { title: "Path of Pain runner" };

export default function PracticeRunnerPage() {
  return (
    <>
      <link rel="stylesheet" href="/static/unity-practice-runner.css?v=respawn-20261207" />
      <div id="unity-container">
        <canvas id="unity-canvas" tabIndex={-1} aria-label="Hollow Knight" />
        <div id="unity-warning" aria-live="polite" />
      </div>
      <Script type="module" src="/static/unity-practice-runner.js?v=keybindings-20261207&savestate=1" strategy="afterInteractive" />
    </>
  );
}
