import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = process.cwd();

function walk(dir, exts) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walk(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

const errors = [];

// 1. Validate TypeScript types cleanly across src + tests
const tscBin = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
const tscRes = fs.existsSync(tscBin)
  ? spawnSync(process.execPath, [tscBin, '--noEmit'], { cwd: ROOT, encoding: 'utf8' })
  : spawnSync('npx tsc --noEmit', { cwd: ROOT, shell: true, encoding: 'utf8' });
if (tscRes.status !== 0) {
  errors.push(`TypeScript failed:\n${tscRes.stdout}\n${tscRes.stderr}`);
}

// 2. Security, privacy, and repo-hygiene static rules
const srcFiles = walk(path.join(ROOT, 'src'), ['.ts', '.tsx']);
const publicFiles = walk(path.join(ROOT, 'public'), ['.html', '.json', '.webmanifest', '.js', '.txt', '.xml']);

for (const file of [...srcFiles, ...publicFiles]) {
  const rel = path.relative(ROOT, file);
  const text = fs.readFileSync(file, 'utf8');

  if (/\beval\s*\(/.test(text) || /new Function\s*\(/.test(text)) {
    errors.push(`${rel}: disallowed dynamic code evaluation (eval / new Function)`);
  }
  if (/dangerouslySetInnerHTML/.test(text)) {
    errors.push(`${rel}: disallowed dangerouslySetInnerHTML`);
  }
  if (/C:\\Users\\(Test|Developer)/i.test(text) || /C:\/Users\/(Test|Developer)/i.test(text)) {
    errors.push(`${rel}: contains local Windows developer account path`);
  }
  if (/framely-studio\/framely/i.test(text)) {
    errors.push(`${rel}: contains stale repository URL framely-studio/framely`);
  }
}

// 3. Donation & canonical repository invariants in centralized config
const supportText = fs.readFileSync(path.join(ROOT, 'src', 'config', 'support.ts'), 'utf8');
assert(supportText.includes('https://buymeacoffee.com/framely'), 'Buy Me a Coffee URL drifted');
assert(supportText.includes('rhythmsanghi06@pingpay'), 'UPI ID drifted');
assert(supportText.includes('RHYTHM SANGHI'), 'UPI payee name drifted');
assert(supportText.includes('https://github.com/Rhythm-Sanghi/Framely'), 'GitHub repository URL drifted');

// 4. JSON manifest syntax verification
for (const manifestRel of ['public/manifest.webmanifest', 'extension/manifest.json']) {
  const raw = fs.readFileSync(path.join(ROOT, manifestRel), 'utf8');
  try {
    JSON.parse(raw);
  } catch (err) {
    errors.push(`${manifestRel}: invalid JSON (${err.message})`);
  }
}

if (errors.length > 0) {
  console.error('Lint check failed:\n- ' + errors.join('\n- '));
  process.exit(1);
}

console.log(`Lint check passed (${srcFiles.length} source files + manifests verified).`);
