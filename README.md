# CostofExile.com Helper

Browser extension for [costofexile.com](https://costofexile.com). It prices your Path of Exile 2 rare items
by running trade-site searches **with your own login, in your own browser, only when you import a character, click Price or scan for upgrades**.
The trade site is for signed-in players: sign in on pathofexile.com/trade2 first.
Not affiliated with or endorsed by Grinding Gear Games.

## What it can do

| | |
|---|---|
| Reach | only `https://www.pathofexile.com/api/trade2/*` (search + fetch listings) |
| Runs on | only costofexile.com pages (store builds; the source manifest adds localhost for development) |
| Sends results to | the CostofExile page that asked; the page shares asking prices (in Divine Orbs) + an item fingerprint with the CostofExile API |
| Never | reads your trade-site pages, stash, account name, cookies or login; runs on a timer; collects analytics |

## Rate limits

Every trade response reports GGG's limits (`X-Rate-Limit-*`). The helper stays at or under four fifths of each
window, counts searches you make yourself in another tab, and stops the whole batch on the first 429,
login error or maintenance answer. Results are remembered for 24 hours, so the same item isn't searched twice.

## Files

| File | |
|---|---|
| `manifest.json` | Manifest V3 (development copy; `scripts/build.py` writes the store manifests) |
| `content.js` | on costofexile.com: announces the helper and relays messages to the background worker |
| `background.js` | runs the searches: main query (all but one mod when there are 4+), loose fallback under 3 results, fetches the 10 cheapest; opens a search on the trade site by id |
| `popup.html`, `popup.js` | toolbar popup: what it does, link to the site |
| `icons/` | 16/32/48/128 px |
| `scripts/build.py` | store zips for Chrome and Firefox in `dist/` |
| `lib.js` | rate-limit gate, currency conversion, bait-price filter (pure, unit tested) |

## Develop and build

```
npm test                      # node --test, no dependencies
python3 scripts/build.py      # dist/costofexile-helper-<version>-{chrome,firefox}.zip + unpacked dist/chrome, dist/firefox
```
Bump `version` in `manifest.json` before every store upload.
Chrome: `chrome://extensions` → Developer mode → Load unpacked → this folder.
Firefox: `about:debugging#/runtime/this-firefox` → Load Temporary Add-on → `manifest.json`.

## Page protocol

The page posts `{source: "coe-page", type: "price", jobs: [{key, league, strict, loose}], divValue}` (or
`type: "open", job`) and receives `{source: "coe-helper", type: "progress" | "waiting" | "result" | "stopped" | "done"
| "opened" | "open-failed", ...}` via `window.postMessage`. `waiting` carries the seconds left in a rate-limit pause.

## Store listing

See [STORE.md](STORE.md) for the listing text, permission justifications and privacy answers.

## Licence

[MIT](LICENSE) for the code in this repository. It does not cover Path of Exile item names, art and game data, which belong to Grinding Gear Games, or price data from poe.ninja. CostofExile is a fan-made tool, not affiliated with or endorsed by Grinding Gear Games.
