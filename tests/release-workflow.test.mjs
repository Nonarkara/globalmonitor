import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assertRevision, refreshDisposition, fingerprint } from '../scripts/pages-release.mjs';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const workflow = readFileSync(new URL('../.github/workflows/cloudflare-pages.yml', import.meta.url), 'utf8');
const scheduled = readFileSync(new URL('../.github/workflows/refresh-ais-snapshot.yml', import.meta.url), 'utf8');
const manual = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).scripts;
const uploadGate = (source) => {
    const [before, upload, rest] = source.split('uses: cloudflare/wrangler-action@v3');
    if (upload === undefined || rest !== undefined) return false;
    const commands = [...before.matchAll(/^\s*(?:- )?run: (.+)$/gm)].map(([, command]) => command);
    return !/continue-on-error|always\(\)/.test(source)
        && /if: github\.ref == 'refs\/heads\/main'/.test(before)
        && /group: asiawatch-production\s+cancel-in-progress: false/.test(before)
        && /id: artifact/.test(before)
        && /if: steps\.artifact\.outputs\.publish == 'true'/.test(before)
        && /wranglerVersion: "4\.170\.0"/.test(upload)
        && /pages deploy dist --project-name=asiawatch --branch=main/.test(upload)
        && commands.join('\n') === [
            'npm ci',
            'npx --no-install playwright install --with-deps chromium',
            'npm test',
            'npm run lint',
            'node scripts/pages-release.mjs begin',
            'npm run refresh:ais',
            'npm run refresh:flights',
            'npm run build',
            'npm audit --audit-level=moderate',
            'node scripts/pages-release.mjs verify',
        ].join('\n');
};

test('AsiaWatch upload is restricted to main and follows all locked release gates', () => {
    assert.equal(uploadGate(workflow), true);
    assert.equal(uploadGate(workflow.replace('npm ci', 'npm ci || npm install')), false);
    assert.equal(uploadGate(workflow.replace('      - run: npm test\n', '')), false);
    assert.equal(uploadGate(workflow.replace('npm run build', 'npx vite build')), false);
    assert.equal(uploadGate(workflow.replace('      - run: npm audit --audit-level=moderate\n', '')), false);
    assert.equal(uploadGate(workflow.replace('project-name=asiawatch', 'project-name=globalmonitor')), false);
});

test('schedule and manual aliases can only enter the verified publisher', () => {
    const scheduleGate = (source) => /uses: \.\/\.github\/workflows\/cloudflare-pages\.yml\s+with:\s+refresh: true/.test(source)
        && !/^\s*(?:steps|run):|wrangler-action|pages deploy/m.test(source);
    assert.equal(scheduleGate(scheduled), true);
    assert.equal(scheduleGate(scheduled + '\n      run: wrangler pages deploy dist'), false);
    for (const [name, verb] of [['deploy:pages', 'dispatch'], ['deploy:pages:ais', 'dispatch-refresh']]) {
        assert.equal(manual[name], 'node scripts/pages-release.mjs ' + verb);
    }
    assert.equal(Object.entries(manual).some(([key, value]) => key.startsWith('deploy:') && /wrangler|commit-dirty/.test(value)), false);
});

test('a code deploy refreshes aircraft too, and only a refresh run is strict about it', () => {
    const step = workflow.split('- name: Refresh OpenSky safety snapshot')[1].split('- run:')[0];
    assert.doesNotMatch(step, /^\s*if:/m);
    assert.match(step, /STRICT_FLIGHT_SNAPSHOT: \$\{\{ inputs\.refresh && '1' \|\| '0' \}\}/);
});

test('when OpenSky is down a code deploy keeps the newer live aircraft, never an older copy', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'asiawatch-flights-'));
    const file = join(dir, 'flights.geojson');
    const snapshot = (collectedAt) => JSON.stringify({ features: [{}], meta: { collectedAt } });
    const run = async (liveAt) => {
        await writeFile(file, snapshot('2026-10-19T00:00:00Z'));
        const stub = `globalThis.fetch = async (url) => { if (!String(url).includes('asia.nonarkara.org')) throw new Error('down'); return new Response(${JSON.stringify(snapshot(liveAt))}); };`;
        execFileSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(stub),
            fileURLToPath(new URL('../scripts/refresh-flight-snapshot.mjs', import.meta.url))],
        { env: { ...process.env, FLIGHT_SNAPSHOT_PATH: file, STRICT_FLIGHT_SNAPSHOT: '0', OPENSKY_CLIENT_ID: '' } });
        return JSON.parse(readFileSync(file, 'utf8')).meta.collectedAt;
    };
    try {
        assert.equal(await run('2026-12-26T00:00:00Z'), '2026-12-26T00:00:00Z');
        assert.equal(await run('2026-01-01T00:00:00Z'), '2026-10-19T00:00:00Z');
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});

test('revision guard rejects an old queued SHA, other projects, and unapproved branches', () => {
    const sha = 'a'.repeat(40);
    const release = { sha, checkedOut: sha, main: sha, repository: 'Nonarkara/globalmonitor',
        ref: 'refs/heads/main', config: 'name = "asiawatch"\npages_build_output_dir = "dist"\n' };
    assert.doesNotThrow(() => assertRevision(release));
    for (const invalid of [{ main: 'b'.repeat(40) }, { checkedOut: 'b'.repeat(40) },
        { repository: 'Nonarkara/globalmonitor-v3' }, { ref: 'refs/heads/classic' }, { config: 'name = "globalmonitor"' }]) {
        assert.throws(() => assertRevision({ ...release, ...invalid }));
    }
});

test('refresh changes only snapshot bytes and cannot replace a rollback seen during collection', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'asiawatch-release-'));
    try {
        for (const name of ['data/ais', 'data/flights']) await mkdir(join(dir, name), { recursive: true });
        for (const name of ['index.html', 'data/ais/ais-snapshot.json', 'data/ais/manifest.json']) await writeFile(join(dir, name), 'old');
        await assert.rejects(fingerprint(dir), /missing/);
        await writeFile(join(dir, 'data/flights/opensky-snapshot.geojson'), 'old');
        const before = { project: 'asiawatch', sha: 'a', run: '1.1', ...await fingerprint(dir) };
        assert.equal(refreshDisposition({ before, active: before, candidate: before }), 'unchanged');
        await writeFile(join(dir, 'data/ais/ais-snapshot.json'), 'fictional refreshed data');
        const candidate = { ...before, run: '2.1', ...await fingerprint(dir) };
        assert.equal(refreshDisposition({ before, active: before, candidate }), 'publish');
        assert.throws(() => refreshDisposition({ before, active: { ...before, run: '0.1' }, candidate }), /active deployment changed/);
        assert.throws(() => refreshDisposition({ before, active: before, candidate: { ...candidate, sha: 'b' } }), /different revision/);
        await writeFile(join(dir, 'index.html'), 'wrong app');
        const invalid = { ...candidate, ...await fingerprint(dir) };
        assert.throws(() => refreshDisposition({ before, active: before, candidate: invalid }), /app bytes/);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});
