# CostofExile helper

Browser extension for [costofexile.com](https://costofexile.com). It prices your Path of Exile 2 rare items
by running trade-site searches **with your own login, in your own browser, only when you click Price**.
Not affiliated with or endorsed by Grinding Gear Games.

## What it can do

| | |
|---|---|
| Reach | only `https://www.pathofexile.com/api/trade2/*` (search + fetch listings) |
| Runs on | only costofexile.com pages (and localhost for development) |
| Sends results to | the CostofExile page that asked; the page shares asking prices (in Divine Orbs) + an item fingerprint with the CostofExile API |
| Never | reads your trade-site pages, stash, account name or login; runs on a timer |

## Rate limits

Every trade response reports GGG's limits (`X-Rate-Limit-*`). The helper stays at or under half of each
window, counts searches you make yourself in another tab, and stops the whole batch on the first 429,
login error or maintenance answer. Results are remembered for 24 hours, so the same item isn't searched twice.

## Files

| File | |
|---|---|
| `manifest.json` | Manifest V3; Chrome uses `service_worker`, Firefox (121+) uses `scripts` |
| `content.js` | on costofexile.com: announces the helper and relays messages to the background worker |
| `background.js` | runs the searches: strict query, loose fallback when there are fewer than 5 results, fetches the 10 cheapest |
| `lib.js` | rate-limit gate, currency conversion, bait-price filter (pure, unit tested) |

## Develop

```
npm test                      # node --test, no dependencies
```
Chrome: `chrome://extensions` → Developer mode → Load unpacked → this folder.
Firefox: `about:debugging#/runtime/this-firefox` → Load Temporary Add-on → `manifest.json`.

## Page protocol

The page posts `{source: "coe-page", type: "price", jobs: [{key, league, strict, loose}], divValue}` and receives
`{source: "coe-helper", type: "progress" | "result" | "stopped" | "done", ...}` via `window.postMessage`.
