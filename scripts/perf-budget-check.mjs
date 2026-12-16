import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const DIST_DIR = path.resolve(import.meta.dirname, '..', 'dist');
assert.ok(fs.existsSync(DIST_DIR), 'dist/ must exist before running perf-budget-check.mjs (run npm run build first).');

const indexHtml = fs.readFileSync(path.join(DIST_DIR, 'index.html'), 'utf8');
const swJs = fs.readFileSync(path.join(DIST_DIR, 'sw.js'), 'utf8');

// 1. Entry script & CSS size budgets (comparable to v2.1.1 523,937 B raw / 157,600 B gz)
const scriptSrcs = [...indexHtml.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]);
const cssHrefs = [...indexHtml.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map((m) => m[1]);
const modulePreloads = [...indexHtml.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+)"/g)].map((m) => m[1]);

assert.equal(scriptSrcs.length, 1, 'Homepage should load a single entry script without chunk waterfalls');
assert.equal(modulePreloads.length, 0, 'Homepage should not eagerly preload lazy Studio/AI modules');

let entryJsRaw = 0;
let entryJsGzip = 0;
let entryJsCode = '';
for (const rel of scriptSrcs) {
  const buf = fs.readFileSync(path.join(DIST_DIR, rel.replace(/^\//, '')));
  entryJsRaw += buf.byteLength;
  entryJsGzip += gzipSync(buf).byteLength;
  entryJsCode += buf.toString('utf8');
}

let entryCssRaw = 0;
let entryCssGzip = 0;
for (const rel of cssHrefs) {
  const buf = fs.readFileSync(path.join(DIST_DIR, rel.replace(/^\//, '')));
  entryCssRaw += buf.byteLength;
  entryCssGzip += gzipSync(buf).byteLength;
}

const indexHtmlGzip = gzipSync(Buffer.from(indexHtml, 'utf8')).byteLength;
const initialShellGzip = indexHtmlGzip + entryJsGzip + entryCssGzip;

// Meaningful budgets below v2.1.1 baseline (523,937 B raw / 157,600 B gz JS)
const MAX_ENTRY_JS_RAW = 495 * 1024;
const MAX_ENTRY_JS_GZIP = 155 * 1024;
const MAX_ENTRY_CSS_RAW = 105 * 1024;
const MAX_INITIAL_SHELL_GZIP = 175 * 1024;

assert.ok(
  entryJsRaw <= MAX_ENTRY_JS_RAW,
  `Main JS bundle raw size ${entryJsRaw} B exceeds budget ${MAX_ENTRY_JS_RAW} B`
);
assert.ok(
  entryJsGzip <= MAX_ENTRY_JS_GZIP,
  `Main JS bundle gzip size ${entryJsGzip} B exceeds budget ${MAX_ENTRY_JS_GZIP} B`
);
assert.ok(
  entryCssRaw <= MAX_ENTRY_CSS_RAW,
  `Main CSS bundle raw size ${entryCssRaw} B exceeds budget ${MAX_ENTRY_CSS_RAW} B`
);
assert.ok(
  initialShellGzip <= MAX_INITIAL_SHELL_GZIP,
  `Total initial shell gzip (HTML+JS+CSS) ${initialShellGzip} B exceeds budget ${MAX_INITIAL_SHELL_GZIP} B`
);

// Ensure optional AI runtimes and Studio workers stay excluded from initial entry HTML/JS
const FORBIDDEN_EAGER_AI = /whisperWorker|vision_bundle|tesseract-core|\/speech-runtime\/|\/vision-runtime\/|\/ocr-runtime\/|huggingface\.co|cdn\.jsdelivr\.net/i;
assert.ok(
  !FORBIDDEN_EAGER_AI.test(indexHtml) && !FORBIDDEN_EAGER_AI.test(entryJsCode),
  'Homepage HTML/entry JS must not contain eager AI worker/runtime or external model references'
);

// 2. Service Worker Core Precache budget & correctness checks
const coreMatch = swJs.match(/const CORE_PRECACHE_URLS\s*=\s*(\[[\s\S]*?\]);/);
assert.ok(coreMatch, 'sw.js must define CORE_PRECACHE_URLS');
const coreUrls = JSON.parse(coreMatch[1]);

assert.ok(coreUrls.includes('/'), 'CORE_PRECACHE_URLS must include /');
assert.ok(!coreUrls.some((u) => u.endsWith('/index.html')), 'CORE_PRECACHE_URLS must not include redirecting */index.html URLs');
assert.ok(
  !coreUrls.some((u) => /whisper|vision_bundle|EditorWorkspace|RecordingStudio|ExportModal|TimelineDock/i.test(u)),
  'CORE_PRECACHE_URLS must not eagerly precache Studio or AI chunks'
);
assert.ok(!swJs.includes('Date.now().toString(36)'), 'sw.js must use deterministic build hash instead of Date.now()');
assert.ok(!swJs.includes('cache.addAll('), 'sw.js must not use brittle all-or-nothing cache.addAll');
assert.ok(swJs.includes('CORE_ASSET_PATHS'), 'sw.js must protect CORE_ASSET_PATHS from eviction');

let precacheRaw = 0;
let precacheGzip = 0;
for (const urlPath of coreUrls) {
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\//, '');
  const full = path.join(DIST_DIR, rel);
  assert.ok(fs.existsSync(full), `Missing core precache file on disk: ${urlPath}`);
  const buf = fs.readFileSync(full);
  precacheRaw += buf.byteLength;
  precacheGzip += gzipSync(buf).byteLength;
}

const MAX_CORE_PRECACHE_GZIP = 350 * 1024;
assert.ok(
  precacheGzip <= MAX_CORE_PRECACHE_GZIP,
  `Core precache gzip ${precacheGzip} B exceeds 350 KB target (${MAX_CORE_PRECACHE_GZIP} B)`
);

console.log(
  `Perf budget check passed: entryJS=${entryJsRaw}B (${entryJsGzip}B gz), entryCSS=${entryCssRaw}B (${entryCssGzip}B gz), initialShell=${initialShellGzip}B gz, corePrecache=${coreUrls.length} entries / ${precacheRaw}B raw (${precacheGzip}B gz)`
);
