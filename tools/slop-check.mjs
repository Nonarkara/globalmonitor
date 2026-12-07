#!/usr/bin/env node
// slop-check.mjs — Dr Non Arkara's edition reference build (v2026.12-non.3). Evidence, not scores.
// GENERATED FILE — do not edit by hand. Source: docs/design/SLOP-FIELD-GUIDE.md
// Appendix A, adapted by tools/vendor-slop-check.mjs (see docs/design/SLOP-BINDING.md).
import fs from 'node:fs'; import path from 'node:path';
const argv = process.argv.slice(2);
const URL_ = argv.find(a => !a.startsWith('--'));
const flag = n => argv.includes(n);
const outDir = (argv[argv.indexOf('--out') + 1] && !argv[argv.indexOf('--out') + 1].startsWith('--')) ? argv[argv.indexOf('--out') + 1] : './slop-out';
const MAP = flag('--map'), WIDE = flag('--wide'), SHOTS = flag('--shots'), STRESS = flag('--stress');
const OPEN = (argv.find(a => a.startsWith('--open=')) || '').slice(7).split(',').map(s => s.trim()).filter(Boolean);
const ALLOWLIST_ARG = (argv.find(a => a.startsWith('--allowlist=')) || '').slice(12) || path.join(process.cwd(), 'slop-allowlist.json');
if (!URL_) { console.error('usage: node slop-check.mjs <url> [--map] [--wide] [--shots] [--stress] [--out dir]'); process.exit(64); }
const PW = process.env.PW_MODULE || 'playwright';
const { chromium } = await import(PW);
const exe = process.env.CHROME_PATH || undefined;
const VPS = [[320,568],[390,844],[768,1024],[1024,768],[1440,900]].concat(WIDE ? [[1920,1080]] : []);
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-gl=angle', '--enable-webgl'] });
const findings = [], advisory = [], net4xx = [], consoleMsgs = [];
const add = (pattern, severity, viewport, selector, evidence, fix) => findings.push({ pattern, severity, viewport, selector, evidence, lane: 'R', fix });
const adv = (pattern, viewport, evidence) => advisory.push({ pattern, viewport, evidence, lane: 'R' });

