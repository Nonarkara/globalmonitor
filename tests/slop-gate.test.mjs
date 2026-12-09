import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VENDOR_SCRIPT = path.join(ROOT, 'tools/vendor-slop-check.mjs');
const CHECKER_SCRIPT = path.join(ROOT, 'tools/slop-check.mjs');
const FIXTURE_PATH = path.join(ROOT, 'tools/__fixtures__/slop-fixture.html');

const runChecker = async (url, args = []) => {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [CHECKER_SCRIPT, url, ...args], {
      cwd: ROOT,
      timeout: 60000,
    });
    return { code: 0, stdout, stderr };
  } catch (err) {
    return { code: err.code ?? 1, stdout: err.stdout || '', stderr: err.stderr || '' };
  }
};

test('vendored slop-check matches SLOP-FIELD-GUIDE.md with zero drift', async () => {
  const { stdout } = await execFileAsync(process.execPath, [VENDOR_SCRIPT, '--check'], { cwd: ROOT });
  assert.match(stdout, /VENDOR OK/);
});

test('map gate counts the exposed canvas, not a panel inside the map container', async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1">
      <style>body{margin:0} #map{position:relative;height:100vh}
      canvas{display:block;width:100%;height:100%;background:#f7f5ef}
      aside{position:absolute;inset:0 0 0 20%;background:white}</style>
      <main><div id="map"><canvas></canvas>${req.url === '/covered' ? '<aside>Covering panel</aside>' : ''}</div></main>`);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'map-occlusion-'));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const results = await Promise.all(['/covered', '/clear'].map(async (route) => {
      const out = path.join(tmpDir, route.slice(1));
      await runChecker(base + route, ['--map', '--out', out]);
      return JSON.parse(fs.readFileSync(path.join(out, 'findings.json'), 'utf8'));
    }));
    assert.ok(results[0].findings.some(f => f.pattern === 'MP-01' && f.evidence.firstScreenPct < 30));
    assert.ok(!results[1].findings.some(f => f.pattern === 'MP-01'));
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Appendix B planted-defect fixture proves every core detector fires red (including A8, A14, A17)', async () => {
  const html = fs.readFileSync(FIXTURE_PATH, 'utf8');
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slop-gate-'));
  const expiredAllowlist = path.join(tmpDir, 'expired-allowlist.json');
  fs.writeFileSync(
    expiredAllowlist,
    JSON.stringify([
      {
        pattern: 'LG-01',
        selector: 'img.logo',
        reason: 'Expired test waiver',
        owner: 'Test',
        styleAnchor: 'STYLE.md',
        expires: '2020-01-01',
      },
    ]),
  );

  try {
    const res = await runChecker(`http://127.0.0.1:${port}/slop-fixture.html`, [
      '--out',
      tmpDir,
      `--allowlist=${expiredAllowlist}`,
    ]);
    assert.equal(res.code, 2, 'S0 planted defects must exit 2');

    const packet = JSON.parse(fs.readFileSync(path.join(tmpDir, 'findings.json'), 'utf8'));
    const hasFinding = (pattern, severity) =>
      packet.findings.some((f) => f.pattern === pattern && (!severity || f.severity === severity));
    const hasAdvisory = (pattern) => packet.advisory.some((a) => a.pattern === pattern);

    assert.ok(hasFinding('SP-01', 'S0'), 'must detect horizontal overflow (SP-01 S0)');
    assert.ok(hasFinding('LG-01', 'S1'), 'must detect boxed logo (LG-01 S1)');
    assert.ok(hasFinding('TH-02', 'S1'), 'must detect cramped Thai line-height (TH-02 S1)');
    assert.ok(hasFinding('AX-02', 'S1'), 'A8 fix: must detect 16px button without hit extension (AX-02 S1)');
    assert.ok(hasFinding('FM-01', 'S1'), 'must detect 12px mobile input zoom (FM-01 S1)');
    assert.ok(hasFinding('MSH-03', 'S1'), 'must detect 60vh void (MSH-03 S1)');
    assert.ok(hasFinding('SP-03', 'S1'), 'must detect duplicate sections (SP-03 S1)');
    assert.ok(hasFinding('MO-07', 'S1'), 'must detect missing prefers-reduced-motion (MO-07 S1)');
    assert.ok(hasAdvisory('ST-05'), 'A14 fix: must emit ST-05 advisory for banned Inter font');
    assert.ok(
      packet.findings.some((f) => f.viewport === 'allowlist' && f.pattern === 'LG-01' && f.severity === 'S1'),
      'A17 fix: expired waiver must re-open as S1',
    );
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
