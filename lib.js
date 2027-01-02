/* CostofExile.com Helper — pure logic shared by the background worker and the tests.
   No browser APIs here, so it can be unit-tested with node. */
(function (root) {
  "use strict";

  /* ---------- GGG rate limits ----------
     Every trade response carries headers like
       X-Rate-Limit-Rules: Ip,Account
       X-Rate-Limit-Ip: 5:10:60,15:60:300          (max hits : window seconds : penalty seconds)
       X-Rate-Limit-Ip-State: 1:10:0,3:60:0         (hits so far : window : active penalty)
     We stay at or under two thirds of every limit, counting both our own requests and what the server
     says this player has already used (they may be searching by hand in another tab). */
  function parseRules(headers) {
    const get = (k) => (headers.get ? headers.get(k) : headers[k.toLowerCase()]) || "";
    const rules = get("X-Rate-Limit-Rules").split(",").map((s) => s.trim()).filter(Boolean);
    const out = [];
    for (const r of rules) {
      const lim = get(`X-Rate-Limit-${r}`).split(",").filter(Boolean).map((t) => t.split(":").map(Number));
      const st = get(`X-Rate-Limit-${r}-State`).split(",").filter(Boolean).map((t) => t.split(":").map(Number));
      lim.forEach(([max, period], i) => out.push({ rule: r, max, period, used: st[i] ? st[i][0] : 0, penalty: st[i] ? st[i][2] : 0 }));
    }
    return out;
  }

  // Share of each GGG limit we allow ourselves (the player may be searching by hand in another tab too).
  // Four fifths since 1.0.9 (was two thirds): a full character no longer runs into the five-minute search window.
  const SHARE = 4 / 5;

  class RateGate {
    constructor(defaults, now = () => Date.now()) {
      this.limits = defaults;          // [{max, period}] until the first response tells us the real ones
      this.sent = [];                  // timestamps (ms) of our own requests
      this.serverUsed = new Map();     // period -> {used, at, foreign}: foreign = the part of "used" that is not ours
      this.now = now;
    }
    /* ms to wait before the next request is allowed (0 = go) */
    wait() {
      const t = this.now();
      let w = 0;
      for (const { max, period } of this.limits) {
        const cap = Math.max(1, Math.floor(max * SHARE));
        const win = period * 1000;
        const mine = this.sent.filter((s) => s > t - win);
        const srv = this.serverUsed.get(period);
        // What the trade site counted includes our own requests. Only the rest (the player's own searches in
        // another tab, or ours from before the browser restarted this worker) is load we can't date, so only that
        // part makes us sit out a whole window. Until 1.0.10 the whole count did: after our oldest request aged
        // out, the helper waited a second time for a count that was its own (two 30 s waits in a row).
        const foreign = srv && srv.at > t - win ? srv.foreign : 0;
        const room = cap - foreign;                       // how many of ours fit in this window
        if (room <= 0) w = Math.max(w, srv.at + win - t + 250);
        else if (mine.length >= room) w = Math.max(w, mine[mine.length - room] + win - t + 250);
      }
      return Math.max(0, w);
    }
    /* the limit that's holding us back right now, for the page ("15 searches per 60 s") */
    binding() {
      const t = this.now();
      for (const { max, period } of this.limits) {
        const cap = Math.max(1, Math.floor(max * SHARE)), win = period * 1000;
        const mine = this.sent.filter((s) => s > t - win).length, srv = this.serverUsed.get(period);
        const used = mine + (srv && srv.at > t - win ? srv.foreign : 0);
        if (used >= cap) return { max, period, cap, used };
      }
      return null;
    }
    record() { this.sent.push(this.now()); this.sent = this.sent.filter((s) => s > this.now() - 3600e3); }
    update(headers) {
      const rules = parseRules(headers);
      if (!rules.length) return;
      this.limits = rules.map(({ max, period }) => ({ max, period }));
      const t = this.now();
      for (const r of rules) {
        const mine = this.sent.filter((s) => s > t - r.period * 1000).length;   // this request is already in `sent`
        this.serverUsed.set(r.period, { used: r.used, at: t, foreign: Math.max(0, r.used - mine) });
      }
    }
  }

  /* ---------- prices ----------
     listing.price = {amount, currency} e.g. {amount: 40, currency: "exalted"}.
     divValue = how many Divine Orbs one unit of each currency is worth (from the site's poe.ninja data). */
  function toDivine(listings, divValue) {
    const out = [];
    for (const l of listings) {
      const p = l && l.listing && l.listing.price;
      if (!p || !(p.amount > 0)) continue;
      const v = p.currency === "divine" ? 1 : divValue[p.currency];
      if (v > 0) out.push(p.amount * v);
    }
    return out.sort((a, b) => a - b);
  }

  /* Cheapest listings, minus suspicious bargains: anything under 40% of the median of the cheapest
     listings is usually a price-fixer bait listing or a mispriced item that's already gone.
     Only with 6+ listings: with a handful, prices of real comparables spread wide (5c, 1, 12, 30 div for
     one quiver) and the "bargains" are the real price, so keep everything. */
  function cleanPrices(divs, take = 10) {
    const cheap = divs.slice(0, take);
    if (cheap.length < 6) return cheap;
    const m = median(cheap);
    return cheap.filter((d) => d >= 0.4 * m);
  }

  const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), i = s.length >> 1; return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2; };

  /* ---------- listings ----------
     The page shows upgrade candidates and (with the player's OK, on by default) shares what the market lists so
     prices can learn which mods matter. Keep only the item and its price: never the seller's account or character
     name, whisper text or anything else about who listed it. */
  const NUM = (v) => (typeof v === "number" && isFinite(v) ? v : undefined);
  const modText = (m) => (typeof m === "string" ? m : m && typeof m.description === "string" ? m.description : "");
  /* A mod's tier as the trade site gives it: { t: "P3" (third-best prefix; several mods on one line: "P3+P2"),
     h: the stat's id, l: the item level it needs, m: the range(s) it rolls in }. h, l and m only for a line made
     by a single mod. Game data about the mod: nothing about the listing or its seller. */
  function modTier(m) {
    const ms = m && Array.isArray(m.mods) ? m.mods.filter((x) => x && /^[PS]\d{1,2}$/.test(String(x.tier || ""))) : [];
    if (!ms.length || ms.length !== m.mods.length) return null;
    if (ms.length > 1) return { t: ms.slice(0, 3).map((x) => x.tier).join("+") };
    const x = ms[0], h = /stat_\d{1,12}$/.exec(String(m.hash || ""));
    const mags = (Array.isArray(x.magnitudes) ? x.magnitudes : []).map((g) => [parseFloat(g && g.min), parseFloat(g && g.max)]);
    const ok = h && mags.length >= 1 && mags.length <= 4 && mags.every(([a, b]) => isFinite(a) && isFinite(b));
    return ok ? { t: x.tier, h: h[0], l: NUM(x.level), m: mags } : { t: x.tier };
  }
  function compactListing(l, divValue) {
    const it = l && l.item, p = l && l.listing && l.listing.price;
    if (!it) return null;
    const rate = p ? (p.currency === "divine" ? 1 : divValue[p.currency]) : undefined;
    const mods = {}, tm = {};
    for (const [k, src] of [["i", "implicitMods"], ["e", "explicitMods"], ["f", "fracturedMods"], ["d", "desecratedMods"],
                            ["r", "runeMods"], ["n", "enchantMods"], ["c", "craftedMods"]]) {
      // trade2 sends each mod as an object ({description: "+128 to maximum Life", hash, mods: [...]}), older
      // payloads as plain strings: String(obj) gave "[object Object]", so no listing ever scored as an upgrade
      if (!Array.isArray(it[src]) || !it[src].length) continue;
      const kept = it[src].filter((m) => modText(m)).slice(0, 20);
      mods[k] = kept.map(modText);
      // the tier the trade site names for each rolled mod, aligned with mods[k] (null where it names none)
      if (k === "e" || k === "f" || k === "d") { const t = kept.map(modTier); if (t.some(Boolean)) tm[k] = t; }
    }
    const ext = {};
    for (const k of ["dps", "pdps", "edps", "ar", "ev", "es", "aps", "crit", "spirit", "block"]) {
      const v = NUM(it.extended && it.extended[k]); if (v !== undefined) ext[k] = v;
    }
    // level requirement, as the trade site lists it: requirements: [{ name: "Level", values: [["65", 0]] }, ...]
    const lv = (Array.isArray(it.requirements) ? it.requirements : []).find((r) => r && String(r.name || "").replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, "$1") === "Level");
    const req = lv && Array.isArray(lv.values) && lv.values[0] ? parseInt(lv.values[0][0], 10) : NaN;
    // quality, as the trade site lists it among the item's properties ({ name: "[Quality]", values: [["+20%", 1]] }),
    // and how many rune sockets it has (filled or not)
    const untag = (s) => String(s || "").replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, "$1");
    const qp = (Array.isArray(it.properties) ? it.properties : []).find((r) => r && untag(r.name) === "Quality");
    const quality = qp && Array.isArray(qp.values) && qp.values[0] ? parseInt(String(qp.values[0][0]).replace(/[^0-9]/g, ""), 10) : NaN;
    const sockets = Array.isArray(it.sockets) ? it.sockets.length : 0;
    return {
      iid: String(it.id || "").slice(0, 80),
      name: String(it.name || ""), base: String(it.baseType || it.typeLine || ""), frame: NUM(it.frameType),
      ilvl: NUM(it.ilvl), req: req > 0 && req <= 100 ? req : undefined, quality: quality > 0 && quality <= 40 ? quality : undefined,
      sockets: sockets > 0 && sockets <= 6 ? sockets : undefined, corrupted: !!it.corrupted, mods, ext, tm: Object.keys(tm).length ? tm : undefined,
      amount: p ? NUM(p.amount) : undefined, currency: p ? String(p.currency) : undefined,
      div: rate > 0 && p.amount > 0 ? Math.round(p.amount * rate * 1000) / 1000 : undefined,
      online: !!(l.listing && l.listing.account && l.listing.account.online),
      // an instant-buyout listing carries the gold fee the buyer pays; an in-person (whisper) one has none
      instant: l.listing && typeof l.listing.fee === "number" ? true : undefined,
      // ...and that fee, in gold, so the page can say what the purchase costs on top of the price (1.0.13)
      fee: l.listing && typeof l.listing.fee === "number" && l.listing.fee >= 0 && l.listing.fee < 1e9 ? Math.round(l.listing.fee) : undefined,
    };
  }

  root.CoeLib = { parseRules, RateGate, toDivine, cleanPrices, median, compactListing };
})(typeof globalThis !== "undefined" ? globalThis : this);
