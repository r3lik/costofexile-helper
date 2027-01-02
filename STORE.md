# Store listing: CostofExile.com Helper

Everything the Chrome Web Store and Firefox Add-ons forms ask for, ready to paste.
Shared text first, then what each store asks for on its own. Packages come from `python3 scripts/build.py`.

## Shared (both stores)

| Field | Value |
|---|---|
| Name | CostofExile.com Helper |
| Summary (132 chars max) | Prices your Path of Exile 2 rares and finds gear upgrades on costofexile.com via the official trade site, with your login. |
| Language | English |
| Homepage | https://costofexile.com |
| Support URL | https://github.com/r3lik/costofexile-helper/issues |
| Source code | https://github.com/r3lik/costofexile-helper (also in the description's last section) |
| Privacy policy | https://costofexile.com/privacy.html |
| Screenshots (1280×800) | `store/screenshot-1.png` … `screenshot-5.png` (in order) |

### Description

```
See what a Path of Exile 2 character's gear is worth at today's prices, on costofexile.com.

Uniques and currency are priced from public market data. Rares are different: no two are alike, and the only place to price one is the official trade site, which only answers signed-in players. This helper runs those searches in your own browser, with your own login: the same searches you would make by hand, done for every item in one click.

What you get
• A price for every rare and magic item a character wears, from real listings of similar items.
• A price range for valuable items: the cheapest similar listing, and what an item at least as good as yours costs.
• A confidence rating with the reasons: how many listings match, how many sit at that price, how close they are to your item.
• Upgrades: pick a goal and a budget, and see better items for each gear slot, with what you gain and what you lose.

How to use it
1. Sign in on pathofexile.com/trade2.
2. On costofexile.com, import a character (a Path of Building code or pobb.in link, or an item's text copied in game).
3. Pricing starts by itself and prices fill in item by item. Flasks and charms are cheap, so they wait for their own button in the price list.
4. For Upgrades, open the Upgrades tab and click Scan.

How it searches
• One search per item to start. When few listings match it tries a wider search; when hundreds match it tries a tighter one, so an item isn't priced from the cheapest junk. A valuable item gets one more for the price range.
• It stays under the trade site's rate limits, counts searches you make yourself, pauses when needed, and stops if the trade site says to slow down.

What it does not do
• It never runs on its own. It searches only when you import or update a character, click Price or Re-price, or scan for upgrades.
• It doesn't read your pathofexile.com pages, account, stash, cookies or login.
• It works only on costofexile.com and its two testing sites, beta.costofexile.com and dev.costofexile.com. It does nothing on any other site.
• No ads, no analytics, no tracking.

What is shared
The asking prices the helper finds, with a fingerprint of the item (base type, which mods, rough roll size), go to the CostofExile price service so the next player with a similar item sees a price without searching. The listings a search finds (each item's base, mods and asking price) are sent too, so pricing can learn which mods matter. Nothing about the sellers leaves the helper, and nothing about you: no account name, character name, IP address or login. Details: https://costofexile.com/privacy

Why an extension?
The trade site has no public API and blocks servers, so a search has to come from a signed-in player's browser. That is all this helper does.

Open source
Read every line, or report a problem: https://github.com/r3lik/costofexile-helper

Fan-made. Not affiliated with or endorsed by Grinding Gear Games.
```

## Test instructions for reviewers (both stores)

```
1. Sign in on https://www.pathofexile.com/trade2, then open https://costofexile.com/#import
2. Paste any Path of Exile 2 Path of Building code (Import/Export Build → Generate → Copy in Path of Building 2) or the item text of a rare item (Ctrl+C on an item in game) and click Show prices.
3. On the character page, pricing starts by itself (if it doesn't, click "Price N items automatically"). Prices appear item by item; the helper pauses between searches to respect the trade site's limits.
4. Upgrades: on the same page, open the "Upgrades" tab, pick a goal and a budget and click "Scan N slots". Better items appear per slot, best deals first.
A Path of Exile account (free) signed in on pathofexile.com/trade2 is required. Without it, the extension shows "Sign in on pathofexile.com/trade2, then try again."
```

## Chrome Web Store (also Brave, Edge, Opera, Vivaldi)

Submit at https://chrome.google.com/webstore/devconsole (one-time US$5 registration, Google account with 2-step verification).

