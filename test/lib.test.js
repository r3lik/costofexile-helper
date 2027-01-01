// node --test test/
const { test } = require("node:test");
const assert = require("node:assert");
require("../lib.js");
const { parseRules, RateGate, toDivine, cleanPrices, median } = globalThis.CoeLib;

const H = (o) => ({ get: (k) => o[k] ?? null });

test("parses GGG rate-limit headers (values seen live on 2026-12-23)", () => {
  const r = parseRules(H({
    "X-Rate-Limit-Rules": "Ip",
    "X-Rate-Limit-Ip": "5:10:60,15:60:300,30:300:1800,600:21600:3600",
    "X-Rate-Limit-Ip-State": "1:10:0,2:60:0,2:300:0,3:21600:0",
  }));
  assert.deepStrictEqual(r.map((x) => [x.max, x.period, x.used]), [[5, 10, 1], [15, 60, 2], [30, 300, 2], [600, 21600, 3]]);
});

test("gate allows four fifths of the limit, then waits for the window", () => {
  let t = 0;
  const g = new RateGate([{ max: 5, period: 10 }], () => t);
  for (let i = 0; i < 4; i++) { assert.strictEqual(g.wait(), 0); g.record(); t += 100; }
  const w = g.wait(); // 4 = floor(5*4/5) used in the last 10 s
  assert.ok(w > 9000 && w < 10500, `waited ${w}`);
  t += w;
  assert.strictEqual(g.wait(), 0);
});

test("the trade site's count of our own requests is not waited for twice", () => {
  // a real run: 12 searches in 29 s hit the 12-a-minute cap; once the oldest aged out the helper waited 29 s more,
  // until the site's last report ("12 used") was a minute old, although all 12 were its own
  let t = 0;
  const g = new RateGate([{ max: 15, period: 60 }], () => t);
  for (let i = 0; i < 12; i++) {
    assert.strictEqual(g.wait(), 0); g.record();
    g.update(H({ "X-Rate-Limit-Rules": "Ip", "X-Rate-Limit-Ip": "15:60:300", "X-Rate-Limit-Ip-State": `${i + 1}:60:0` }));
    t += 2600;
  }
  const w = g.wait();                                   // the first request was 31.2 s ago
  assert.ok(w > 28000 && w < 30000, `waited ${w}`);
  t += w;
  assert.strictEqual(g.wait(), 0);                      // no second wait
  assert.strictEqual(g.binding(), null);
});

test("searches the player made elsewhere still count, on top of ours", () => {
  let t = 0;
  const g = new RateGate([{ max: 15, period: 60 }], () => t);
  g.record();
  g.update(H({ "X-Rate-Limit-Rules": "Ip", "X-Rate-Limit-Ip": "15:60:300", "X-Rate-Limit-Ip-State": "9:60:0" }));   // 8 are not ours
  for (let i = 0; i < 3; i++) { t += 1000; assert.strictEqual(g.wait(), 0); g.record(); }   // 4 of ours + 8 = the cap of 12
  t += 1000;
  assert.ok(g.wait() > 50000);
  assert.deepEqual(g.binding(), { max: 15, period: 60, cap: 12, used: 12 });
});

test("gate respects what the player already used in another tab", () => {
  let t = 1000;
  const g = new RateGate([{ max: 15, period: 60 }], () => t);
  g.update(H({ "X-Rate-Limit-Rules": "Ip", "X-Rate-Limit-Ip": "15:60:300", "X-Rate-Limit-Ip-State": "12:60:0" }));
  assert.ok(g.wait() > 59000);
});

test("converts listings to divine and drops bait prices", () => {
  const L = (amount, currency) => ({ listing: { price: { amount, currency } } });
  const divs = toDivine([L(1, "divine"), L(311, "exalted"), L(30, "chaos"), L(5, "mystery"), L(2, "divine"), L(10, "exalted"),
    L(1, "divine"), L(1.2, "divine")], { exalted: 1 / 311, chaos: 1 / 25.76 });
  assert.strictEqual(divs.length, 7); // unknown currency skipped
  const clean = cleanPrices(divs);
  assert.ok(!clean.some((d) => d < 0.1), "10 ex bait listing dropped");
  assert.ok(Math.abs(median(clean) - 1.0) < 0.2);
});

test("few listings: cheap ones are kept (real quiver search: 5c, 1, 12, 30 div)", () => {
  const L = (amount, currency) => ({ listing: { price: { amount, currency } } });
  const divs = toDivine([L(5, "chaos"), L(1, "divine"), L(12, "divine"), L(30, "divine")], { chaos: 0.05136 });
  assert.strictEqual(cleanPrices(divs).length, 4);
  assert.ok(cleanPrices(divs)[0] < 0.3);
});

