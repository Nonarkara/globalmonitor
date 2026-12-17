# GlobalMonitor public-use gate — 25 November 2026

## Read-only baseline

Origin main and local main matched at `ae5323b0`. No product code, workflows, deployment settings or secrets changed. Chromium opened seven live hosts at 390×844, 1024×900 and 1440×900, with service workers blocked and non-GET requests aborted so this probe did not submit or log visits via POST. This is a first-screen geometry smoke test, not a pixel, feed or accessibility sign-off. All seven HTML responses were HTTP 200.

| Host | Map top at 390px | Map height at 390px | Visible first-screen map height |
|---|---:|---:|---:|
| globalmonitor.nonarkara.org | 684px | 338px | 160px |
| asia.nonarkara.org | 62px | 720px | 720px |
| global.nonarkara.org | 98px | 684px | 684px |
| mem.nonarkara.org | 0px | 844px | 844px before overlays |
| conflict.nonarkara.org | 48px | 696px | 696px |
| nonarkara.github.io/globalmonitor/ | 98px | 684px | 684px |
| middleeast.nonarkara.org | 497px | 211px | 211px |

At 1024px the flagship map starts at y394; the historical map at y564. The flagship still rendered the official-use marking in this browser, although the attached brief did not find it in the bundle it checked. Current main renders the marking in App.jsx. The source and the served revision both need their own gate. A fetch error appeared in the React pages while non-GET requests were blocked; that run alone does not establish an unfiltered browser fault. No obvious incident-report action was detected on these landing pages and no named intake route was found in the flagship frontend or API.

Flagship health returned JSON HTTP 200 with `ok: true`; the live global sentiment request did not complete in 12 seconds. This did not reproduce the exact 500 in the brief. Current Pages code can return HTTP 200 with an empty, stale-tagged timeline and a new timestamp on upstream failure. GitHub currently advertises the older Pages URL as the repo homepage. Local baseline: guard 61/61, test 126/126, and design source scan passed. These do not establish live readiness.

## PR A: existing dashboard truth and fit

Proposed branch: `codex/globalmonitor-honest-sources` from current origin main. No direct main push, merge, deploy, dispatch or rerun. Do not change sibling dashboards, brand assets, credentials or existing dependency PRs. Confirm which source revision each served host actually uses before attributing a defect to main.

- Map/source UI and helper tests: make the first screen a modular map with edge controls. Measure visible map intersection, real child hit targets and open drawers, preserving the map, charts, timeline, and controls. For aircraft and vessels, use the active provider's observation time; mark snapshots older than 24 hours archived or unknown when undated, and keep archived positions out of the current layer by default. Do not change the live-provider selection.
- App shell and built-artifact test: remove the official-use banner from GlobeWatch and verify that a mutation restoring it fails. Keep accurate attribution and the independent OSINT notice. Add the canonical URL to README; GitHub homepage settings and stale backup retirement are owner actions.
- Pages and Node sentiment routes: preserve dated last-good data when it exists; classify a confirmed upstream rate limit as 503 with retry metadata if no cache is usable. Never convert a missing reading into a fresh timestamp, zero observation or green status. Gate the legacy visitor call off by default without reading secrets.
- Snapshot workflow: cap scheduling at 48 opportunities/day (from 96), cancel overlapping runs and skip build/deploy when meaningful snapshot data is unchanged. Ignore volatile capture metadata in the equivalence rule without flattening material changes. Validate locally; do not trigger CI manually.
- Acceptance: regression tests for 24h boundary, unknown age, stale cache and unavailable feed; local build/guard/design checks; actionlint; 390×844, 1024×900 and 1440×900 browser captures, enlarged text and keyboard checks. Reinsert oversized chrome and official marking and show both fail their gates. A different reviewer must check the rendered map, visible qualifications and first useful action. A PR does not change the public sites.

Historical and sibling hosts need their own source/owner checks. This PR will not fix their served builds. The October historical dependency amendment is separate.

## Pilot B: incident reporting, separate from monitoring feeds

Use one approved intake and moderator queue across the sites, starting with one dashboard and a named review team. The useful pattern from [Ushahidi](https://github.com/ushahidi/platform) is separating submitted reports from reviewed map data; no dependency or paid service is proposed here.

- Start with flood and haze. Fields: incident category, approximate area, observation time and a short description. No GPS permission, contact details, attachments or public pins. Avoid exact addresses or identifying details. For conflict-related civilian impacts, add a separate safety review before intake; never collect tactical locations or identifiable sources.
- Keep submissions private by default and off every live layer. Show an opaque receipt only after a durable write. The receipt says submitted for review, not verified or dispatched. The form must say it is not an emergency service. No third-party analytics on the reporting path.
- Before implementing intake: agree on a named operator, an approved private destination, access and retention rules, supported languages, and how reports are reviewed and deleted. No request for credentials in chat. Any eventual public dataset should be separately approved and reviewed, aggregated to a safe area and labelled as community-reported, not a confirmed sensor reading.
- Bounded pilot acceptance: server validation, abuse limits, no public read of private reports, connection-loss and retry handling, duplicate suppression, successful receipt only after storage, moderator access tests, and keyboard/enlarged-text checks. Use synthetic submissions until the named operator verifies the full receive-to-review path. Do not invite the public before that rehearsal.
