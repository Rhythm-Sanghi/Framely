import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { gzipSync } from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const require = createRequire(import.meta.url);
const pkg = JSON.parse(readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf8')) as {
  version: string;
};

// Ship the exact runtime installed with Transformers. Compress the binary so
// the larger Asyncify build fits Cloudflare Pages' 25 MiB asset limit.
const requireFromTransformers = createRequire(require.resolve('@huggingface/transformers'));
const ortDist = dirname(requireFromTransformers.resolve('onnxruntime-web'));
const { version: ortVersion } = JSON.parse(readFileSync(resolve(ortDist, '../package.json'), 'utf8')) as { version: string };
const speechRuntimePath = `speech-runtime/${ortVersion}/`;

// Self-host exact MediaPipe & Tesseract executable runtimes matching lockfile dependencies
const mpPkgDir = dirname(require.resolve('@mediapipe/tasks-vision'));
const { version: mpVersion } = JSON.parse(readFileSync(resolve(mpPkgDir, 'package.json'), 'utf8')) as { version: string };
const visionRuntimePath = `vision-runtime/${mpVersion}/`;

const ocrPkgDir = resolve(dirname(require.resolve('tesseract.js')), '..');
const { version: ocrVersion } = JSON.parse(readFileSync(resolve(ocrPkgDir, 'package.json'), 'utf8')) as { version: string };
const ocrCoreDir = dirname(require.resolve('tesseract.js-core'));
const ocrRuntimePath = `ocr-runtime/${ocrVersion}/`;

function contentTypeForRuntimeAsset(fileName: string): string {
  const ext = extname(fileName).toLowerCase();
  if (ext === '.js' || ext === '.mjs') return 'text/javascript; charset=utf-8';
  if (ext === '.wasm') return 'application/wasm';
  if (ext === '.txt') return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

function serveAiRuntimes(): Plugin {
  const assets = new Map<string, { contents: Buffer; mime: string }>();
  const CLOUDFLARE_LIMIT = 25 * 1024 * 1024;

  // 1. Whisper ONNX runtime (gzipped WASM)
  for (const suffix of ['', '.asyncify']) {
    const stem = `ort-wasm-simd-threaded${suffix}`;
    const factory = readFileSync(resolve(ortDist, `${stem}.mjs`));
    const binary = gzipSync(readFileSync(resolve(ortDist, `${stem}.wasm`)));
    if (binary.byteLength >= CLOUDFLARE_LIMIT) {
      throw new Error(`Whisper runtime exceeds the static host asset limit: ${stem}`);
    }
    assets.set(`${speechRuntimePath}${stem}.mjs`, { contents: factory, mime: 'text/javascript; charset=utf-8' });
    assets.set(`${speechRuntimePath}${stem}.wasm.bin`, { contents: binary, mime: 'application/octet-stream' });
  }

  // 2. MediaPipe Tasks Vision WASM runtime + Apache-2.0 NOTICE/LICENSE
  const mpWasmDir = resolve(mpPkgDir, 'wasm');
  for (const name of readdirSync(mpWasmDir)) {
    if (!/\.(js|wasm)$/i.test(name)) continue;
    const buf = readFileSync(resolve(mpWasmDir, name));
    if (buf.byteLength >= CLOUDFLARE_LIMIT) {
      throw new Error(`MediaPipe runtime exceeds static host asset limit: ${name}`);
    }
    assets.set(`${visionRuntimePath}wasm/${name}`, {
      contents: buf,
      mime: contentTypeForRuntimeAsset(name),
    });
  }
  assets.set(`${visionRuntimePath}LICENSE.txt`, {
    contents: readFileSync(resolve(mpPkgDir, 'LICENSE')),
    mime: 'text/plain; charset=utf-8',
  });

  // 3. Tesseract.js Worker + tesseract.js-core WASM runtimes + LICENSE notices
  assets.set(`${ocrRuntimePath}worker.min.js`, {
    contents: readFileSync(resolve(ocrPkgDir, 'dist', 'worker.min.js')),
    mime: 'text/javascript; charset=utf-8',
  });
  assets.set(`${ocrRuntimePath}worker.min.js.LICENSE.txt`, {
    contents: readFileSync(resolve(ocrPkgDir, 'dist', 'worker.min.js.LICENSE.txt')),
    mime: 'text/plain; charset=utf-8',
  });
  assets.set(`${ocrRuntimePath}LICENSE.txt`, {
    contents: readFileSync(resolve(ocrCoreDir, 'LICENSE')),
    mime: 'text/plain; charset=utf-8',
  });
  for (const name of readdirSync(ocrCoreDir)) {
    if (!/^tesseract-core.*\.(js|wasm)$/i.test(name)) continue;
    const buf = readFileSync(resolve(ocrCoreDir, name));
    if (buf.byteLength >= CLOUDFLARE_LIMIT) {
      throw new Error(`Tesseract core asset exceeds static host asset limit: ${name}`);
    }
    assets.set(`${ocrRuntimePath}core/${name}`, {
      contents: buf,
      mime: contentTypeForRuntimeAsset(name),
    });
  }

  return {
    name: 'serve-ai-runtimes',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = req.url?.split('?')[0]?.slice(1) ?? '';
        const asset = assets.get(name);
        if (!asset) return next();
        res.setHeader('Content-Type', asset.mime);
        res.setHeader('Content-Length', asset.contents.byteLength);
        res.end(asset.contents);
      });
    },
    generateBundle() {
      for (const [fileName, { contents }] of assets) {
        this.emitFile({ type: 'asset', fileName, source: contents });
      }
    },
  };
}

