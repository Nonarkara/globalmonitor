#!/usr/bin/env node
// tools/vendor-slop-check.mjs
// Regenerate the vendored slop instruments from docs/design/SLOP-FIELD-GUIDE.md.
//
// The guide is the source of truth and is never edited by hand. Appendix A
// (the reference checker) and Appendix B (the planted-defect fixture) are
// extracted from it, and this script applies AsiaWatch's measurement
// adaptations (A1–A19, documented in docs/design/SLOP-BINDING.md). Every
// adaptation fails loudly if its anchor moves in the guide.
//
// Usage: node tools/vendor-slop-check.mjs [--check]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const guidePath = path.join(repo, 'docs/design/SLOP-FIELD-GUIDE.md');
const guide = fs.readFileSync(guidePath, 'utf8');

function block(lang, mustContain) {
  const re = new RegExp('```' + lang + '\\n(.*?)```', 'gs');
  const hits = [...guide.matchAll(re)].map((m) => m[1]);
  const found = hits.filter((b) => b.includes(mustContain));
  if (found.length !== 1) {
    console.error(`VENDOR FAIL: expected exactly one \`\`\`${lang} block containing ${JSON.stringify(mustContain)}, found ${found.length}`);
    process.exit(1);
  }
  return found[0];
}

function adapt(src, name, from, to) {
  const parts = src.split(from);
  if (parts.length !== 2) {
    console.error(`VENDOR FAIL [${name}]: anchor found ${parts.length - 1} times (expected exactly 1).`);
    console.error(`  anchor: ${from.slice(0, 140)}`);
    process.exit(1);
  }
  return parts[0] + to + parts[1];
}

// ---------------------------------------------------------------- checker --
let check = block('js', 'PAGE_FN');

// A1: Use repo's installed playwright package (with optional CHROME_PATH override)
check = adapt(
  check,
  'A1a-pw',
  "const PW = process.env.PW_MODULE || 'playwright-core';",
  "const PW = process.env.PW_MODULE || 'playwright';",
);
check = adapt(
  check,
  'A1b-launch-args',
  'const browser = await chromium.launch({ executablePath: exe, headless: true });',
  "const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-gl=angle', '--enable-webgl'] });",
);

// A3: Exclude Baht currency glyph U+0E3F from Thai prose detection
check = adapt(
  check,
  'A3-th',
  'const TH = /[\\u0E00-\\u0E7F]/;',
  'const TH = /[\\u0E01-\\u0E3E\\u0E40-\\u0E7F]/;',
);

// A4: Skip ancestor-descendant pairs in SP-03 3-gram duplication
check = adapt(
  check,
  'A4a-secs',
  "const secs = [...document.querySelectorAll('section,main>div')].map(s => (s.innerText || '').replace(/\\s+/g, ' ').trim().toLowerCase());",
  "const secEls = [...document.querySelectorAll('section,main>div')];\n" +
  "  const secs = secEls.map(s => (s.innerText || '').replace(/\\s+/g, ' ').trim().toLowerCase());",
);
check = adapt(
  check,
  'A4b-nesting',
  "for (let i = 0; i < secs.length; i++) for (let j = i + 1; j < secs.length; j++) { if (!secs[i] || !secs[j]) continue;",
  "for (let i = 0; i < secs.length; i++) for (let j = i + 1; j < secs.length; j++) { if (!secs[i] || !secs[j]) continue; if (secEls[i].contains(secEls[j]) || secEls[j].contains(secEls[i])) continue;",
);

// A5 + A17 flags: --open=<selectors> and --allowlist=<file>
check = adapt(
  check,
  'A5-A17-flags',
  "const MAP = flag('--map'), WIDE = flag('--wide'), SHOTS = flag('--shots'), STRESS = flag('--stress');",
  "const MAP = flag('--map'), WIDE = flag('--wide'), SHOTS = flag('--shots'), STRESS = flag('--stress');\n" +
  "const OPEN = (argv.find(a => a.startsWith('--open=')) || '').slice(7).split(',').map(s => s.trim()).filter(Boolean);\n" +
  "const ALLOWLIST_ARG = (argv.find(a => a.startsWith('--allowlist=')) || '').slice(12) || path.join(process.cwd(), 'slop-allowlist.json');",
);

