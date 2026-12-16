import { readdirSync, readFileSync } from 'node:fs';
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
 * Generates an offline-first Service Worker (`dist/sw.js`) precaching all static app shell assets.
 */
function generateOfflineServiceWorker(): Plugin {
  return {
    name: 'generate-offline-sw',
    generateBundle(_options, bundle) {
      const precacheUrls = new Set<string>([
        '/',
        '/index.html',
        '/manifest.webmanifest',
        '/icon.svg',
        '/favicon.ico',
        '/apple-touch-icon.png',
        '/icon-192.png',
        '/icon-512.png',
        '/icon-maskable-192.png',
        '/icon-maskable-512.png',
        '/og-image.png',
        '/site-pages.css',
        '/docs/index.html',
        '/tools/index.html',
        '/compatibility/index.html',
        '/privacy/index.html',
      ]);

      for (const fileName of Object.keys(bundle)) {
        if (
          fileName.endsWith('.map') ||
          fileName.startsWith(speechRuntimePath) ||
          fileName.startsWith(visionRuntimePath) ||
          fileName.startsWith(ocrRuntimePath)
        ) {
          continue;
        }
        precacheUrls.add(`/${fileName}`);
      }

      const buildVersion = Date.now().toString(36);
      const swSource = `// Framely Offline App Shell Service Worker
const CACHE_NAME = 'framely-shell-${buildVersion}';
const PRECACHE_URLS = ${JSON.stringify(Array.from(precacheUrls), null, 2)};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS))
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k.startsWith('framely-shell-') && k !== CACHE_NAME).map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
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
  ) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match(req).then((r) => r || caches.match('/index.html')))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return res;
      });
    })
  );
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
 * Rewrites OG/Twitter card paths to absolute URLs during production Cloudflare Pages builds
 * using `VITE_SITE_URL` or `CF_PAGES_URL`, while keeping relative paths in local dev/preview.
 */
function injectProductionOgUrls(): Plugin {
  return {
    name: 'inject-production-og-urls',
    transformIndexHtml(html) {
      const rawSiteUrl = (process.env.VITE_SITE_URL || process.env.CF_PAGES_URL || '')
        .trim()
        .replace(/\/+$/, '');
      if (!/^https?:\/\//i.test(rawSiteUrl)) {
        return html;
      }
      return html.replace(/https:\/\/framely\.works/g, rawSiteUrl);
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
    tailwindcss(),
    stripOversizedWasmForCloudflarePages(),
    serveAiRuntimes(),
    generateOfflineServiceWorker(),
    injectProductionOgUrls(),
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
