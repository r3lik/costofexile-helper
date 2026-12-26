/* CostofExile.com Helper — content script, runs only on costofexile.com (and localhost for development).
   It tells the page the helper is installed and relays messages between the page and the
   background worker. It reads nothing from the page except messages addressed to it. */
(() => {
  const VERSION = chrome.runtime.getManifest().version;
  document.documentElement.dataset.coeHelper = VERSION;
  let port = null;
  const connect = () => {
    port = chrome.runtime.connect({ name: "coe" });
    port.onMessage.addListener((m) => window.postMessage({ source: "coe-helper", ...m }, location.origin));
    // the background worker stopped (browser killed it, extension reloaded): tell the page instead of going silent
    port.onDisconnect.addListener(() => { port = null; window.postMessage({ source: "coe-helper", type: "disconnected" }, location.origin); });
  };
  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const m = e.data;
    if (!m || m.source !== "coe-page") return;
    if (m.type === "hello") return window.postMessage({ source: "coe-helper", type: "hello", version: VERSION }, location.origin);
    if (m.type === "price" || m.type === "upgrade") { if (!port) connect(); port.postMessage({ type: m.type, jobs: m.jobs, divValue: m.divValue }); }
    if (m.type === "stop") { if (port) { port.disconnect(); port = null; } window.postMessage({ source: "coe-helper", type: "stopped", code: "user", message: "Stopped." }, location.origin); }
    if (m.type === "open") { if (!port) connect(); port.postMessage({ type: "open", job: m.job }); }
  });
  window.postMessage({ source: "coe-helper", type: "hello", version: VERSION }, location.origin);
})();