// A7: Avoid synthetic canvas readback warning in page console
check = adapt(
  check,
  'A7-canvas',
  "const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d');",
  "const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });",
);

// A8: Fix hit() ancestor bug so SP-13 and AX-02 can fail on real defects
check = adapt(
  check,
  'A8-hit',
  "  const hit = (el, x, y) => { const st = document.elementsFromPoint(x, y); return st.some(n => n === el || el.contains(n) || n.contains(el)); };",
  "  const hit = (el, x, y) => { const st = document.elementsFromPoint(x, y); return st.some(n => {\n" +
  "    if (n === el) return true;\n" +
  "    if (el.contains(n)) return true;\n" +
  "    if (!n.contains(el)) return false;\n" +
  "    if (n === document.body || n === document.documentElement) return false;\n" +
  "    const tag = n.tagName;\n" +
  "    const act = /^(BUTTON|A|INPUT|SELECT|TEXTAREA|SUMMARY|LABEL)$/.test(tag) || n.getAttribute('role') === 'button' || n.hasAttribute('onclick');\n" +
  "    if (!act) return false;\n" +
  "    return getComputedStyle(n).pointerEvents !== 'none';\n" +
  "  }); };",
);

// A9 + A8b + A8c: Scroll controls into view, probe first client rect, exempt inline prose links from AX-02
check = adapt(
  check,
  'A9a-scroll-behaviour',
  "  const controls = [...document.querySelectorAll('a,button,[role=\"button\"],input,select,textarea')];",
  "  const controls = [...document.querySelectorAll('a,button,[role=\"button\"],input,select,textarea')];\n" +
  "  const a9StartY = scrollY; const a9PrevSB = doc.style.scrollBehavior; doc.style.scrollBehavior = 'auto';",
);
check = adapt(
  check,
  'A9b-A8b-probe',
  "  for (const el of controls) { const b = el.getBoundingClientRect(); if (b.width <= 0 || b.height <= 0 || b.bottom < 0 || b.top > vh) continue; const cx = b.left + b.width / 2, cy = b.top + b.height / 2;",
  "  for (const el of controls) { const b = el.getBoundingClientRect(); if (b.width <= 0 || b.height <= 0) continue;\n" +
  "    el.scrollIntoView({ block: 'center', inline: 'nearest' });\n" +
  "    const b2 = el.getBoundingClientRect();\n" +
  "    const rs = el.getClientRects(); const r0 = rs.length ? rs[0] : b2;\n" +
  "    const cx = r0.left + r0.width / 2, cy = r0.top + r0.height / 2;\n" +
  "    if (cy < 0 || cy > vh || cx < 0 || cx > vw) continue;",
);
check = adapt(
  check,
  'A8c-inline-link-exempt',
  "if ((b.width < 24 || b.height < 24) && !hitOk) F.push({ pattern: 'AX-02', severity: 'S1', selector: sel(el), evidence: { w: Math.round(b.width), h: Math.round(b.height), hit44: hitOk }, fix: 'extend hit area invisibly (O16); ≥44 primary touch' });",
  "const inlineText = el.tagName === 'A' && getComputedStyle(el).display === 'inline' && !!el.closest('p,li,figcaption,blockquote,td,dd');\n" +
  "  if ((b.width < 24 || b.height < 24) && !hitOk && !inlineText) F.push({ pattern: 'AX-02', severity: 'S1', selector: sel(el), evidence: { w: Math.round(b.width), h: Math.round(b.height), hit44: hitOk }, fix: 'extend hit area invisibly (O16); ≥44 primary touch' });",
);
check = adapt(
  check,
  'A9c-restore-scroll',
  "  // CH-01 / MP-02 chrome union",
  "  scrollTo(0, a9StartY); doc.style.scrollBehavior = a9PrevSB;\n" +
  "  // CH-01 / MP-02 chrome union",
);

