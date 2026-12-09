import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const pkg = JSON.parse(readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf8')) as {
  version: string;
};

/**
 * Cloudflare Pages enforces a 25 MiB per-file limit.
 * Strip any >20 MiB ONNX WASM assets from dist/ since whisperWorker loads them from jsDelivr CDN.
 */
function stripOversizedWasmForCloudflarePages(): Plugin {
  return {
    name: 'strip-oversized-wasm',
    generateBundle(_options, bundle) {
      const limitBytes = 20 * 1024 * 1024;
      for (const [fileName, asset] of Object.entries(bundle)) {
        if (
          fileName.endsWith('.wasm') &&
          asset.type === 'asset' &&
          asset.source instanceof Uint8Array &&
          asset.source.byteLength > limitBytes
        ) {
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
      ]);

      for (const fileName of Object.keys(bundle)) {
        if (fileName.endsWith('.map')) continue;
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
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match('/index.html'))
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
      const updated = html
        .replace(/href="https:\/\/framely\.works\/"/g, `href="${rawSiteUrl}/"`)
        .replace(/content="\/og-image\.png"/g, `content="${rawSiteUrl}/og-image.png"`)
        .replace(
          '</head>',
          `    <meta property="og:url" content="${rawSiteUrl}/" />\n  </head>`
        );
      return updated;
    },
  };
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [
    react(),
    tailwindcss(),
    stripOversizedWasmForCloudflarePages(),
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