/**
 * Skip unused oversized binaries emitted by dependencies. The app loads the
 * versioned speech runtime above instead.
 */
function stripOversizedWasmForCloudflarePages(): Plugin {
  return {
    name: 'strip-oversized-wasm',
    generateBundle(_options, bundle) {
      for (const [fileName, asset] of Object.entries(bundle)) {
        if (fileName.endsWith('.wasm') && asset.type === 'asset' &&
          asset.source instanceof Uint8Array && asset.source.byteLength > 20 * 1024 * 1024) {
          delete bundle[fileName];
        }
      }
    },
  };
}

/**
 * Generates an offline-first Service Worker (`dist/sw.js`) with a lean core shell precache,
 * canonical route normalization, bounded runtime caching, and safe update lifecycle.
 */
function generateOfflineServiceWorker(): Plugin {
  return {
    name: 'generate-offline-sw',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const indexAsset = bundle['index.html'];
      const indexHtml =
        indexAsset && indexAsset.type === 'asset'
          ? typeof indexAsset.source === 'string'
            ? indexAsset.source
            : Buffer.from(indexAsset.source).toString('utf8')
          : '';

      const corePrecacheUrls = new Set<string>([
        '/',
        '/404.html',
        '/manifest.webmanifest',
        '/icon.svg',
        '/favicon.ico',
        '/apple-touch-icon.png',
        '/icon-192.png',
        '/accents.css',
        '/site-pages.css',
        '/site-theme.js',
      ]);

      // Extract entry JS & CSS from bundle metadata + index.html (never lazy Studio/AI chunks)
      for (const [fileName, item] of Object.entries(bundle)) {
        if (item.type === 'chunk' && item.isEntry) {
          corePrecacheUrls.add(`/${fileName}`);
          const importedCss = (item as unknown as { viteMetadata?: { importedCss?: Set<string> } })
            .viteMetadata?.importedCss;
          if (importedCss) {
            for (const cssFile of importedCss) {
              corePrecacheUrls.add(`/${cssFile}`);
            }
          }
        }
        if (/^assets\/index-.*\.css$/i.test(fileName)) {
          corePrecacheUrls.add(`/${fileName}`);
        }
        if (/^assets\/inter-latin-(400|500)-normal-.*\.woff2$/i.test(fileName)) {
          corePrecacheUrls.add(`/${fileName}`);
        }
      }
      for (const match of indexHtml.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) {
        corePrecacheUrls.add(match[1]);
      }

      const optionalPrecacheUrls = [
        '/docs/',
        '/tools/',
        '/compatibility/',
        '/privacy/',
        '/icon-512.png',
      ];

      const sortedCore = Array.from(corePrecacheUrls).sort();
      const buildHash = createHash('sha256')
        .update(`${pkg.version}\n${sortedCore.join('\n')}\n${indexHtml}`)
        .digest('hex')
        .slice(0, 10);

      const swSource = `// Framely Offline App Shell Service Worker (v${pkg.version})
const SHELL_CACHE = 'framely-shell-${buildHash}';
const ASSETS_CACHE = 'framely-assets-v1';
const PAGES_CACHE = 'framely-pages-v1';
const MEDIA_CACHE = 'framely-media-v1';

const MAX_ASSET_ENTRIES = 80;
const MAX_PAGE_ENTRIES = 20;
const MAX_MEDIA_ENTRIES = 24;
const MAX_MEDIA_BYTES = 16 * 1024 * 1024;
const MAX_MEDIA_ITEM_BYTES = 6 * 1024 * 1024;

const CORE_PRECACHE_URLS = ${JSON.stringify(sortedCore, null, 2)};
const CORE_ASSET_PATHS = new Set(CORE_PRECACHE_URLS.filter((u) => u.startsWith('/assets/')));
const OPTIONAL_PRECACHE_URLS = ${JSON.stringify(optionalPrecacheUrls, null, 2)};

const CANONICAL_PAGE_ROUTES = {
  '/docs': '/docs/',
  '/docs/': '/docs/',
  '/tools': '/tools/',
  '/tools/': '/tools/',
  '/compatibility': '/compatibility/',
  '/compatibility/': '/compatibility/',
  '/privacy': '/privacy/',
  '/privacy/': '/privacy/',
  '/screen-recorder': '/screen-recorder/',
  '/screen-recorder/': '/screen-recorder/',
  '/video-editor': '/video-editor/',
  '/video-editor/': '/video-editor/',
  '/webcam-recorder': '/webcam-recorder/',
  '/webcam-recorder/': '/webcam-recorder/',
  '/auto-captions': '/auto-captions/',
  '/auto-captions/': '/auto-captions/',
  '/audio-cleanup': '/audio-cleanup/',
  '/audio-cleanup/': '/audio-cleanup/',
  '/auto-zoom': '/auto-zoom/',
  '/auto-zoom/': '/auto-zoom/',
  '/for-developers': '/for-developers/',
  '/for-developers/': '/for-developers/',
  '/for-educators': '/for-educators/',
  '/for-educators/': '/for-educators/',
  '/for-creators': '/for-creators/',
  '/for-creators/': '/for-creators/',
  '/loom-alternative': '/loom-alternative/',
  '/loom-alternative/': '/loom-alternative/',
  '/screen-studio-alternative': '/screen-studio-alternative/',
  '/screen-studio-alternative/': '/screen-studio-alternative/',
};

function isCacheableBasicResponse(res) {
  return Boolean(res && res.ok && res.status === 200 && res.type === 'basic' && !res.redirected);
}

async function fetchClean(urlPath) {
  const res = await fetch(new Request(urlPath, { cache: 'no-cache', redirect: 'follow' }));
  if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + urlPath);
  if (res.redirected) {
    // Re-fetch canonical final URL so a redirected response is never stored directly
    const finalRes = await fetch(new Request(res.url, { cache: 'no-cache', redirect: 'error' }));
    if (!finalRes.ok) throw new Error('HTTP ' + finalRes.status + ' for ' + res.url);
    return finalRes;
  }
  return res;
}

function getRequestPathname(req) {
  try {
    const raw = typeof req === 'string' ? req : req.url;
    return new URL(raw, self.location.origin).pathname;
  } catch {
    return '';
  }
}

async function putWithQuotaSafety(cache, key, response, options = {}) {
  const { protectedPaths = null, strict = false } = options;
  // Clone before put() so QuotaExceededError retries never see a consumed body stream
  const retryCopy = response.clone();
  try {
    await cache.put(key, response);
  } catch (err) {
    if (err && (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED')) {
      const keys = await cache.keys();
      const evictable = protectedPaths
        ? keys.filter((k) => !protectedPaths.has(getRequestPathname(k)))
        : keys;
      const evictCount = Math.max(1, Math.ceil(evictable.length / 3));
      for (let i = 0; i < evictCount && i < evictable.length; i++) {
        await cache.delete(evictable[i]);
      }
      try {
        await cache.put(key, retryCopy);
      } catch (retryErr) {
        if (strict) throw retryErr;
        // Ignore if quota remains exhausted for optional/runtime caches
      }
      return;
    }
    if (strict) throw err;
  }
}

async function trimCacheEntries(cacheName, maxEntries, protectedPaths = null) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  const evictable = protectedPaths
    ? keys.filter((k) => !protectedPaths.has(getRequestPathname(k)))
    : keys;
  const excess = keys.length - maxEntries;
  for (let i = 0; i < excess && i < evictable.length; i++) {
    await cache.delete(evictable[i]);
  }
}

async function cacheMediaWithBudget(req, res) {
  if (!isCacheableBasicResponse(res)) return;
  const contentLen = Number(res.headers.get('content-length') || '0');
  if (Number.isFinite(contentLen) && contentLen > MAX_MEDIA_ITEM_BYTES) return;

  const clone = res.clone();
  const bufSize = contentLen > 0 ? contentLen : (await res.clone().arrayBuffer().catch(() => new ArrayBuffer(0))).byteLength;
  if (bufSize > MAX_MEDIA_ITEM_BYTES) return;

  const cache = await caches.open(MEDIA_CACHE);
  await putWithQuotaSafety(cache, req, clone);

  // Enforce entry count and total byte budget (oldest-first eviction)
  const keys = await cache.keys();
  const sizes = [];
  let totalBytes = 0;
  for (const k of keys) {
    const match = await cache.match(k);
    const lenHdr = Number(match?.headers.get('content-length') || '0');
    const size = Number.isFinite(lenHdr) && lenHdr > 0
      ? lenHdr
      : (match ? (await match.clone().arrayBuffer().catch(() => new ArrayBuffer(0))).byteLength : 0);
    sizes.push({ key: k, size });
    totalBytes += size;
  }

  let idx = 0;
  while ((sizes.length - idx > MAX_MEDIA_ENTRIES || totalBytes > MAX_MEDIA_BYTES) && idx < sizes.length - 1) {
    await cache.delete(sizes[idx].key);
    totalBytes -= sizes[idx].size;
    idx++;
  }
}

function createOfflineNotFoundResponse(pathname) {
  const escaped = pathname.replace(/[<>&"']/g, '');
  const html = \`<!doctype html>
<html lang="en" class="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex" />
  <script src="/site-theme.js"></script>
  <link rel="stylesheet" href="/site-pages.css" />
  <title>Page not found — Framely</title>
</head>
<body style="background:#0C0C0E;color:#F4F4F5;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:90vh;margin:0;padding:1.5rem;">
  <main style="max-width:32rem;width:100%;border:1px solid #27272A;border-radius:14px;padding:2rem;background:#131316;">
    <p style="font-size:0.75rem;font-weight:600;color:#7C8DF2;margin:0 0 0.5rem;">404 &middot; Route not found</p>
    <h1 style="margin:0 0 0.75rem;font-size:1.5rem;">This page does not exist.</h1>
    <p style="margin:0 0 1.5rem;color:#A1A1AA;line-height:1.5;">The route <code>\${escaped}</code> is not available offline or is not part of Framely.</p>
    <div style="display:flex;gap:0.75rem;flex-wrap:wrap;">
      <a href="/" style="display:inline-flex;align-items:center;min-height:44px;padding:0 1rem;border-radius:8px;background:#596FC9;color:#fff;text-decoration:none;font-weight:500;">Go to Framely</a>
      <a href="/docs/" style="display:inline-flex;align-items:center;min-height:44px;padding:0 1rem;border-radius:8px;border:1px solid #3F3F46;color:#F4F4F5;text-decoration:none;">Documentation</a>
    </div>
  </main>
</body>
</html>\`;
  return new Response(html, {
    status: 404,
    statusText: 'Not Found',
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

function createOfflineUnavailableResponse(pathname) {
  const escaped = pathname.replace(/[<>&"']/g, '');
  const html = \`<!doctype html>
<html lang="en" class="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex" />
  <script src="/site-theme.js"></script>
  <link rel="stylesheet" href="/site-pages.css" />
  <title>Offline — Framely</title>
</head>
<body style="background:#0C0C0E;color:#F4F4F5;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:90vh;margin:0;padding:1.5rem;">
  <main style="max-width:32rem;width:100%;border:1px solid #27272A;border-radius:14px;padding:2rem;background:#131316;">
    <p style="font-size:0.75rem;font-weight:600;color:#7C8DF2;margin:0 0 0.5rem;">Offline</p>
    <h1 style="margin:0 0 0.75rem;font-size:1.5rem;">Page unavailable offline.</h1>
    <p style="margin:0 0 1.5rem;color:#A1A1AA;line-height:1.5;"><code>\${escaped}</code> has not been cached yet for offline viewing. Reconnect once to cache it, or return to Framely Studio.</p>
    <a href="/" style="display:inline-flex;align-items:center;min-height:44px;padding:0 1rem;border-radius:8px;background:#596FC9;color:#fff;text-decoration:none;font-weight:500;">Open Framely Studio</a>
  </main>
</body>
</html>\`;
  return new Response(html, {
    status: 503,
    statusText: 'Service Unavailable',
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const shellCache = await caches.open(SHELL_CACHE);
    const assetsCache = await caches.open(ASSETS_CACHE);
    const pagesCache = await caches.open(PAGES_CACHE);

    // Core shell resources: reuse already-cached immutable /assets/* across releases
    await Promise.all(
      CORE_PRECACHE_URLS.map(async (urlPath) => {
        if (urlPath.startsWith('/assets/')) {
          const existing = await assetsCache.match(urlPath, { ignoreVary: true });
          if (existing) return;
          const res = await fetchClean(urlPath);
          await putWithQuotaSafety(assetsCache, urlPath, res, {
            protectedPaths: CORE_ASSET_PATHS,
            strict: true,
          });
          return;
        }
        const res = await fetchClean(urlPath);
        await putWithQuotaSafety(shellCache, urlPath, res, { strict: true });
      })
    );

    // Optional documentation & icon assets: never fail core installation if one optional entry fails
    await Promise.allSettled(
      OPTIONAL_PRECACHE_URLS.map(async (urlPath) => {
        const res = await fetchClean(urlPath);
        if (urlPath.endsWith('/')) {
          await putWithQuotaSafety(pagesCache, urlPath, res);
        } else {
          await putWithQuotaSafety(shellCache, urlPath, res);
        }
      })
    );
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => k.startsWith('framely-shell-') && k !== SHELL_CACHE)
        .map((k) => caches.delete(k))
    );
    await trimCacheEntries(ASSETS_CACHE, MAX_ASSET_ENTRIES, CORE_ASSET_PATHS);
    await trimCacheEntries(PAGES_CACHE, MAX_PAGE_ENTRIES);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/speech-runtime/') ||
    url.pathname.startsWith('/vision-runtime/') ||
    url.pathname.startsWith('/ocr-runtime/')
  ) {
    return;
  }

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const pathname = url.pathname;
      const canonPage = CANONICAL_PAGE_ROUTES[pathname];
      const isHome = pathname === '/' || pathname === '/index.html';

      try {
        const res = await fetch(req);
        if (isCacheableBasicResponse(res)) {
          if (isHome) {
            const shell = await caches.open(SHELL_CACHE);
            await putWithQuotaSafety(shell, '/', res.clone());
          } else if (canonPage) {
            const pages = await caches.open(PAGES_CACHE);
            await putWithQuotaSafety(pages, canonPage, res.clone());
          }
        }
        return res;
      } catch {
        if (isHome) {
          const shell = await caches.open(SHELL_CACHE);
          const home = (await shell.match('/', { ignoreVary: true })) || (await caches.match('/', { ignoreVary: true }));
          return home || createOfflineUnavailableResponse('/');
        }
        if (canonPage) {
          const pages = await caches.open(PAGES_CACHE);
          const cachedPage =
            (await pages.match(canonPage, { ignoreVary: true })) ||
            (await caches.match(canonPage, { ignoreVary: true }));
          return cachedPage || createOfflineUnavailableResponse(canonPage);
        }
        const shell = await caches.open(SHELL_CACHE);
        const notFound = (await shell.match('/404.html', { ignoreVary: true })) || (await caches.match('/404.html', { ignoreVary: true }));
        if (notFound) {
          const body = await notFound.clone().arrayBuffer();
          return new Response(body, {
            status: 404,
            statusText: 'Not Found',
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        }
        return createOfflineNotFoundResponse(pathname);
      }
    })());
    return;
  }

  // Skip Range requests (e.g., partial video seeking) from runtime caching
  if (req.headers.has('range')) {
    return;
  }

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith((async () => {
      const assetsCache = await caches.open(ASSETS_CACHE);
      const cached = (await assetsCache.match(req, { ignoreVary: true })) || (await caches.match(req, { ignoreVary: true }));
      if (cached) return cached;
      const res = await fetch(req);
      if (isCacheableBasicResponse(res)) {
        await putWithQuotaSafety(assetsCache, req, res.clone(), {
          protectedPaths: CORE_ASSET_PATHS,
        });
        void trimCacheEntries(ASSETS_CACHE, MAX_ASSET_ENTRIES, CORE_ASSET_PATHS);
      }
      return res;
    })());
    return;
  }

  if (url.pathname.startsWith('/media/')) {
    event.respondWith((async () => {
      const mediaCache = await caches.open(MEDIA_CACHE);
      const cached = await mediaCache.match(req, { ignoreVary: true });
      if (cached) return cached;
      const res = await fetch(req);
      if (isCacheableBasicResponse(res)) {
        void cacheMediaWithBudget(req, res.clone());
      }
      return res;
    })());
    return;
  }

  event.respondWith((async () => {
    const shell = await caches.open(SHELL_CACHE);
    const cached = (await shell.match(req, { ignoreVary: true })) || (await caches.match(req, { ignoreVary: true }));
    if (cached) return cached;
    const res = await fetch(req);
    if (isCacheableBasicResponse(res)) {
      await putWithQuotaSafety(shell, req, res.clone());
    }
    return res;
  })());
});
`;

      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: swSource,
      });
    },
  };
}