// A18: Account for 18px legal marking (.classification-banner-top) in --map mode
check = adapt(
  check,
  'A18-map-chrome',
  "  if (opts.map) { if (topStack > 56) F.push({ pattern: 'MP-02', severity: 'S1', selector: 'header/fixed', evidence: { topStack: Math.round(topStack), rule: '<=56' }, fix: 'RB-06 merge bands; symbols over prose' }); if (botStack > 56) F.push({ pattern: 'MP-02', severity: 'S1', selector: 'footer/fixed', evidence: { bottomStack: Math.round(botStack), rule: '<=56' }, fix: 'RB-06; consent band counts (O20)' }); }",
  "  if (opts.map) {\n" +
  "    const legalEl = document.querySelector('.classification-banner-top');\n" +
  "    const legalH = legalEl ? Math.round(legalEl.getBoundingClientRect().height) : 0;\n" +
  "    const rootPx = parseFloat(getComputedStyle(doc).fontSize) || 16;\n" +
  "    const topBudget = Math.max(56, Math.round(3.5 * rootPx));\n" +
  "    const netTop = Math.max(0, Math.round(topStack) - legalH);\n" +
  "    if (netTop > topBudget) F.push({ pattern: 'MP-02', severity: 'S1', selector: 'header/fixed', evidence: { topStack: Math.round(topStack), netTop, legalH, rule: `<=${topBudget}` }, fix: 'RB-06 merge bands; symbols over prose' });\n" +
  "    if (botStack > 56) F.push({ pattern: 'MP-02', severity: 'S1', selector: 'footer/fixed', evidence: { bottomStack: Math.round(botStack), rule: '<=56' }, fix: 'RB-06; consent band counts (O20)' });\n" +
  "  }",
);

// A19: measure the exposed operating surface, not the overlay subtree.
const mapMeasure = check.split('\n').find(line => line.includes('const mapEl = document.querySelector'));
if (!mapMeasure) throw new Error('VENDOR FAIL: missing map area measurement');
check = adapt(check, 'A19-map-surface', mapMeasure, `  if (opts.map) {
    const mapEl = document.querySelector('#map,[data-map],.leaflet-container,.maplibregl-map,main canvas');
    const selector = 'canvas,.leaflet-tile,.leaflet-image-layer,.leaflet-map-pane';
    let clear = 0;
    for (let iy = 0; iy < 32; iy++) for (let ix = 0; ix < 32; ix++) {
      const x = (ix + 0.5) * vw / 32, y = (iy + 0.5) * vh / 32;
      const hits = document.elementsFromPoint(x, y);
      const surface = hits.find(el => el.matches(selector) && mapEl?.contains(el));
      if (!surface) continue;
      const obstruction = hits.slice(0, hits.indexOf(surface)).some(el => !el.contains(surface) &&
        (opaque(el) || el.matches('button,a,input,summary,[role="button"]')));
      if (!obstruction) clear++;
    }
    const pct = Math.round(clear / 1024 * 100);
    if (pct < 60) F.push({ pattern: 'MP-01', severity: 'S1', selector: mapEl ? sel(mapEl) : 'main', evidence: { firstScreenPct: pct, rule: '>=60', missingMap: !mapEl }, fix: 'restore the exposed map; dock obstructing controls' });
    else A.push({ pattern: 'MP-01', evidence: { firstScreenPct: pct, status: 'pass' } });
  }`);

