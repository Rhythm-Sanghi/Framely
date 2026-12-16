import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = resolve(import.meta.dirname, '..');
const unitDir = join(ROOT, 'tests', 'unit');
const files = readdirSync(unitDir)
  .filter((name) => name.endsWith('.test.ts'))
  .sort()
  .map((name) => join('tests', 'unit', name));

if (files.length === 0) {
  console.error('No unit test files found in tests/unit.');
  process.exit(1);
}

console.log(`Discovered ${files.length} unit test file(s): ${files.map((f) => f.replace(/\\/g, '/')).join(', ')}`);

const res = spawnSync(process.execPath, ['--import', './scripts/ts-loader.mjs', '--test', ...files], {
  cwd: ROOT,
  stdio: 'inherit',
});

process.exit(res.status ?? 1);