test("listing mods arrive as objects from trade2: keep their text (real fetch shape, 2026-12-26)", () => {
  const { compactListing } = globalThis.CoeLib || require("../lib.js");
  const l = { listing: { price: { amount: 1, currency: "alch" } }, item: { id: "abc", baseType: "Utility Wraps", frameType: 2,
    explicitMods: [{ description: "+128 to maximum Life", hash: "stat.explicit.stat_3299347043", mods: [] },
                   { description: "+11% to [Resistances|Cold Resistance]", mods: [] }], fracturedMods: ["+30 to Dexterity"] } };
  const c = compactListing(l, { alch: 0.01 });
  assert.deepStrictEqual(c.mods.e, ["+128 to maximum Life", "+11% to [Resistances|Cold Resistance]"]);
  assert.deepStrictEqual(c.mods.f, ["+30 to Dexterity"]);
  assert.strictEqual(c.div, 0.01);
});

test("a listing keeps its level requirement (1.0.7)", () => {
  const { compactListing } = globalThis.CoeLib || require("../lib.js");
  const mk = (requirements) => compactListing({ listing: { price: { amount: 1, currency: "divine" } }, item: { id: "a", baseType: "Heavy Bow", requirements } }, {});
  assert.strictEqual(mk([{ name: "Level", values: [["65", 0]], displayMode: 0 }, { name: "Dex", values: [["142", 0]] }]).req, 65);
  assert.strictEqual(mk([{ name: "[Level]", values: [["33", 0]] }]).req, 33);
  assert.strictEqual(mk(undefined).req, undefined);
  assert.strictEqual(mk([{ name: "Level", values: [["oops", 0]] }]).req, undefined);
});

test("a listing keeps its quality and socket count (1.0.8)", () => {
  const { compactListing } = globalThis.CoeLib || require("../lib.js");
  const mk = (item) => compactListing({ listing: { price: { amount: 1, currency: "divine" } }, item: { id: "a", baseType: "Heavy Bow", ...item } }, {});
  const c = mk({ properties: [{ name: "[Bow]", values: [] }, { name: "[Quality]", values: [["+20%", 1]] }], sockets: [{ group: 0, type: "rune" }, { group: 1, type: "rune" }] });
  assert.strictEqual(c.quality, 20); assert.strictEqual(c.sockets, 2);
  assert.strictEqual(mk({ properties: [{ name: "Quality", values: [["+7%", 1]] }] }).quality, 7);
  const none = mk({}); assert.strictEqual(none.quality, undefined); assert.strictEqual(none.sockets, undefined);
});

test("a listing keeps each rolled mod's tier as the trade site names it (1.0.12; real fetch shape, 2027-01-01)", () => {
  const { compactListing } = globalThis.CoeLib || require("../lib.js");
  const l = { listing: { price: { amount: 1, currency: "divine" }, account: { name: "Seller" } }, item: { id: "abc", baseType: "Heavy Bow", frameType: 2,
    explicitMods: [
      { description: "Adds 1 to 44 [Lightning|Lightning] Damage", hash: "stat.explicit.stat_3336890334", mods: [{ name: "Crackling", tier: "P7", level: 33, magnitudes: [{ min: "1", max: "2" }, { min: "36", max: "52" }] }] },
      { description: "205% increased [Physical] Damage", hash: "stat.explicit.stat_1509134228", mods: [{ name: "Conqueror's", tier: "P3", level: 65, magnitudes: [{ min: "55", max: "64" }] }, { name: "Cruel", tier: "P3", level: 60, magnitudes: [{ min: "135", max: "154" }] }] },
      { description: "+9 to [Dexterity|Dexterity]", hash: "stat.explicit.stat_3261801346", mods: [] },
      "+30 to Strength"],
    implicitMods: [{ description: "[Mark|Mark] Skills have +1 to [Limit]", hash: "stat.implicit.stat_1453687670", mods: [{ magnitudes: [{ min: "1", max: "1" }] }] }],
    runeMods: [{ description: "36% increased [Physical] Damage", hash: "stat.rune.stat_1509134228" }] } };
  const c = compactListing(l, {});
  assert.deepStrictEqual(c.tm, { e: [{ t: "P7", h: "stat_3336890334", l: 33, m: [[1, 2], [36, 52]] }, { t: "P3+P3" }, null, null] });
  assert.strictEqual(c.mods.e.length, c.tm.e.length);                 // aligned with the mod lines
  assert.ok(!JSON.stringify(c).includes("Seller") && !JSON.stringify(c).includes("Crackling"));
  // nothing to tell: no field at all
  assert.strictEqual(compactListing({ listing: {}, item: { id: "x", baseType: "Gold Ring", explicitMods: ["+30 to Strength"] } }, {}).tm, undefined);
});