// A10: O17 box definition across both box-fit and box-count census
check = adapt(
  check,
  'A10a-o17-box-test',
  "for (const el of document.querySelectorAll('div,section,article,aside,button,a')) { const s = getComputedStyle(el); const b = el.getBoundingClientRect(); if (b.width < 20 || b.height < 12 || b.top > vh || b.bottom < 0) continue;",
  "const o17box = (el) => { const t = el.tagName; if (/^(A|BUTTON|INPUT|SELECT|TEXTAREA|LABEL|OPTION)$/.test(t)) return false; if (getComputedStyle(el).display === 'inline') return false; return el.children.length > 0; };\n" +
  "  for (const el of document.querySelectorAll('body *')) { const s = getComputedStyle(el); const b = el.getBoundingClientRect(); if (b.width < 20 || b.height < 12 || b.top > vh || b.bottom < 0) continue; if (!o17box(el)) continue;",
);
check = adapt(
  check,
  'A10b-census-uses-o17',
  "if (isBox && b.top < vh && !el.closest('table,[role=\"grid\"],.leaflet-container,.maplibregl-map') && !/^(TD|TH|TR)$/.test(el.tagName)) boxes++;",
  "if (isBox && b.top < vh && !el.closest('table,[role=\"grid\"],.leaflet-container,.maplibregl-map') && !/^(TD|TH|TR)$/.test(el.tagName) && o17box(el)) boxes++;",
);

// A15: TH-02 heading exemption checks nearest heading ancestor, not only el.tagName
check = adapt(
  check,
  'A15-th02-heading-ancestor',
  "else if (lh / fs < 1.5 && !/^(H1|H2|H3|H4)$/.test(el.tagName))",
  "else if (lh / fs < 1.5 && !el.closest('h1,h2,h3,h4'))",
);

// A14: Emit explicit ST-05 / NG-05 advisory when a banned primary face is present
check = adapt(
  check,
  'A14-banned-font-signal',
  "A.push({ pattern: 'CENSUS', evidence: { fonts: Object.keys(fonts), radii: Object.keys(radii).length, shadows: shadows.size, boxes, pills, typeSizes: sizes.size, uppercase: upper, thaiNodes: thaiBad } });",
  "const BANNED_FACES = new Set(['inter','poppins','montserrat','roboto','open sans','lato','dm sans','space grotesk','geist','plus jakarta sans','manrope','nunito','outfit','sora','syne','clash display','satoshi','cabinet grotesk','josefin sans','system-ui','-apple-system']);\n" +
  "  const bannedFound = Object.keys(fonts).filter(f => BANNED_FACES.has(f.trim().toLowerCase()));\n" +
  "  if (bannedFound.length) A.push({ pattern: 'ST-05', evidence: { bannedFaces: bannedFound, rule: 'NG-05 / STYLE.md' } });\n" +
  "  A.push({ pattern: 'CENSUS', evidence: { fonts: Object.keys(fonts), radii: Object.keys(radii).length, shadows: shadows.size, boxes, pills, typeSizes: sizes.size, uppercase: upper, thaiNodes: thaiBad } });",
);

// A11: SP-14 step-usable + instant scroll override
check = adapt(
  check,
  'A11-sp14-step-and-instant',
  "  const prev = doc.style.scrollBehavior; doc.style.scrollBehavior = 'auto'; const max = doc.scrollHeight - vh; let last = -1, stall = 0, ok = true;\n" +
  "  for (let i = 0; i < 20; i++) { scrollTo(0, Math.round(i * max / 19)); const y = scrollY; if (y < last - 2) ok = false; if (Math.abs(y - last) < 2 && y < max - 2) stall++; last = y; }\n" +
  "  scrollTo(0, 0); doc.style.scrollBehavior = prev;",
  "  const sbVal = doc.style.getPropertyValue('scroll-behavior');\n" +
  "  const sbPri = doc.style.getPropertyPriority('scroll-behavior');\n" +
  "  doc.style.setProperty('scroll-behavior', 'auto', 'important');\n" +
  "  const max = doc.scrollHeight - vh; let last = -1, stall = 0, ok = true;\n" +
  "  const stepUsable = max / 19 >= 2;\n" +
  "  for (let i = 0; i < 20; i++) { scrollTo(0, Math.round(i * max / 19)); const y = scrollY; if (y < last - 2) ok = false; if (stepUsable && Math.abs(y - last) < 2 && y < max - 2) stall++; last = y; }\n" +
  "  scrollTo(0, 0);\n" +
  "  if (sbVal) doc.style.setProperty('scroll-behavior', sbVal, sbPri); else doc.style.removeProperty('scroll-behavior');",
);