| Field | Value |
|---|---|
| Package | `dist/costofexile-helper-<version>-chrome.zip` |
| Category | Tools |
| Store icon (128×128) | `icons/icon128.png` |
| Small promo tile (440×280) | `store/promo-440x280.png` |
| Marquee promo tile (1400×560) | `store/marquee-1400x560.png` |
| Promo video | https://www.youtube.com/watch?v=wR8KOwDF0Cg (the field rejects youtu.be links; source `store/promo-video.mp4`, not in git) |
| Official URL | leave empty until costofexile.com is verified in Google Search Console |
| Contact email | account Settings page (not the item's tabs); must be verified before publishing |

### Single purpose

```
Price the user's Path of Exile 2 gear and find better items for it on costofexile.com, by running searches on the official Path of Exile trade site in the user's browser, with their own login, when they import a character, click Price or scan for upgrades.
```

### Permission justification (host permissions)

| Permission | Justification |
|---|---|
| Host permission `https://www.pathofexile.com/api/trade2/*` | The official trade site only answers searches from players' browsers. The helper calls its search and listing endpoints (and nothing else on pathofexile.com) to find listings similar to (or better than) the user's items, only after the user imports a character, clicks Price or scans for upgrades on costofexile.com. |
| Content script on `costofexile.com` (and its testing copies `beta.costofexile.com` and `dev.costofexile.com`) | Lets the costofexile.com page know the helper is installed and pass it the searches to run. It does not run on any other site. |
| Remote code | No. All code ships in the package. |

### Privacy practices tab

Data usage: tick **none** of the collected-data categories except:
- **Website content**: yes. Trade-site listings the searches find (item base, mods and asking price: public data, nothing about the seller), sent to the CostofExile price service.

Then certify:
- I do not sell or transfer user data to third parties, outside of the approved use cases ✓
- I do not use or transfer user data for purposes unrelated to the item's single purpose ✓
- I do not use or transfer user data to determine creditworthiness or for lending ✓

## Firefox Add-ons

Submit at https://addons.mozilla.org/developers/addon/submit/distribution (free, Mozilla account), "On this site".

| Field | Value |
|---|---|
| Package | `dist/costofexile-helper-<version>-firefox.zip` (add-on id `helper@costofexile.com`, Firefox 121+) |
| Platforms | Firefox for desktop only (Android untested) |
| Source code needed? | No: the package is the readable source (no minifying or bundling) |
| Add-on URL | `costofexile-helper` |
| Categories | Search Tools, Other |
| License | MIT |
| Icon | comes from the package |
| Promo tiles / video | none on Firefox |
| Data collection | manifest declares `data_collection_permissions: none` (the shared prices are public listing data, not user data) |

### Privacy policy (Firefox wants the text, not a link)

```
CostofExile.com Helper does not collect personal data. It runs only when you import a character, click Price or scan for upgrades on costofexile.com. It sends searches to the official Path of Exile trade site from your browser, signed in to your own account, and never reads your pathofexile.com pages, account, stash, cookies or login.

Asking prices it finds (converted to Divine Orbs) and an item fingerprint (base type, mod types and rough roll size) are sent to the CostofExile price service so other players see recent prices too. The listings a search finds (each item's base, mods and asking price) are sent too, so prices can learn which mods matter. Nothing about the sellers (account, character name, whisper) leaves the helper. No account name, character name, IP address or login is ever shared or stored. No ads, analytics or tracking.

Full policy: https://costofexile.com/privacy.html
```

Notes to reviewer: paste the test instructions above.

## Updates

Bump `version` in `manifest.json`, run `python3 scripts/build.py`, then upload the new zip on the existing item:
Chrome: Package → Upload new package. Firefox: Upload New Version.


## Version notes: 1.0.13

Changelog (Firefox "Release notes", Chrome has no field for it):

```
1.0.13
• Upgrades: an instant-buyout listing now carries its gold fee, so the site shows what the purchase costs in gold.
• No new permissions. Nothing new about you is collected.
```

Notes to reviewer (both stores):

```
Change since 1.0.12, in lib.js only (compactListing): for an instant-buyout listing the extension now also keeps the listing's gold fee, a number the trade site's fetch response already carries (listing.fee). It was already read to tell instant-buyout listings apart; now the number itself is passed to the page. Nothing about the seller is kept, as before. No new request, permission, host or data about the user. Test steps are unchanged. To see it: after step 4, an upgrade marked "Instant buyout" also shows its fee in gold.
```

## Version notes: 1.0.12

Changelog (Firefox "Release notes", Chrome has no field for it):

```
1.0.12
• Upgrades: each listing's mods now carry their tier (as the trade site shows it), so the site can label them T1, T2…
• No new permissions. Nothing new about you is collected.
```

Notes to reviewer (both stores):

```
Change since 1.0.11, in lib.js only (compactListing and a new helper modTier): for each rolled mod of a listing the extension now also keeps what the trade site's fetch response says about the mod itself: its tier ("P3"), the stat's id, the item level the tier needs and the range it rolls in. That is game data about the mod; nothing about the listing's seller is kept, as before. No new request, permission, host or data about the user. Test steps are unchanged. To see it: after step 4, open an upgrade's "Mods" and each mod ends with a small tier label such as T2.
```

## Version notes: 1.0.11

Changelog (Firefox "Release notes", Chrome has no field for it):

```
1.0.11
• Upgrades: each listing now says whether it is an instant buyout, so the site shows "Instant buyout" there and the seller's online status only on in-person listings.
• No new permissions. Nothing new about you is collected.
```

Notes to reviewer (both stores):

```
Change since 1.0.10, in lib.js compactListing only: one new boolean per listing, "instant", true when the trade site's fetch response has a numeric listing.fee (the marker of an instant-buyout listing). The fee amount, the seller and the whisper are still not kept. No new request, permission, host or data. Test steps are unchanged. To see it: after step 4, upgrades that can be bought instantly read "Instant buyout" beside their Trade button.
```

## Version notes: 1.0.10

1.0.9 may not have been uploaded to the stores; 1.0.10 includes it.

Changelog (Firefox "Release notes", Chrome has no field for it):

```
1.0.10
• Faster pricing: fixes an unnecessary second pause. After waiting for the trade site's per-minute limit, the helper waited again for a count that was made up of its own searches.
• Uses up to four fifths of the trade site's search allowance (was two thirds). It still counts your own searches and stops when the site asks it to slow down.
• No new permissions. Nothing new about you is collected.
```

Notes to reviewer (both stores):

```
Changes since 1.0.8, in lib.js only (class RateGate): (1) the constant SHARE, the share of each published trade-site rate limit the extension allows itself, is 4/5 instead of 2/3; (2) the usage count reported in the trade site's X-Rate-Limit-*-State headers is no longer added on top of the extension's own requests that it already counted. No new request, permission, host or data. Test steps are unchanged.
```

## Version notes: 1.0.9

Changelog (Firefox "Release notes", Chrome has no field for it):

```
1.0.9
• Faster pricing: the helper now uses up to four fifths of the trade site's search allowance (was two thirds), so a full character is less likely to pause for several minutes. It still counts your own searches and stops when the site asks it to slow down.
• No new permissions. Nothing new about you is collected.
```

Notes to reviewer (both stores):

```
Change since 1.0.8, in lib.js only: the constant SHARE (the share of each published trade-site rate limit the extension allows itself) is 4/5 instead of 2/3. No new request, permission, host or data. Test steps are unchanged.
```

## Version notes: 1.0.8

1.0.7 may never have been uploaded to the stores; 1.0.8 includes everything in it.

Changelog (Firefox "Release notes", Chrome has no field for it):

```
1.0.8
• Upgrades: each listing now carries its level requirement, quality and number of rune sockets, so the site can show them on an upgrade ("Requires: Level 61", "Quality: +20%", "Sockets: 2").
• No new permissions. Nothing new about you is collected.
```

Notes to reviewer (both stores):

```
Change since 1.0.6, in lib.js (function compactListing) only:
Each trade listing handed to the page gains three fields, all read from the fetch response the helper already receives:
- "req": the item's level requirement, from its "requirements" array ({ name: "Level", values: [["61", 0]] }); kept when it is a whole number from 1 to 100.
- "quality": from its "properties" array ({ name: "[Quality]", values: [["+20%", 1]] }); kept from 1 to 40.
- "sockets": the length of its "sockets" array; kept from 1 to 6.
No new request is made. The two endpoints (search and fetch under https://www.pathofexile.com/api/trade2/), the pauses between requests and the rate-limit handling are unchanged. All three are properties of the item for sale; nothing about the seller or the user is added.
No new permissions, hosts or data.

To test: follow the test instructions unchanged. To see this change: after step 4, open a slot's results and point at an upgrade's name. Its card shows "Requires: Level N", and "Quality" and "Sockets" when the listing has them.
```

## Version notes: 1.0.7

Changelog (Firefox "Release notes", Chrome has no field for it):

```
1.0.7
• Upgrades: each listing now carries its level requirement, so the site can show "Requires: Level 61" on an upgrade.
• No new permissions. Nothing new about you is collected.
```

Notes to reviewer (both stores):

```
Change since 1.0.6, in lib.js (function compactListing) only:
Each trade listing handed to the page gains one field, "req": the item's level requirement, read from the "requirements" array the trade site already returns with the listing ({ name: "Level", values: [["61", 0]] }). It is kept only when it is a whole number from 1 to 100.
No new request is made: the field comes from the fetch response the helper already reads. The two endpoints (search and fetch under https://www.pathofexile.com/api/trade2/), the pauses between requests and the rate-limit handling are unchanged. It is a property of the item for sale; nothing about the seller or the user is added.
No new permissions, hosts or data.

To test: follow the test instructions unchanged.
```

## Version notes: 1.0.6

Changelog (Firefox "Release notes", Chrome has no field for it):

```
1.0.6
• Pricing: when the tighter search finds only a handful of listings, the helper now tries one in between (every mod required, at the usual rolls), so a price no longer rests on three sellers asking wildly different amounts.
• No new permissions. Nothing new is collected.
```

Notes to reviewer (both stores):

```
Change since 1.0.5, in background.js (function priceOne) only:
The page may now supply one more search per item ("mid": every searched mod required, at the main search's rolls) and the count below which to use it ("midBelow", default 8, clamped 3 to 50 in function num). It runs only after the tighter search added in 1.0.4 has found fewer than that many listings, and its result is used when it finds 3 or more and fewer than the main search's threshold. Without "mid" the helper behaves exactly as 1.0.5.
The two endpoints (search and fetch under https://www.pathofexile.com/api/trade2/), the pauses between requests and the rate-limit handling are unchanged. One item takes at most six searches (five before): main, wider, tighter, middle, widest, "as good as yours". No new permissions, hosts or data.

To test: follow the test instructions unchanged.
```

## Version notes: 1.0.4

1.0.3 was built but never uploaded to the stores; 1.0.4 includes everything in it.

Changelog (Firefox "Release notes", Chrome has no field for it):

```
1.0.4
• Upgrades: reads up to 30 listings per gear slot instead of 10, so there is more to choose from. Still one search per slot.
• Pricing: a rare worth half a divine or more gets one extra search, for items at least as good as yours, so the site can show a price range instead of a single number.
• Pricing: when hundreds of listings look like your item, one tighter search (every mod, at 90% of your rolls) is used instead, so common-looking items stop being priced from the cheapest junk. In testing on beta.costofexile.com first.
• Also works on beta.costofexile.com, where new features are tested before they reach the main site.
• Nothing new is collected.
```

Notes to reviewer (both stores):

```
Changes since 1.0.2 (the last version submitted), all in background.js except item 4:
1. Upgrade scans fetch up to 30 listings per search instead of 10. It is the same single search request; the listings are read in three requests of 10 ids each, which is how the trade site's own page loads them.
2. After pricing a rare item whose cheapest listing is 0.5 Divine Orbs or more, the helper runs one additional search supplied by the page ("as good as yours or better") and returns its asking prices. Cheaper items get no extra search.
3. When the first search for an item matches 300 or more listings and the page supplied a tighter search (every mod required), the helper runs that one search and prices from it if it finds at least 3 listings.
4. The content script now also matches https://beta.costofexile.com/* (our public testing copy of the same site). It is the same script doing the same thing: telling the page the helper is installed and passing it searches to run.
If the trade site refuses one of the extra searches (2 or 3), the first result stands. All searches use the same two endpoints as before (search and fetch under https://www.pathofexile.com/api/trade2/) and the same pauses between requests. No new host permissions and no new data: the extra searches return the same listing fields (item base, mods, asking price; nothing about the seller).

To test: follow the test instructions unchanged. Upgrades is behind "Beta features" (the switch at the bottom of every page on costofexile.com). For change 2, price a character with at least one rare worth 0.5 div or more, then click that item: its page shows "Price range" or "Nothing at least as good is for sale right now".
```
