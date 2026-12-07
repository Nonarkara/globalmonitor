# GEMINI.md

<!-- non-slop:start -->
## Design quality: Non-Slop
Before any UI, page, dashboard, deck or visual work, read `.non-slop/AGENTS.md`, `STYLE.md`, `docs/design/SLOP-FIELD-GUIDE.md`, and `docs/design/SLOP-BINDING.md` and follow them.
`STYLE.md` lists this repo's deliberate choices: it wins over every generic rule, and nothing listed there is stripped.
Check with `npm run design:check`, `npm run guard`, and `node tools/slop-check.mjs <url> --map --shots`. A different agent or person reviews; never self-review.
<!-- non-slop:end -->

<!-- slop-field-guide:v3 -->
## Design slop & layout hallucination (Non's law)
Edition: Dr Non Arkara's edition · linkedin.com/in/drnon · canonical Nonarkara/Non-Slop.
Full guide: `docs/design/SLOP-FIELD-GUIDE.md`. Binding: `docs/design/SLOP-BINDING.md`.
Precedence: human task & contrast > repo `STYLE.md` > Non-Slop `MSH.md` / `ANTI-SPATIAL-HALLUCINATION.md` > `SLOP-BINDING.md` > `SLOP-FIELD-GUIDE.md` > framework defaults.
1. Render it (`node tools/slop-check.mjs <url> --map --wide --shots`). Geometry is never judged from source.
2. Compact first; map ≥60% first screen; one-row chrome ≤3.5rem (+18px legal mark); bottom wire ≤56px.
3. Logos sit directly on the `#f7f5ef` paper surface: no box, border, chip, pill, shadow, or white backing panel (`LG-01`).
4. Eight Romney giveaways (`NG-01..08`) banned unless named in `STYLE.md`. Palette stack only (`Archivo Narrow`, `Archivo`, `JetBrains Mono`, `IBM Plex Sans Thai`).
5. Builder ≠ auditor. Every gate is proved red by fixture (`tests/slop-gate.test.mjs`, `tests/truthfulness.test.mjs`).
<!-- /slop-field-guide:v3 -->