// A2 + A13 + A5 + A16 + A12: Real settle, --open, CDP rendered-font census (§18.9), and reader-path wheel test
check = adapt(
  check,
  'A2-A13-goto',
  "  await page.goto(URL_, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});",
  "  const navigation = await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 30000 });\n" +
  "  if (navigation && !navigation.ok()) throw new Error('Audit navigation returned HTTP ' + navigation.status());",
);
check = adapt(
  check,
  'A5-A13-A16-measure',
  "  const r = await page.evaluate(PAGE_FN, { map: MAP, stress: STRESS });",
  "  for (const s of OPEN) await page.locator(s).first().click({ timeout: 3000 });\n" +
  "  if (OPEN.length) await page.waitForTimeout(700);\n" +
  "  let lastH = -1, stableH = 0;\n" +
  "  for (let i = 0; i < 60; i++) {\n" +
  "    const h = await page.evaluate(() => document.documentElement.scrollHeight).catch(() => lastH);\n" +
  "    if (h === lastH) { if (++stableH >= 4) break; } else { stableH = 0; }\n" +
  "    lastH = h; await page.waitForTimeout(120);\n" +
  "  }\n" +
  "  let r = await page.evaluate(PAGE_FN, { map: MAP, stress: STRESS });\n" +
  "  { const h = await page.evaluate(() => document.documentElement.scrollHeight).catch(() => lastH);\n" +
  "    if (h !== lastH) { await page.waitForTimeout(350); r = await page.evaluate(PAGE_FN, { map: MAP, stress: STRESS }); } }\n" +
  "  // A16: CDP rendered platform fonts (§18.9)\n" +
  "  try {\n" +
  "    const cdp = await page.context().newCDPSession(page);\n" +
  "    await cdp.send('DOM.enable'); await cdp.send('CSS.enable');\n" +
  "    const { root } = await cdp.send('DOM.getDocument', { depth: 1 });\n" +
  "    const sampleSels = ['body', 'h1', 'h2', '[lang=\"th\"]'];\n" +
  "    const rendered = {};\n" +
  "    for (const q of sampleSels) {\n" +
  "      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: q }).catch(() => ({ nodeId: 0 }));\n" +
  "      if (nodeId) {\n" +
  "        const { fonts: pf } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId }).catch(() => ({ fonts: [] }));\n" +
  "        if (pf?.length) rendered[q] = pf.map(x => `${x.familyName}(${x.glyphCount})`);\n" +
  "      }\n" +
  "    }\n" +
  "    if (Object.keys(rendered).length) adv('RENDERED-FONTS', width, rendered);\n" +
  "    await cdp.detach().catch(() => {});\n" +
  "  } catch {}",
);
check = adapt(
  check,
  'A12-reader-path',
  "  for (const f of r.findings) add(f.pattern, f.severity, width, f.selector, f.evidence, f.fix);",
  "  { try {\n" +
  "    const before = await page.evaluate(() => ({ y: scrollY, sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight }));\n" +
  "    await page.mouse.move(Math.round(width / 2), Math.round(height / 2));\n" +
  "    await page.mouse.wheel(0, 600); await page.waitForTimeout(400);\n" +
  "    const after = await page.evaluate(() => scrollY);\n" +
  "    await page.evaluate(() => scrollTo(0, 0));\n" +
  "    if ((before.sh - before.ch) > 20 && (after - before.y) < 50) add('SP-14', 'S0', width, 'html', { readerPath: true, scrollablePx: Math.round(before.sh - before.ch), wheelMovedPx: Math.round(after - before.y) }, 'reader cannot scroll page');\n" +
  "  } catch {} }\n" +
  "  for (const f of r.findings) add(f.pattern, f.severity, width, f.selector, f.evidence, f.fix);",
);

