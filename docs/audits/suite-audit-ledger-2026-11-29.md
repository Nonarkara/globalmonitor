# Suite reliability ledger — 29 November 2026

First pass under the approved [scope](suite-reliability-plan-2026-11-29.md). No merges, deployment, credentials, sibling edits, or reporting changes. Current flagship base: `Nonarkara/globalmonitor-v3@9f65b464`.

## Public smoke baseline

Chromium 390×844, cold context per host, SW blocked, non-GET requests suppressed. All returned HTTP 200 and showed a map element. “Visible” measures the intersection of the map rectangle and first screen; it does not subtract overlay pixels or prove provider tiles loaded. Build labels below are observed, not guessed from the repo name.

| Public host | Recorded project/source mapping — verify before release | Observed entry | Map top / visible | Official-use wording |
|---|---|---|---:|---|
| globalmonitor.nonarkara.org | globalmonitor Pages / flagship v3; prior verified deploy d5558c81 from 9f65b464 | index-B4Swrqic.js | 52 / 744px | No |
| asia.nonarkara.org | asiawatch Pages / globalmonitor main; current SHA not established | index-07Bv0eBx.js | 62 / 720px | Yes |
| global.nonarkara.org | globalmonitor-me Pages / Middle East variant; current SHA not established | index-8hH5D1t7.js | 98 / 684px | Yes |
| mem.nonarkara.org | MEM / mem-by-non; current SHA not established | no matching Vite entry | 0 / 844px before overlays | Yes |
| conflict.nonarkara.org | middleeast-monitor Pages / War Monitor; current SHA not established | no matching Vite entry | 48 / 696px | No |
| nonarkara.github.io/globalmonitor/ | GitHub Pages backup / globalmonitor gh-pages; current SHA not established | index-R7_F-d5_.js | 98 / 684px | Yes |
| middleeast.nonarkara.org | separate middle-east-monitor Pages historical project; current SHA not established | index-DaD4HHQz.js | 468 / 211px | Yes |

The historical host also measured 7,825px tall. This reproduces the map-first failure there; no approval to change that host in this scope. War Monitor is a long reading surface (9,687px measured), not automatically the same defect: its map is first. Five sites show official-use text; distinguish approved historical identity from misleading present-day product claims before proposing separate changes. No suite-wide “all working” verdict.

## Findings and dispositions

| ID | Evidence | Disposition |
|---|---|---|
| REL-1 | Last automated flagship deployment failed before upload. [PR #8](https://github.com/Nonarkara/globalmonitor-v3/pull/8) head `7d7dc593` current CI green; isolated locked install, npm audit (zero findings), frontend/compiled-bundle guard, Wrangler 4.168.0 startup and Workers compilation succeeded. No upload attempted. | The toolchain fix is credible. Request fail-closed `npm ci` and `npm run build` in the deploy job so it doesn't silently regenerate dependencies or skip postbuild. Repository Actions secret-name listing did not show either expected Cloudflare name; org/environment visibility and token validity are not established. Owner must verify the configured auth path before any release. |
| DATA-1 | On `9f65b464`, worker fixture returned status `live` for replayed market data and success for cached health. Independent review also caught direct health navigation bypass, headerless tier loss and three direct JSON readers discarding status headers. | [Draft PR #9](https://github.com/Nonarkara/globalmonitor-v3/pull/9) at `665794c5`. Old browser build failed the STALE check; isolated candidate shows Market Radar STALE without replacing its timestamp, health 503, then LIVE after reconnect. Tests 24/24, lint, build/asset guard and redacted staged scans passed. Review findings addressed; no independent browser pass claimed. No live rollout. |
| MSH-1 | Historical host reserves most of the first screen for chrome at 390px. | Separate host proposal only. Retain its map, identity and evidence; do not apply a flagship bundle. |
| GAP-1 | No evidence of a private incident queue or approved intake operator. | Keep flood/haze pilot parked. Do not collect real reports. |

## Next evidence pass

Run a real task sweep at wider and enlarged-text viewports, returning sessions, regional/research round trip, print and accessibility. Inspect dataset scope, availability and age (especially thermal, aircraft and AIS), airport catalog and installation guidance before proposing changes. The smoke baseline does not certify all controls, pixels, user languages, physical devices, map data, or provider quotas.

## Follow-up — wider, enlarged text, and source probes

This pass used the seven public entry points in Chromium with normal 1024×900 and 1440×900 viewports and an injected 200% root text size at 320×568. It is a layout probe, not OS-level text scaling, physical-device or full accessibility certification. All seven responded HTTP 200; no horizontal page overflow was observed except the historical host at doubled text.

| Host | Visible map at 1024×900 | At 1440×900 | At 320×568 / 200% text |
|---|---:|---:|---:|
| GlobeWatch | 800px | 800px | 416px |
| AsiaWatch | 768px | 765px | 400px |
| Middle East React | 736px | 736px | 408px |
| MEM | 900px before overlays | 900px before overlays | 568px before overlays |
| War Monitor | 752px | 752px | 420px |
| GitHub backup | 736px | 736px | 408px |
| Historical Middle East | 315px | 900px before overlays | 0px; map starts at y787, page overflows |

On the flagship at 320px / enlarged text, keyboard activation focused the Layers/Intel Close button, Escape returned focus to the trigger, and Research → Middle East returned to an active map with focus still visible. This is one keyboard path, not a screen-reader evaluation. Long content on War Monitor needs its own reading-path check; full-length pages were not automatically counted as slop.

Public flagship Middle East feed probe: health HTTP 200; thermal HTTP 200 with `no_firms_key` and zero features, meaning unavailable rather than no fires; aircraft served 119 records from the 17 August ADS-B archive, with a 29 November response-header timestamp and explicitly stale status; vessel feed returned 1,200 records from a combined source with a fresh response-header time, but per-vessel observation times and coverage were not verified; sentiment HTTP 500. Counts describe API responses only, not current position coverage. GlobeWatch's existing age gate uses the snapshot's collection date, not that recent flight header. Preserve that distinction in any later metadata normalization. Airports, actual handset install, screen reader, detailed coverage and human reporting remain unverified.

**DATA-2:** The Media Sentiment component received stale metadata but used it only in the no-chart branch. A returning local browser drew the cached chart and failed to show a stale qualifier. The follow-up to [draft PR #9](https://github.com/Nonarkara/globalmonitor-v3/pull/9) puts the stale/sample label beside the chart caption. Loopback Chromium proved the populated chart stays drawn offline, gains the stale qualifier, and loses it on reconnect. The previous Market Radar and health checks still passed. Local tests, lint, build and independent diff review passed. This is a rendering fix, not restoration of the live sentiment feed and not a rollout.

**DATA-3:** A second public Middle East sentiment probe again returned 500, with a timeout-class error. [Draft PR #10](https://github.com/Nonarkara/globalmonitor-v3/pull/10) at `8a495e2a` treats a cold provider timeout as 503 with a distinct cause, bounded retry guidance, and no fake date. The original Pages route failed the timeout fixture (500 vs 503); the candidate passes. The real cache preserves the prior series and timestamp on timeout, and 429 retains a separate reason. 22 local tests, lint, build and an independent review passed. Node route parity was read, not tested end to end. The PR does not restore upstream GDELT availability or change production.
