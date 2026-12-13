import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile, appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const repo = 'Nonarkara/globalmonitor';
const project = 'asiawatch';
const site = 'https://asia.nonarkara.org';
const marker = 'release-identity.json';
const beforeFile = '.asiawatch-release-before.json';
const snapshots = new Set([
    'data/ais/ais-snapshot.json', 'data/ais/manifest.json', 'data/flights/opensky-snapshot.geojson',
]);

export function assertRevision({ repository, ref, sha, checkedOut, main, config }) {
    assert.equal(repository, repo);
    assert.equal(ref, 'refs/heads/main');
    assert.match(sha, /^[a-f0-9]{40}$/);
    assert.equal(checkedOut, sha);
    assert.equal(main, sha, 'main moved; discard this candidate');
    assert.match(config, /^name\s*=\s*"asiawatch"\s*$/m);
    assert.match(config, /^pages_build_output_dir\s*=\s*"dist"\s*$/m);
}

export function refreshDisposition({ before, active, candidate }) {
    assert.deepEqual(active, before, 'active deployment changed during refresh; discard candidate');
    assert.equal(active.project, project);
    assert.equal(candidate.project, project);
    assert.equal(active.sha, candidate.sha, 'refresh cannot publish a different revision');
    assert.equal(active.app, candidate.app, 'refresh changed app bytes');
    return active.snapshots === candidate.snapshots ? 'unchanged' : 'publish';
}

export async function fingerprint(root) {
    const app = createHash('sha256'), data = createHash('sha256');
    const found = new Set();
    const walk = async (folder = '') => {
        const items = await readdir(join(root, folder), { withFileTypes: true });
        for (const item of items.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
            const name = folder ? folder + '/' + item.name : item.name;
            if (item.isDirectory()) { await walk(name); continue; }
            assert.ok(item.isFile(), 'release artifacts must be regular files');
            if (name === marker) continue;
            const snapshot = snapshots.has(name);
            found.add(name);
            const content = await readFile(join(root, name));
            (snapshot ? data : app).update(JSON.stringify([name, createHash('sha256').update(content).digest('hex')]));
        }
    };
    await walk();
    for (const required of ['index.html', ...snapshots]) assert.ok(found.has(required), 'artifact missing ' + required);
    return { app: app.digest('hex'), snapshots: data.digest('hex') };
}

async function getActive() {
    const response = await fetch(site + '/' + marker + '?check=' + Date.now(), {
        cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(12000),
    });
    assert.ok(response.ok, 'could not establish active AsiaWatch identity');
    const json = await response.json();
    assert.equal(json.project, project);
    assert.match(json.sha, /^[a-f0-9]{40}$/);
    assert.match(json.app, /^[a-f0-9]{64}$/);
    assert.match(json.snapshots, /^[a-f0-9]{64}$/);
    assert.match(json.run, /^\d+\.\d+$/);
    return json;
}

async function main(command) {
    if (command === 'dispatch' || command === 'dispatch-refresh') {
        const workflow = command === 'dispatch' ? 'cloudflare-pages.yml' : 'refresh-ais-snapshot.yml';
        execFileSync('gh', ['workflow', 'run', workflow, '--repo', repo, '--ref', 'main'], { stdio: 'inherit' });
        return;
    }
    const env = process.env;
    const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
    const config = await readFile('wrangler.toml', 'utf8');
    function check() {
        assertRevision({
            repository: env.GITHUB_REPOSITORY, ref: env.GITHUB_REF, sha: env.GITHUB_SHA,
            checkedOut: git('rev-parse', 'HEAD'),
            main: git('ls-remote', '--exit-code', 'origin', 'refs/heads/main').split(/\s+/)[0],
            config,
        });
    }
    check();
    if (command === 'begin') {
        const active = await getActive();
        assert.equal(active.sha, env.GITHUB_SHA, 'publish guarded main before refreshing data');
        await writeFile(beforeFile, JSON.stringify(active));
        return;
    }
    assert.equal(command, 'verify');
    const candidate = {
        project, sha: env.GITHUB_SHA, run: env.GITHUB_RUN_ID + '.' + env.GITHUB_RUN_ATTEMPT,
        ...await fingerprint('dist'),
    };
    const result = env.REFRESH_ONLY === 'true'
        ? refreshDisposition({ before: JSON.parse(await readFile(beforeFile, 'utf8')), active: await getActive(), candidate })
        : 'publish';
    check();
    console.log(JSON.stringify({ decision: result, ...candidate }));
    if (result === 'publish') await writeFile(join('dist', marker), JSON.stringify(candidate) + '\n');
    await appendFile(env.GITHUB_OUTPUT, 'publish=' + (result === 'publish') + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    await main(process.argv[2]);
}