// A6 + A17: Repo metadata & slop-allowlist.json expiry enforcement
check = adapt(
  check,
  'A6-A17-allowlist-and-meta',
  "const packet = { url: URL_, widths: VPS, langs: 'run per locale URL (O21)', findings, advisory, net4xx, console: consoleMsgs, meta: { map: MAP, wide: WIDE, stress: STRESS, version: '2026.12-non.3', edition: 'Dr Non Arkara' } };",
  "// A17: Load slop-allowlist.json; suppress unexpired S2/S3/ADVISORY (and waived S1); re-open expired waivers as S1\n" +
  "const suppressed = [];\n" +
  "if (fs.existsSync(ALLOWLIST_ARG)) {\n" +
  "  try {\n" +
  "    const raw = JSON.parse(fs.readFileSync(ALLOWLIST_ARG, 'utf8'));\n" +
  "    const entries = Array.isArray(raw) ? raw : (Array.isArray(raw?.entries) ? raw.entries : []);\n" +
  "    const today = new Date().toISOString().slice(0, 10);\n" +
  "    for (const entry of entries) {\n" +
  "      if (entry.expires && entry.expires < today) {\n" +
  "        findings.push({ pattern: entry.pattern || 'WAIVER', severity: 'S1', viewport: 'allowlist', selector: entry.selector || '*', evidence: { expired: entry.expires, reason: entry.reason }, lane: 'S', fix: 'Waiver expired — fix defect or renew in STYLE.md + slop-allowlist.json' });\n" +
  "      }\n" +
  "    }\n" +
  "    const activeEntries = entries.filter(e => !e.expires || e.expires >= today);\n" +
  "    const matchesEntry = (f, e) => (!e.pattern || e.pattern === f.pattern) && (!e.selector || e.selector === '*' || (f.selector || '').includes(e.selector));\n" +
  "    for (let i = findings.length - 1; i >= 0; i--) {\n" +
  "      const f = findings[i];\n" +
  "      if (f.severity === 'S0') continue;\n" +
  "      const hit = activeEntries.find(e => matchesEntry(f, e) && (f.severity !== 'S1' || (e.owner && e.reason && e.styleAnchor && e.expires)));\n" +
  "      if (hit) { suppressed.push({ ...f, waiver: hit }); findings.splice(i, 1); }\n" +
  "    }\n" +
  "  } catch (e) { console.error('ALLOWLIST PARSE ERROR:', e.message); }\n" +
  "}\n" +
  "const packet = { url: URL_, widths: VPS, langs: 'run per locale URL (O21)', findings, suppressed, advisory, net4xx, console: consoleMsgs, meta: { map: MAP, wide: WIDE, stress: STRESS, open: OPEN, version: '2026.12-non.3', edition: 'Dr Non Arkara', repo: 'globalmonitor-asiawatch' } };",
);

check = check.replace(
  "// slop-check.mjs — Dr Non Arkara's edition reference build (v2026.12-non.3). Evidence, not scores.",
  "// slop-check.mjs — Dr Non Arkara's edition reference build (v2026.12-non.3). Evidence, not scores.\n" +
  "// GENERATED FILE — do not edit by hand. Source: docs/design/SLOP-FIELD-GUIDE.md\n" +
  "// Appendix A, adapted by tools/vendor-slop-check.mjs (see docs/design/SLOP-BINDING.md).",
);

const fixture = block('html', 'class="bar"');
const outputs = [
  [path.join(repo, 'tools/slop-check.mjs'), check],
  [path.join(repo, 'tools/__fixtures__/slop-fixture.html'), fixture],
];

const checkOnly = process.argv.includes('--check');
let drift = 0;
for (const [file, content] of outputs) {
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  if (current === content) {
    console.log(`ok  ${path.relative(repo, file)}`);
    continue;
  }
  if (checkOnly) {
    console.error(`DRIFT  ${path.relative(repo, file)} — run: node tools/vendor-slop-check.mjs`);
    drift++;
    continue;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  console.log(`wrote ${path.relative(repo, file)} (${content.length} bytes)`);
}
if (drift) process.exit(1);
console.log('VENDOR OK: the vendored instruments match the guide.');
