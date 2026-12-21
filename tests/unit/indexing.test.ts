import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import config from '../../vite.config.ts';

// Use the real HTML transform and final Cloudflare header writer, including static pages.
const plugin = config.plugins.find(p => p?.name === 'enforce-preview-noindex-and-canonical');
const apex = 'https://framely.works';
const main = { WORKERS_CI_BRANCH: 'main', VITE_SITE_URL: apex };
const markdown = '[https://framely.works](https://framely.works)';
const cases = [
  ['local defaults', {}, false],
  ['main', main, false],
  ['Pages main', { CF_PAGES_BRANCH: 'main', CF_PAGES_URL: apex + '/' }, false],
  ['pull request', { ...main, WORKERS_CI_BRANCH: 'refs/pull/6/merge' }, true],
  ['release branch', { ...main, WORKERS_CI_BRANCH: 'release/candidate' }, true],
  ['Pages preview', { CF_PAGES_BRANCH: 'staging' }, true],
  ['explicit preview', { ...main, PREVIEW_NOINDEX: '1' }, true],
  ['Workers URL', { VITE_SITE_URL: 'https://preview.example.workers.dev' }, true],
  ['custom staging URL', { VITE_SITE_URL: 'https://staging.framely.works' }, true],
  ['Pages URL overrides fallback', { ...main, CF_PAGES_URL: 'https://example.pages.dev' }, true],
  ['malformed unknown build', { VITE_SITE_URL: markdown }, true],
  ['malformed preview', { WORKERS_CI_BRANCH: 'feature', VITE_SITE_URL: markdown }, true],
  ['malformed Workers main', { ...main, VITE_SITE_URL: markdown }, 'abort'],
  ['malformed Pages main', { CF_PAGES_BRANCH: 'main', CF_PAGES_URL: 'bad url' }, 'abort'],
] as const;

for (const [name, env, expected] of cases) {
  test('indexing policy · ' + name, () => {
    const keys = ['PREVIEW_NOINDEX', 'WORKERS_CI_BRANCH', 'CF_PAGES_BRANCH', 'CF_PAGES_URL', 'VITE_SITE_URL'];
    const previous = keys.map(k => process.env[k]);
    const dir = mkdtempSync(join(tmpdir(), 'framely-indexing-'));
    try {
      for (const k of keys) delete process.env[k];
      Object.assign(process.env, env);
      plugin.configResolved({ build: { outDir: dir } });
      const transform = () => plugin.transformIndexHtml(readFileSync('index.html', 'utf8'));
      if (expected === 'abort') {
        assert.throws(transform, /Invalid site URL on main/);
        return;
      }
      const home = transform();
      assert.equal(home.includes('noindex, nofollow'), expected);
      assert.ok(home.includes('href="' + apex + '/"'));
      mkdirSync(join(dir, 'for-creators'));
      for (const file of ['_headers', 'for-creators/index.html', '404.html']) {
        copyFileSync(join('public', file), join(dir, file));
      }
      plugin.closeBundle();
      const read = (file: string) => readFileSync(join(dir, file), 'utf8');
      assert.equal(/^\/\*\r?\n  X-Robots-Tag: noindex, nofollow/m.test(read('_headers')), expected);
      assert.equal(read('for-creators/index.html').includes('noindex, nofollow'), expected);
      assert.ok(read('for-creators/index.html').includes('href="' + apex + '/for-creators/"'));
      assert.match(read('404.html'), /name="robots" content="noindex/);
    } finally {
      keys.forEach((k, i) => {
        if (previous[i] === undefined) delete process.env[k];
        else process.env[k] = previous[i];
      });
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
