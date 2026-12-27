# GlobeWatch release rehearsal and MSH evidence — 1 December 2026

Approved [work packages A–G](globewatch-next-release-2026-12-01.md). No merge, upload, sibling mutation, provider traffic using the supplied keys, or real reporting. This is not a public-readiness clearance.

## Live host checks (read-only)

Chromium, clean contexts, service workers blocked, normal public page navigation. Request routing blocked writes, cross-origin data calls and same-origin API requests. Some apps still produced a TypeError under that artificial restriction; those rows do not certify normal runtime or failure recovery. The unobstructed number is a sampled map hit-test (24×30 grid, excluding recognisable controls/popups/legends), not a pixel-opacity or tile-quality measurement. Use both the rectangle and hit test. The doubled-text probe overrides root CSS, not the OS accessibility setting.

| Host | Entry (known deployment/source in prior ledger) | At 390×844: map top / visible height / hit area | At 1024×900; 1440×900 hit area | 320×568 at 200% root text |
|---|---|---:|---:|---|
| GlobeWatch | index-B4Swrqic.js | 52 / 744px / 85% | 86%; 86% | 416px visible, 69% hit |
| AsiaWatch | index-07Bv0eBx.js | 62 / 720px / 64% | 71%; 75% | 400px visible, 35% hit |
| Middle East React | index-8hH5D1t7.js | 98 / 684px / 74% | 79%; 79% | 408px visible, 57% hit |
| MEM | research-entry.js?v=sic-2026-10-25-r3; not shell SHA | 0 / 844px / 67% | 84%; 85% | 568px visible, 52% hit |
| War Monitor | no Vite entry identified | 48 / 696px / 54% | 75%; 77% | 420px visible, 36% hit |
| GitHub backup | index-R7_F-d5_.js | 98 / 684px / 78% | 79%; 80% | 408px visible, 65% hit |
| Historical Middle East | index-DaD4HHQz.js | 497 / 211px / 22% | 30%; 17% | map top 793px, none visible, 30px document overflow |

All seven entry responses were 200. Numbers are from two probe runs after retrying three DOM-content-load waits with navigation-to-commit and blocking subframes. Historical Middle East is **blocked for the first-screen task**, even on desktop where its canvas rectangle can fill the screen but surrounding instruments consume the hit area. War Monitor and the low enlarged-text hit ratios on siblings are **limited, pending an independent overlay/task walk**; no carrier-level cause inferred. The other hosts are reachable and rendered a map in this pass, not cleared to use as emergency systems. The host/repo/Cloudflare-project associations and intentionally unknown SHA fields remain in the [prior ledger](suite-audit-ledger-2026-11-29.md). The ambient local browser tab at 5198 was SCITI, not GlobeWatch; it was not repurposed.

## Flagship candidate

- Independent PR heads #8 7d7dc593, #9 eb9b27f9, #10 8a495e2a, #11 45b7ab29 integrated in detached local e752bc420290609371bddf49d865ba28c4b90d24, based on deployed main 9f65b464. No remote integration branch or deployment. Retain the prior verified Pages deployment d5558c81 as the rollback reference; confirm the project and available full deployment ID before release.
- Exact lockfile install initially timed out; retry succeeded under Node 22.22.2. Candidate test/lint/build preview also ran from the previously installed #8 dependency tree (identical lock SHA256). 29/29 tests, ESLint, compiled-asset gate, and Wrangler 4.168.0 Pages Functions compilation passed with that tree. No credential, uploader or rollback exercised.
- /tmp/globewatch-dec01-msh/candidate contains 390/1024/1440 screenshots. Local Chromium at eight widths, including 1023/1024/1025, measured 52px header and 49px dock. At 390px: 744px map and 83.5% hit-test share. At 1024/1440px: 800px and 86.5%/87.5%. Geometry gate rejected an injected 120px map. Sources, Layers, Intel, keyboard focus return, Flights/Ships toggles with unavailable synthetic feeds, and print invocation passed. This did **not** exercise aircraft/vessel popups with populated fixtures, actual print output, or real transport feeds.
- The returning Chromium worker upgrade passed with the old worker and a seeded app cache: new shell after reload; unrelated cache preserved; offline market and populated sentiment still showed stale; prior timestamp retained; health HTTP 503; reconnected reload cleared stale labels. The old HTML in this script is synthetic, not an archived production HTML.
- Static Non-Slop scan over the candidate source: SLOP, 0 P0 / 6 P1 / 5 P2 counted. It is not a full MSH clearance. Flagship has documented Rams choices but no root STYLE.md or embedded Non-Slop configuration at this SHA; reconcile the individual hits with documented choices and pixels before installing blanket allowlists.

## Fixes and unresolved release decisions

| Item | Disposition |
|---|---|
| Deploy #8 | Keep the current pin and reviewed dependency snapshot; fold in reviewed [draft #12](https://github.com/Nonarkara/globalmonitor-v3/pull/12) first. YAML check on #8 showed unlocked fallback install and no public-bundle/test gate before upload; new steps require locked install, test, lint, guarded build and audit. #12 is based on #8's head, so it must not be merged to main separately. Configured account credential and upload remain unverified. |
| Offline #9 | Integrated returning-browser proof passed. Release pending independent review and live authorization. |
| Timeout #10 | Integrated Pages fixture: 503 without an invented timestamp, last-good cache keeps old date, 429 distinct. Node HTTP parity not certified. Does not restore upstream GDELT. |
| News #11 | Tests pass for Myanmar vs an unrelated generic headline, whole words and multiword names. Extra local probe: `Myanmar conflict -"Kenya"` incorrectly matches a Kenya-only title; exclusion syntax is still unresolved. No evidence that this exact query is on a live panel. Require the intended query grammar and real configured-query controls before clearing this PR. |
| Node #3, logo #5 | Keep open for reconciliation. #3 overlaps #8's toolchain and both workflows; do not stack blindly. #5 touches worker, app and CSS as well as assets; compare official artwork in context and rebase only a necessary logo change. Neither is in the candidate. |
| Quota | [Draft #13](https://github.com/Nonarkara/globalmonitor-v3/pull/13) adds a six-hour per-process attempt cooldown including empty/failed results; fixture caught extra requests on the old code and passed after. No cross-instance/account cap; configured status and monthly usage unknown. Do not turn on additional key-backed traffic until a single budget owner is in place. |
| Airports, handset install and reporting | Selected airport catalog still missing/unproven; no new provider or geographic records added. PWA portrait/install review and actual devices remain open. No approved private incident recipient, retention decision, or receive-to-review rehearsal; reporting public invite remains **blocked**. |

No global “ready” designation. Next: resolve the independent visual review, retest populated layer interactions with synthetic records, settle #11 exclusions and Node parity, and return for the candidate-specific approval gate. Historical host requires its own authority and patch.
