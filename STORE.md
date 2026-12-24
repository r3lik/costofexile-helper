# Store listing: CostofExile helper

Everything the Chrome Web Store and Firefox Add-ons forms ask for, ready to paste.
Upload `dist/costofexile-helper-<version>-chrome.zip` (Chrome) or `-firefox.zip` (Firefox) from `python3 scripts/build.py`.

## Basics

| Field | Value |
|---|---|
| Name | CostofExile helper |
| Summary (132 chars max) | Prices your Path of Exile 2 rare items on costofexile.com via the official trade site, with your login. Runs only when you click Price. |
| Category | Chrome: Tools · Firefox: Search Tools |
| Language | English |
| Homepage | https://costofexile.com |
| Support URL | https://github.com/r3lik/costofexile-helper/issues |
| Privacy policy URL | https://costofexile.com/privacy.html |
| Icon | `icons/icon128.png` |
| Screenshots (1280×800) | `store/screenshot-1.png` … `screenshot-5.png` (in order) |
| Small promo tile (440×280) | `store/promo-440x280.png` |
| Marquee promo tile (1400×560) | `store/marquee-1400x560.png` |
| Promo video | https://www.youtube.com/watch?v=wR8KOwDF0Cg (YouTube, from `store/promo-video.mp4`, not in git) |

## Description

```
CostofExile (costofexile.com) shows what your Path of Exile 2 character's gear is worth at today's market prices.

Uniques, currency and gems are priced from public market data. Rare items are different: every rare is unique, and the only place to price one is the official trade site, which is only for signed-in players. This helper runs those searches in your own browser, signed in to your own account: the same searches you'd make by hand.

How it works
• Sign in on pathofexile.com/trade2.
• Import your character on costofexile.com (Path of Building code or item text).
• Click "Price … automatically". The helper searches the official trade site for listings like each of your rares and fills in the prices.
• It paces itself well under the trade site's rate limits, pauses when needed, and stops if the trade site says to slow down.

What it does not do
• It never runs on its own: nothing happens until you click Price on costofexile.com.
• It doesn't read your pathofexile.com pages, account, stash, cookies or login.
• No ads, no analytics, no tracking.

What is shared
Asking prices the helper finds (converted to Divine Orbs) and an item fingerprint (base type + mod types + rough roll size) are sent to the CostofExile price service so other players see recent prices too. No account name, character name, IP address or login is ever shared. Details: https://costofexile.com/privacy.html

Not affiliated with or endorsed by Grinding Gear Games.
```

## Single purpose (Chrome)

```
Price the user's Path of Exile 2 rare items on costofexile.com by running searches on the official Path of Exile trade site in the user's browser, with their own login, when they click Price.
```

## Permission justifications (Chrome)

| Permission | Justification |
|---|---|
| Host permission `https://www.pathofexile.com/api/trade2/*` | The official trade site only answers searches from players' browsers. The helper calls its search and listing endpoints (and nothing else on pathofexile.com) to find listings similar to the user's items, only after the user clicks Price on costofexile.com. |
| Content script on `costofexile.com` | Lets the costofexile.com page know the helper is installed and pass it the searches to run. It does not run on any other site. |
| Remote code | No. All code ships in the package. |

## Privacy / data usage form

Chrome "Data usage" tab: tick **none** of the collected-data categories except:
- **Website content**: yes. Asking prices from trade-site listings (public data), sent to the CostofExile price service.

Then certify:
- I do not sell or transfer user data to third parties, outside of the approved use cases ✓
- I do not use or transfer user data for purposes unrelated to the item's single purpose ✓
- I do not use or transfer user data to determine creditworthiness or for lending ✓

Firefox `data_collection_permissions`: `none` required (the shared prices are public listing data, not user data).

## Test instructions for reviewers

```
1. Sign in on https://www.pathofexile.com/trade2, then open https://costofexile.com/#import
2. Paste any Path of Exile 2 Path of Building code (Import/Export Build → Generate → Copy in Path of Building 2) or the item text of a rare item (Ctrl+C on an item in game) and click Appraise.
3. On the character page, click "Price N items automatically". Prices appear item by item; the helper pauses between searches to respect the trade site's limits.
A Path of Exile account (free) signed in on pathofexile.com/trade2 is required. Without it, the extension shows "Sign in on pathofexile.com/trade2, then try again."
```

## Accounts and fees

- Chrome Web Store: one-time US$5 developer registration at https://chrome.google.com/webstore/devconsole (Google account + 2-step verification). Review usually takes a few days.
- Firefox Add-ons: free at https://addons.mozilla.org/developers/ (Firefox account).
