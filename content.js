/* CostofExile.com Helper — content script, runs only on costofexile.com (and localhost for development).
   It tells the page the helper is installed and relays messages between the page and the
   background worker. It reads nothing from the page except messages addressed to it. */
(() => {
  const VERSION = chrome.runtime.getManifest().version;
  document.documentElement.dataset.coeHelper = VERSION;
  let port = null, ping = null;
  const drop = () => { clearInterval(ping); if (port) { try { port.disconnect(); } catch { /* already gone */ } } port = null; };
  // Every batch gets a fresh connection: a port to a worker Chrome froze or killed can stay "open" here without
  // ever answering, and a retry over it went nowhere (the player saw "no word from the helper" twice).
  const connect = () => {
    drop();
    port = chrome.runtime.connect({ name: "coe" });
    port.onMessage.addListener((m) => window.postMessage({ source: "coe-helper", ...m }, location.origin));
    // the background worker stopped (browser killed it, extension reloaded): tell the page instead of going silent
    port.onDisconnect.addListener(() => { clearInterval(ping); port = null; window.postMessage({ source: "coe-helper", type: "disconnected" }, location.origin); });
    // a message arriving at the worker keeps Chrome from stopping it during long rate-limit waits (38 s+)
    ping = setInterval(() => { try { port && port.postMessage({ type: "ping" }); } catch { /* onDisconnect handles it */ } }, 10000);
  };
  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const m = e.data;
    if (!m || m.source !== "coe-page") return;
    if (m.type === "hello") return window.postMessage({ source: "coe-helper", type: "hello", version: VERSION }, location.origin);
    if (m.type === "price" || m.type === "upgrade") { connect(); port.postMessage({ type: m.type, jobs: m.jobs, divValue: m.divValue }); }
    if (m.type === "stop") { if (port) { port.disconnect(); port = null; } window.postMessage({ source: "coe-helper", type: "stopped", code: "user", message: "Stopped." }, location.origin); }
    if (m.type === "reset") drop();   // the page gave up on a silent batch: forget the connection
    if (m.type === "open") { if (!port) connect(); port.postMessage({ type: "open", job: m.job }); }
  });
  window.postMessage({ source: "coe-helper", type: "hello", version: VERSION }, location.origin);
})();