const PAGE_FN = function (opts) {
  const doc = document.documentElement, vw = doc.clientWidth, vh = innerHeight;
  const F = []; const A = [];
  const sel = el => { if (!el || el === document.body) return 'body'; let s = el.tagName.toLowerCase(); if (el.id) return s + '#' + el.id; if (typeof el.className === 'string' && el.className) s += '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.'); const p = el.parentElement; if (p && p !== document.body) { const i = [...p.children].indexOf(el) + 1; s = p.tagName.toLowerCase() + '>' + s + ':nth-child(' + i + ')'; } return s; };
  const clipAnc = el => { let p = el.parentElement; while (p) { const s = getComputedStyle(p); if (/(hidden|clip|auto|scroll)/.test(s.overflowX)) return p; p = p.parentElement; } return null; };
  const opaque = el => { const s = getComputedStyle(el); const bg = s.backgroundColor; const m = bg.match(/rgba?\(([^)]+)\)/); const a = m && m[1].split(',')[3] !== undefined ? parseFloat(m[1].split(',')[3]) : (bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent' ? 1 : 0); return a >= 0.5 || /^(IMG|CANVAS|VIDEO|SVG)$/.test(el.tagName) || (el.textContent || '').trim().length > 0; };
  const hit = (el, x, y) => { const st = document.elementsFromPoint(x, y); return st.some(n => {
    if (n === el) return true;
    if (el.contains(n)) return true;
    if (!n.contains(el)) return false;
    if (n === document.body || n === document.documentElement) return false;
    const tag = n.tagName;
    const act = /^(BUTTON|A|INPUT|SELECT|TEXTAREA|SUMMARY|LABEL)$/.test(tag) || n.getAttribute('role') === 'button' || n.hasAttribute('onclick');
    if (!act) return false;
    return getComputedStyle(n).pointerEvents !== 'none';
  }); };
  // SP-01 offenders + SP-12 text spill
  const overflowX = doc.scrollWidth - vw;
  if (overflowX > 2) { const off = []; for (const el of document.querySelectorAll('body *')) { const b = el.getBoundingClientRect(); if (b.width > 0 && (b.right > vw + 1 || b.left < -1)) { const c = clipAnc(el); if (!c) off.push({ sel: sel(el), left: Math.round(b.left), right: Math.round(b.right), pos: getComputedStyle(el).position }); } } F.push({ pattern: 'SP-01', severity: 'S0', selector: 'html', evidence: { overflowX, offenders: off.slice(0, 15) }, fix: 'RB-01: fix offender at source; body clip is guard only' }); }
  for (const el of document.querySelectorAll('p,h1,h2,h3,li,td,button,a,span')) { if (!el.textContent.trim() || el.children.length) continue; const r = document.createRange(); r.selectNodeContents(el); const u = r.getClientRects(); if (!u.length) continue; let L = 1e9, R = -1e9, T = 1e9, B = -1e9; for (const q of u) { L = Math.min(L, q.left); R = Math.max(R, q.right); T = Math.min(T, q.top); B = Math.max(B, q.bottom); } const b = el.getBoundingClientRect(); const s = getComputedStyle(el); const pl = parseFloat(s.paddingLeft), pr = parseFloat(s.paddingRight), pt = parseFloat(s.paddingTop), pb = parseFloat(s.paddingBottom); if (R > b.right - pr + 2 || L < b.left + pl - 2 || B > b.bottom - pb + 2) F.push({ pattern: 'SP-12', severity: opts.stress ? 'S2' : 'S1', selector: sel(el), evidence: { spillRight: Math.round(R - (b.right - pr)), spillBottom: Math.round(B - (b.bottom - pb)) }, fix: 'overflow-wrap:anywhere; grapheme-safe clamp (TH-07); never fixed height' }); }
  // SP-04/13 occlusion + AX-02 effective tap
  const controls = [...document.querySelectorAll('a,button,[role="button"],input,select,textarea')];
  const a9StartY = scrollY; const a9PrevSB = doc.style.scrollBehavior; doc.style.scrollBehavior = 'auto';
  for (const el of controls) { const b = el.getBoundingClientRect(); if (b.width <= 0 || b.height <= 0) continue;
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    const b2 = el.getBoundingClientRect();
    const rs = el.getClientRects(); const r0 = rs.length ? rs[0] : b2;
    const cx = r0.left + r0.width / 2, cy = r0.top + r0.height / 2;
    if (cy < 0 || cy > vh || cx < 0 || cx > vw) continue; if (!hit(el, cx, cy)) { F.push({ pattern: 'SP-13', severity: 'S0', selector: sel(el), evidence: { centre: [Math.round(cx), Math.round(cy)], top: sel(document.elementsFromPoint(cx, cy)[0]) }, fix: 'pointer-events:none on decoration; wire or remove; RB-02' }); continue; } const probes = [[cx - 21, cy], [cx + 21, cy], [cx, cy - 21], [cx, cy + 21]]; const hitOk = probes.every(([x, y]) => x < 0 || y < 0 || x > vw || y > vh || hit(el, x, y)); const inlineText = el.tagName === 'A' && getComputedStyle(el).display === 'inline' && !!el.closest('p,li,figcaption,blockquote,td,dd');
  if ((b.width < 24 || b.height < 24) && !hitOk && !inlineText) F.push({ pattern: 'AX-02', severity: 'S1', selector: sel(el), evidence: { w: Math.round(b.width), h: Math.round(b.height), hit44: hitOk }, fix: 'extend hit area invisibly (O16); ≥44 primary touch' }); else if (b.width < 24 || b.height < 24) A.push({ pattern: 'AX-02', evidence: { sel: sel(el), w: Math.round(b.width), h: Math.round(b.height), hit44: hitOk, note: 'small visual, hit≥44 — auditor judges (O16)' } }); }
  scrollTo(0, a9StartY); doc.style.scrollBehavior = a9PrevSB;
  // CH-01 / MP-02 chrome union
  const fixed = [...document.querySelectorAll('*')].filter(el => { const p = getComputedStyle(el).position; return p === 'fixed' || p === 'sticky'; });
  let topStack = 0, botStack = 0;
  for (const el of fixed) { const b = el.getBoundingClientRect(); if (b.width < vw * 0.6 || b.height <= 0) continue; if (b.top <= 2 && b.bottom < vh * 0.6) topStack = Math.max(topStack, b.bottom); if (b.bottom >= vh - 2 && b.top > vh * 0.4) botStack = Math.max(botStack, vh - b.top); }
  const chromePct = Math.round((topStack + botStack) / vh * 100);
  if (opts.map) {
    const legalEl = document.querySelector('.classification-banner-top');
    const legalH = legalEl ? Math.round(legalEl.getBoundingClientRect().height) : 0;
    const rootPx = parseFloat(getComputedStyle(doc).fontSize) || 16;
    const topBudget = Math.max(56, Math.round(3.5 * rootPx));
    const netTop = Math.max(0, Math.round(topStack) - legalH);
    if (netTop > topBudget) F.push({ pattern: 'MP-02', severity: 'S1', selector: 'header/fixed', evidence: { topStack: Math.round(topStack), netTop, legalH, rule: `<=${topBudget}` }, fix: 'RB-06 merge bands; symbols over prose' });
    if (botStack > 56) F.push({ pattern: 'MP-02', severity: 'S1', selector: 'footer/fixed', evidence: { bottomStack: Math.round(botStack), rule: '<=56' }, fix: 'RB-06; consent band counts (O20)' });
  }
  else if ((vh < 800 && chromePct > 18) || (vh >= 800 && chromePct > 12)) F.push({ pattern: 'CH-01', severity: 'S1', selector: 'fixed/sticky', evidence: { chromePct, topStack: Math.round(topStack), bottomStack: Math.round(botStack) }, fix: 'RB-06 chrome diet' });
  // MP-01 visible map share
  if (opts.map) {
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
  }
  // LG-01 logo boxing
  const logos = [...document.querySelectorAll('img,svg')].filter(el => /logo|brand|wordmark/i.test((el.getAttribute('alt') || '') + (el.getAttribute('src') || '') + el.id + (typeof el.className === 'string' ? el.className : '')) || (el.closest('header a[href="/"]')));
  for (const lg of logos) { let p = lg; while (p && p !== document.body && !/^(SECTION|MAIN)$/.test(p.tagName)) { const s = getComputedStyle(p); const bw = parseFloat(s.borderTopWidth) + parseFloat(s.borderLeftWidth); const bg = s.backgroundColor; const hasBg = bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent'; if (bw > 0 || s.outlineStyle !== 'none' || s.boxShadow !== 'none' || (hasBg && parseFloat(s.borderRadius) > 0)) { F.push({ pattern: 'LG-01', severity: 'S1', selector: sel(p), evidence: { border: bw, shadow: s.boxShadow !== 'none', bg: hasBg, radius: s.borderRadius }, fix: 'RB-07: logo directly on surface; strip chip/box/shadow' }); break; } p = p.parentElement; } }
  // MSH-02 box-fit (visual, O16/O17)
  const o17box = (el) => { const t = el.tagName; if (/^(A|BUTTON|INPUT|SELECT|TEXTAREA|LABEL|OPTION)$/.test(t)) return false; if (getComputedStyle(el).display === 'inline') return false; return el.children.length > 0; };
  for (const el of document.querySelectorAll('body *')) { const s = getComputedStyle(el); const b = el.getBoundingClientRect(); if (b.width < 20 || b.height < 12 || b.top > vh || b.bottom < 0) continue; if (!o17box(el)) continue; const isBox = parseFloat(s.borderTopWidth) > 0 || s.boxShadow !== 'none' || (s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== 'transparent'); if (!isBox || /^(TD|TH|TR|LI)$/.test(el.tagName) || el.closest('table,[role="grid"],.leaflet-container,.maplibregl-map')) continue; const r = document.createRange(); r.selectNodeContents(el); const rects = [...r.getClientRects()].filter(q => q.width > 0 && q.height > 0); if (!rects.length) continue; let L = 1e9, R = -1e9, T = 1e9, B = -1e9; for (const q of rects) { L = Math.min(L, q.left); R = Math.max(R, q.right); T = Math.min(T, q.top); B = Math.max(B, q.bottom); } const cw = R - L, ch = B - T; if (cw > 0 && ch > 0 && (b.width / cw > 2 || b.height / ch > 1.6)) A.push({ pattern: 'MSH-02', evidence: { sel: sel(el), wRatio: +(b.width / cw).toFixed(2), hRatio: +(b.height / ch).toFixed(2), note: 'candidate — auditor confirms grouping box vs instrument (O17)' } }); }
  // MSH-03 void occupancy
  { let rows = []; for (let iy = 0; iy < 32; iy++) { let occ = 0; for (let ix = 0; ix < 48; ix++) { const st = document.elementsFromPoint((ix + 0.5) * vw / 48, (iy + 0.5) * vh / 32); const d = st.find(opaque); if (d && d !== document.body && d !== doc) occ++; } rows.push(occ >= 48 * 0.6); } let run = 0, max = 0; for (const o of rows) { run = o ? 0 : run + 1; max = Math.max(max, run); } const voidPct = Math.round(max / 32 * 100); if (voidPct > 33) F.push({ pattern: 'MSH-03', severity: 'S1', selector: 'first-screen', evidence: { voidPct, rule: '<=33' }, fix: 'RB-03: shrink first expansion; named job or remove void' }); }
  // TH-01/02/03 + census
  const TH = /[\u0E01-\u0E3E\u0E40-\u0E7F]/; const fonts = {}, radii = {}, shadows = new Set(); let boxes = 0, pills = 0, sizes = new Set(), upper = 0, thaiBad = 0;
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
  while ((n = walk.nextNode())) { const t = n.textContent; if (!t.trim()) continue; const el = n.parentElement; if (!el) continue; const s = getComputedStyle(el); const fs = parseFloat(s.fontSize), lh = parseFloat(s.lineHeight) || fs * 1.2; const f = s.fontFamily.split(',')[0].replace(/["']/g, ''); fonts[f] = (fonts[f] || 0) + 1; sizes.add(Math.round(fs)); if (s.textTransform === 'uppercase') upper++; if (TH.test(t)) { const langOk = el.closest('[lang="th"],[lang^="th-"]') || /^th/i.test(doc.lang); if (!langOk) F.push({ pattern: 'TH-01', severity: 'S1', selector: sel(el), evidence: { text: t.slice(0, 30) }, fix: 'lang=th on block' }); if (lh / fs < 1.3) F.push({ pattern: 'TH-02', severity: 'S1', selector: sel(el), evidence: { ratio: +(lh / fs).toFixed(2) }, fix: 'Thai line-height ≥1.5 body / ≥1.3 heading' }); else if (lh / fs < 1.5 && !el.closest('h1,h2,h3,h4')) F.push({ pattern: 'TH-02', severity: 'S1', selector: sel(el), evidence: { ratio: +(lh / fs).toFixed(2), role: 'body' }, fix: 'Thai body ≥1.5' }); if (s.letterSpacing !== '0px' && s.letterSpacing !== 'normal') F.push({ pattern: 'TH-03', severity: 'S1', selector: sel(el), evidence: { letterSpacing: s.letterSpacing }, fix: 'no tracking on Thai' }); if (s.fontStyle === 'italic') F.push({ pattern: 'TH-03', severity: 'S1', selector: sel(el), evidence: { italic: true }, fix: 'no synthetic italic on Thai' }); thaiBad++; } }
  for (const el of document.querySelectorAll('body *')) { const s = getComputedStyle(el); const b = el.getBoundingClientRect(); if (b.width <= 0) continue; if (s.borderRadius !== '0px') radii[s.borderRadius] = (radii[s.borderRadius] || 0) + 1; if (s.boxShadow !== 'none') shadows.add(s.boxShadow); const isBox = parseFloat(s.borderTopWidth) > 0 || s.boxShadow !== 'none' || (s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== 'transparent'); if (isBox && b.top < vh && !el.closest('table,[role="grid"],.leaflet-container,.maplibregl-map') && !/^(TD|TH|TR)$/.test(el.tagName) && o17box(el)) boxes++; if (parseFloat(s.borderRadius) >= b.height / 2 && b.height > 0 && b.width > b.height) pills++; }
  if (shadows.size > 3) F.push({ pattern: 'ST-04', severity: 'S1', selector: 'page', evidence: { distinctShadows: shadows.size, rule: '<=3' }, fix: 'shadow = elevation; ≤3' });
  if (boxes > 15) F.push({ pattern: 'MSH-02', severity: 'S1', selector: 'first-screen', evidence: { boxes, rule: '<=15', note: 'O17 definition applied' }, fix: 'subtract chrome; data cells excluded' });
  if (pills > 5) F.push({ pattern: 'ST-04', severity: 'S1', selector: 'page', evidence: { pills, rule: '<=5' }, fix: '≤5 pills' });
  if (sizes.size > 8) A.push({ pattern: 'SP-18', evidence: { typeSizes: sizes.size, rule: '<=8', note: 'census includes hidden/utility sizes — auditor confirms per screen' } });
  const BANNED_FACES = new Set(['inter','poppins','montserrat','roboto','open sans','lato','dm sans','space grotesk','geist','plus jakarta sans','manrope','nunito','outfit','sora','syne','clash display','satoshi','cabinet grotesk','josefin sans','system-ui','-apple-system']);
  const bannedFound = Object.keys(fonts).filter(f => BANNED_FACES.has(f.trim().toLowerCase()));
  if (bannedFound.length) A.push({ pattern: 'ST-05', evidence: { bannedFaces: bannedFound, rule: 'NG-05 / STYLE.md' } });
  A.push({ pattern: 'CENSUS', evidence: { fonts: Object.keys(fonts), radii: Object.keys(radii).length, shadows: shadows.size, boxes, pills, typeSizes: sizes.size, uppercase: upper, thaiNodes: thaiBad } });
  // FM-01 input zoom
  if (vw <= 430) for (const el of document.querySelectorAll('input,select,textarea')) { const fs = parseFloat(getComputedStyle(el).fontSize); if (fs < 16) F.push({ pattern: 'FM-01', severity: 'S1', selector: sel(el), evidence: { fontSize: fs }, fix: '≥16px on focusable fields; never maximum-scale=1' }); }
  // SP-03 dup 3-gram
  const secEls = [...document.querySelectorAll('section,main>div')];
  const secs = secEls.map(s => (s.innerText || '').replace(/\s+/g, ' ').trim().toLowerCase());
  const grams = t => { const g = new Set(); for (let i = 0; i < t.length - 2; i++) g.add(t.slice(i, i + 3)); return g; };
  const substantial = t => { const w = t.split(/\s+/).filter(Boolean).length; const cjk = /[\u0E00-\u0E7F\u4E00-\u9FFF]/.test(t); return cjk ? t.length >= 350 : w >= 180; };
  for (let i = 0; i < secs.length; i++) for (let j = i + 1; j < secs.length; j++) { if (!secs[i] || !secs[j]) continue; if (secEls[i].contains(secEls[j]) || secEls[j].contains(secEls[i])) continue; const a = grams(secs[i]), b = grams(secs[j]); let inter = 0; for (const g of a) if (b.has(g)) inter++; const cont = inter / Math.max(1, Math.min(a.size, b.size)); if (cont > 0.8) { const sev = cont > 0.9 && substantial(secs[i]) && substantial(secs[j]) ? 'S0' : 'S1'; F.push({ pattern: 'SP-03', severity: sev, selector: 'sections[' + i + ',' + j + ']', evidence: { containment: +cont.toFixed(2), substantial: substantial(secs[i]) && substantial(secs[j]) }, fix: 'dedupe; every section answers a unique question' }); } }
  // SP-14 scroll sweep
  const sbVal = doc.style.getPropertyValue('scroll-behavior');
  const sbPri = doc.style.getPropertyPriority('scroll-behavior');
  doc.style.setProperty('scroll-behavior', 'auto', 'important');
  const max = doc.scrollHeight - vh; let last = -1, stall = 0, ok = true;
  const stepUsable = max / 19 >= 2;
  for (let i = 0; i < 20; i++) { scrollTo(0, Math.round(i * max / 19)); const y = scrollY; if (y < last - 2) ok = false; if (stepUsable && Math.abs(y - last) < 2 && y < max - 2) stall++; last = y; }
  scrollTo(0, 0);
  if (sbVal) doc.style.setProperty('scroll-behavior', sbVal, sbPri); else doc.style.removeProperty('scroll-behavior');
  if (!ok || stall > 2 || last < max - 2) F.push({ pattern: 'SP-14', severity: 'S0', selector: 'html', evidence: { monotonic: ok, stall, reachedBottom: last >= max - 2 }, fix: 'no scroll-jacking; cooperative map gestures; snap proximity' });
  // meta / motion / page height
  if (!document.querySelector('meta[name="viewport"]')) F.push({ pattern: 'AX-06', severity: 'S1', selector: 'head', evidence: { viewportMeta: false }, fix: 'add viewport meta' });
  if (/user-scalable=no|maximum-scale=1/.test(document.querySelector('meta[name="viewport"]')?.content || '')) F.push({ pattern: 'AX-06', severity: 'S1', selector: 'meta[viewport]', evidence: { content: document.querySelector('meta[name="viewport"]').content }, fix: 'allow zoom' });
  let rm = false; for (const ss of document.styleSheets) { try { rm ||= [...ss.cssRules].some(r => (r.cssText || '').includes('prefers-reduced-motion')); } catch {} }
  if (!rm) F.push({ pattern: 'MO-07', severity: 'S1', selector: 'styles', evidence: { reducedMotion: false }, fix: 'prefers-reduced-motion path' });
  const ratio = +(doc.scrollHeight / vh).toFixed(1);
  if (!opts.map && (vw === 1440 || vw === 390)) { if (ratio > 20) F.push({ pattern: 'SP-02', severity: 'S0', selector: 'html', evidence: { viewportHeights: ratio }, fix: 'RB-08 compaction without deletion' }); else if (ratio > 10) F.push({ pattern: 'SP-02', severity: 'S1', selector: 'html', evidence: { viewportHeights: ratio }, fix: 'RB-08; MSH-05 scroll honesty' }); }
  // advisory default-token ratio (normalized)
  try { const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true }); const targets = ['667eea', '764ba2', '6366f1', '8b5cf6', 'a855f7', 'd946ef', 'ec4899', '3b82f6', '10b981', '22d3ee', '0f172a', '111827', '18181b'].map(h => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]); let hit = 0, tot = 0; for (const el of document.querySelectorAll('body *')) { const s = getComputedStyle(el); for (const c of [s.color, s.backgroundColor]) { if (!c || c === 'rgba(0, 0, 0, 0)' || c === 'transparent') continue; cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; tot++; if (targets.some(t => Math.abs(t[0] - d[0]) <= 8 && Math.abs(t[1] - d[1]) <= 8 && Math.abs(t[2] - d[2]) <= 8)) hit++; } } A.push({ pattern: 'ST-01', evidence: { defaultTokenRatio: tot ? +(hit / tot).toFixed(2) : 0, note: 'ADVISORY only; never a gate (O2)' } }); } catch {}
  return { findings: F, advisory: A, meta: { vw, vh, overflowX, pageHeight: doc.scrollHeight, viewportHeights: ratio, topStack: Math.round(topStack), bottomStack: Math.round(botStack), lang: doc.lang } };
};

for (const [width, height] of VPS) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) consoleMsgs.push(`[${width}] ${m.text().slice(0, 200)}`); });
  page.on('response', r => { if (r.status() >= 400) { const u = r.url(); const same = new URL(u).host === new URL(URL_).host; const tile = /tile|tiles|basemaps|mapbox|maptiler|openstreetmap|arcgis/i.test(u); net4xx.push({ url: u, status: r.status(), width }); add('SP-17', same ? 'S1' : 'S2', width, u, { status: r.status(), sameSite: same, tile }, same ? 'fix asset path' : 'third-party/tile: degrade silently (MP-06)'); } });
  const navigation = await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 30000 });
  if (navigation && !navigation.ok()) throw new Error('Audit navigation returned HTTP ' + navigation.status());
  if (STRESS) await page.evaluate(() => { const S = ' Donaudampfschifffahrtsgesellschaftskapitän สถานีตรวจวัดระดับน้ำลุ่มน้ำเจ้าพระยาตอนล่างบริเวณปากคลองประปา 智慧城市数据平台综合监测预警系统'; document.querySelectorAll('h1,h2,h3,p,button,a,td,li,span').forEach(el => { if (!el.children.length && el.textContent.trim()) el.textContent += S; }); });
  for (const s of OPEN) await page.locator(s).first().click({ timeout: 3000 });
  if (OPEN.length) await page.waitForTimeout(700);
  let lastH = -1, stableH = 0;
  for (let i = 0; i < 60; i++) {
    const h = await page.evaluate(() => document.documentElement.scrollHeight).catch(() => lastH);
    if (h === lastH) { if (++stableH >= 4) break; } else { stableH = 0; }
    lastH = h; await page.waitForTimeout(120);
  }
  let r = await page.evaluate(PAGE_FN, { map: MAP, stress: STRESS });
  { const h = await page.evaluate(() => document.documentElement.scrollHeight).catch(() => lastH);
    if (h !== lastH) { await page.waitForTimeout(350); r = await page.evaluate(PAGE_FN, { map: MAP, stress: STRESS }); } }
  // A16: CDP rendered platform fonts (§18.9)
  try {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument', { depth: 1 });
    const sampleSels = ['body', 'h1', 'h2', '[lang="th"]'];
    const rendered = {};
    for (const q of sampleSels) {
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: q }).catch(() => ({ nodeId: 0 }));
      if (nodeId) {
        const { fonts: pf } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId }).catch(() => ({ fonts: [] }));
        if (pf?.length) rendered[q] = pf.map(x => `${x.familyName}(${x.glyphCount})`);
      }
    }
    if (Object.keys(rendered).length) adv('RENDERED-FONTS', width, rendered);
    await cdp.detach().catch(() => {});
  } catch {}
  { try {
    const before = await page.evaluate(() => ({ y: scrollY, sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight }));
    await page.mouse.move(Math.round(width / 2), Math.round(height / 2));
    await page.mouse.wheel(0, 600); await page.waitForTimeout(400);
    const after = await page.evaluate(() => scrollY);
    await page.evaluate(() => scrollTo(0, 0));
    if ((before.sh - before.ch) > 20 && (after - before.y) < 50) add('SP-14', 'S0', width, 'html', { readerPath: true, scrollablePx: Math.round(before.sh - before.ch), wheelMovedPx: Math.round(after - before.y) }, 'reader cannot scroll page');
  } catch {} }
  for (const f of r.findings) add(f.pattern, f.severity, width, f.selector, f.evidence, f.fix);
  for (const a of r.advisory) adv(a.pattern, width, a.evidence);
  if (SHOTS) { await page.screenshot({ path: path.join(outDir, `first-${width}.png`) }); await page.screenshot({ path: path.join(outDir, `full-${width}.png`), fullPage: true }); }
  await page.close();
}
await browser.close();
// A17: Load slop-allowlist.json; suppress unexpired S2/S3/ADVISORY (and waived S1); re-open expired waivers as S1
const suppressed = [];
if (fs.existsSync(ALLOWLIST_ARG)) {
  try {
    const raw = JSON.parse(fs.readFileSync(ALLOWLIST_ARG, 'utf8'));
    const entries = Array.isArray(raw) ? raw : (Array.isArray(raw?.entries) ? raw.entries : []);
    const today = new Date().toISOString().slice(0, 10);
    for (const entry of entries) {
      if (entry.expires && entry.expires < today) {
        findings.push({ pattern: entry.pattern || 'WAIVER', severity: 'S1', viewport: 'allowlist', selector: entry.selector || '*', evidence: { expired: entry.expires, reason: entry.reason }, lane: 'S', fix: 'Waiver expired — fix defect or renew in STYLE.md + slop-allowlist.json' });
      }
    }
    const activeEntries = entries.filter(e => !e.expires || e.expires >= today);
    const matchesEntry = (f, e) => (!e.pattern || e.pattern === f.pattern) && (!e.selector || e.selector === '*' || (f.selector || '').includes(e.selector));
    for (let i = findings.length - 1; i >= 0; i--) {
      const f = findings[i];
      if (f.severity === 'S0') continue;
      const hit = activeEntries.find(e => matchesEntry(f, e) && (f.severity !== 'S1' || (e.owner && e.reason && e.styleAnchor && e.expires)));
      if (hit) { suppressed.push({ ...f, waiver: hit }); findings.splice(i, 1); }
    }
  } catch (e) { console.error('ALLOWLIST PARSE ERROR:', e.message); }
}
const packet = { url: URL_, widths: VPS, langs: 'run per locale URL (O21)', findings, suppressed, advisory, net4xx, console: consoleMsgs, meta: { map: MAP, wide: WIDE, stress: STRESS, open: OPEN, version: '2026.12-non.3', edition: 'Dr Non Arkara', repo: 'globalmonitor-asiawatch' } };
fs.writeFileSync(path.join(outDir, 'findings.json'), JSON.stringify(packet, null, 2));
const s0 = findings.filter(f => f.severity === 'S0').length, s1 = findings.filter(f => f.severity === 'S1').length;
for (const f of findings) console.log(`${f.severity} ${f.pattern} @${f.viewport} ${f.selector} ${JSON.stringify(f.evidence)}`);
for (const a of advisory) console.log(`ADVISORY ${a.pattern} @${a.viewport} ${JSON.stringify(a.evidence)}`);
console.log(`SUMMARY S0=${s0} S1=${s1} advisory=${advisory.length} out=${outDir}`);
process.exit(s0 ? 2 : s1 ? 1 : 0);
