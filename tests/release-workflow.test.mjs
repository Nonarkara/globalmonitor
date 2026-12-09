import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(new URL('../.github/workflows/cloudflare-pages.yml', import.meta.url), 'utf8');
const uploadGate = (source) => {
    const [before, upload, rest] = source.split('uses: cloudflare/wrangler-action@v3');
    if (upload === undefined || rest !== undefined) return false;
    const commands = [...before.matchAll(/^\s*- run: (.+)$/gm)].map(([, command]) => command);
    return !/continue-on-error|refresh:(flights|ais)/.test(source)
        && /if: github\.ref == 'refs\/heads\/main'/.test(before)
        && /pages deploy dist --project-name=asiawatch --branch=main/.test(upload)
        && commands.join('\n') === [
            'npm ci',
            'npx --no-install playwright install --with-deps chromium',
            'npm test',
            'npm run lint',
            'npm run build',
            'npm audit --audit-level=moderate',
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