/**
 * Protects preview deployments (Cloudflare Workers Builds / Pages branch previews or PREVIEW_NOINDEX=1)
 * from search-engine indexing without polluting production canonical URLs on framely.works.
 */
function enforcePreviewNoindexAndCanonical(): Plugin {
  const isPreviewDeployment = (): boolean => {
    if (process.env.PREVIEW_NOINDEX === '1') return true;
    const workersBranch = (process.env.WORKERS_CI_BRANCH || '').trim();
    if (workersBranch && workersBranch !== 'main') return true;
    const pagesBranch = (process.env.CF_PAGES_BRANCH || '').trim();
    if (pagesBranch && pagesBranch !== 'main') return true;
    // A custom preview hostname may have neither a Pages nor a Workers suffix.
    const site = (process.env.CF_PAGES_URL || process.env.VITE_SITE_URL || '').trim();
    if (!site) return false;
    try {
      return new URL(site).hostname !== 'framely.works';
    } catch {
      // A malformed production URL previously shipped a site-wide preview directive.
      // Never recover by making an ambiguous build indexable.
      if (workersBranch === 'main' || pagesBranch === 'main') {
        throw new Error('Invalid site URL on main. Use a plain absolute URL for CF_PAGES_URL or VITE_SITE_URL.');
      }
      return true;
    }
  };

  const injectNoindexMeta = (html: string): string => {
    const clean = html.replace(/<meta\s+name=["']robots["'][^>]*>\s*/gi, '');
    return clean.replace(
      /<head([^>]*)>/i,
      '<head$1>\n    <meta name="robots" content="noindex, nofollow" />'
    );
  };

  let outDir = 'dist';
  return {
    name: 'enforce-preview-noindex-and-canonical',
    configResolved(config) {
      outDir = config.build.outDir || 'dist';
    },
    transformIndexHtml(html) {
      return isPreviewDeployment() ? injectNoindexMeta(html) : html;
    },
    closeBundle() {
      if (!isPreviewDeployment()) return;
      const absOutDir = resolve(process.cwd(), outDir);
      const visit = (dir: string) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          const full = resolve(dir, entry.name);
          if (entry.isDirectory()) {
            visit(full);
          } else if (entry.name.toLowerCase().endsWith('.html')) {
            const current = readFileSync(full, 'utf8');
            const next = injectNoindexMeta(current);
            if (next !== current) {
              writeFileSync(full, next, 'utf8');
            }
          }
        }
      };
      visit(absOutDir);

      const headersPath = resolve(absOutDir, '_headers');
      const headersText = readFileSync(headersPath, 'utf8');
      if (!/^\/\*\s*$/m.test(headersText)) throw new Error('Missing global preview headers rule');
      writeFileSync(headersPath, headersText.replace(
        /^\/\*[ \t]*\r?\n/m,
        (line) => `${line}  X-Robots-Tag: noindex, nofollow\n`
      ));
    },
  };
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __WHISPER_RUNTIME_PATH__: JSON.stringify(speechRuntimePath),
    __VISION_RUNTIME_PATH__: JSON.stringify(visionRuntimePath),
    __OCR_RUNTIME_PATH__: JSON.stringify(ocrRuntimePath),
  },
  plugins: [
    react(),
    {
      name: 'theme-before-first-paint',
      transformIndexHtml(html) {
        // Let the app resolve the saved theme before painting the static fallback.
        return html.replace('<script type="module"', '<script type="module" blocking="render"');
      },
    },
    tailwindcss(),
    stripOversizedWasmForCloudflarePages(),
    serveAiRuntimes(),
    generateOfflineServiceWorker(),
    enforcePreviewNoindexAndCanonical(),
  ],
  css: {
    postcss: {
      plugins: [],
    },
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
  },
});
