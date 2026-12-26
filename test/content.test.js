// content.js against a fake chrome + window: each batch gets a fresh port, "reset" drops it, pings keep the worker up.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");

function load() {
  const ports = [], listeners = [], posted = [], timers = [];
  const mkPort = () => {
    const p = { sent: [], disconnected: false, onMessage: { addListener() {} }, onDisconnect: { addListener(f) { p.dc = f; } },
      postMessage(m) { p.sent.push(m); }, disconnect() { p.disconnected = true; } };
    ports.push(p); return p;
  };
  const ctx = {
    chrome: { runtime: { getManifest: () => ({ version: "9.9.9" }), connect: mkPort } },
    document: { documentElement: { dataset: {} } },
    location: { origin: "https://costofexile.com" },
    window: null,
    setInterval: (f) => { timers.push(f); return timers.length; },
    clearInterval: (id) => { if (id) timers[id - 1] = null; },
  };
  ctx.window = { addEventListener: (t, f) => listeners.push(f), postMessage: (m) => posted.push(m) };
  vm.runInNewContext(fs.readFileSync(__dirname + "/../content.js", "utf8"), ctx);
  const page = (data) => listeners.forEach((f) => f({ source: ctx.window, origin: "https://costofexile.com", data: { source: "coe-page", ...data } }));
  return { ports, posted, timers, page };
}

test("every price batch opens a fresh port and closes the old one", () => {
  const h = load();
  h.page({ type: "price", jobs: [1] });
  h.page({ type: "price", jobs: [2] });
  assert.strictEqual(h.ports.length, 2);
  assert.ok(h.ports[0].disconnected, "old port closed");
  assert.deepStrictEqual(h.ports[1].sent[0].jobs, [2]);
});

test("pings the worker while connected; reset drops the port", () => {
  const h = load();
  h.page({ type: "price", jobs: [1] });
  const tick = h.timers.filter(Boolean).at(-1);
  tick();
  assert.strictEqual(h.ports[0].sent.at(-1).type, "ping");
  h.page({ type: "reset" });
  assert.ok(h.ports[0].disconnected);
  assert.strictEqual(h.timers.filter(Boolean).length, 0, "ping stopped");
});
