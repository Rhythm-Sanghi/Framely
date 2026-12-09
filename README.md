# Framely ([framely.works](https://framely.works/))

![Framely Studio Showcase](docs/framely-readme-hero.png)

**Open-source, 100% client-side screen recorder and polished product-demo video studio.**  
Record your screen, webcam, and microphone on separate tracks, add spring-physics zooms, on-device AI captions, 3D device frames, and export crisp 60fps MP4, GIF, or PNG directly in your browser — with **zero cloud uploads**, **zero watermarks**, and **₹0 server costs**.

---

## Key Capabilities

- **Browser-Native WebCodecs + WebGPU Architecture:**
  - Hardware/software frame-by-frame H.264 / AAC MP4 export via the **WebCodecs API** + `mp4-muxer` (`fastStart: 'in-memory'`, plus OPFS/File System streaming for long recordings) with automatic WebM (`MediaRecorder`) fallback.
  - On-device **Whisper** transcription (`@huggingface/transformers`) running on **WebGPU** (with single-threaded WASM fallback when COOP/COEP headers are absent).
  - On-device **MediaPipe** selfie segmentation (`@mediapipe/tasks-vision`) for portrait blur, transparent presenter cutout, and dynamic scene layouts (`PiP`, `Split Screen`, `Camera Focus`, `Screen Only`).
- **Privacy-First & Core Offline Support:**
  - All screen video, webcam video, voiceovers, music, and project metadata stay locally on your device inside **IndexedDB** (`dexie`) with crash-safe chunk recovery and cross-tab recording locks.
  - Core recording, editing, compositing, and MP4/GIF/PNG exports work **100% offline** via the bundled Service Worker (`/sw.js`), with local-only processing and an inspectable session HTTP request diagnostics audit (`DiagnosticsModal`).
- **Cross-Platform (Windows / macOS / Linux / Chromebook):**
  - Runs in modern desktop browsers (recommended: Chrome, Edge, or Brave for full `getDisplayMedia` + WebCodecs + WebGPU support), and imports existing browser-decodable video files (`.mp4`, `.webm`, `.mov` with H.264/VP8/VP9/AV1 codecs; `.mkv` only when browser codecs support the stream) or portable `.framely` project archives.
- **Studio Editing & Motion Polish:**
  - **Spring-Physics Zooms & Smart Auto-Focus:** Damped harmonic oscillator camera (`Snappy`, `Smooth`, `Bouncy`, or custom `Tension / Friction / Mass`), Source Crop, Freeze Frames, interactive preview crosshair, and frame-diff hotspot detection.
  - **Smooth Synthetic Cursor & Keystroke HUD:** Spring-smoothed pointer rendering, click ripples, click SFX, shortcut badges (`⌘ K`, `Ctrl + S`), and 1-click Auto-Zoom from clicks.
  - **3D Perspective Tilt & Device Mockups:** WebGL2 3D quad tilt + `macOS Sonoma`, `Minimal Browser`, `MacBook Pro`, `iPhone 16 Pro`, and `Glass Bezel` frames.
  - **Edit Video Like a Doc:** Click words to seek, edit typos inline, and trim filler words (`um`, `uh`) or silence gaps with zero-click micro-fades and WSOLA pitch-safe speed control (`0.5x–2.0x`), plus `.SRT`/`.VTT` import/export and 5 animated caption presets.
  - **Opaque Privacy Redaction:** Opaque Privacy Blur & Mosaic boxes (respecting Source Crop with zero boundary fade leak), Glass Loupe, Spotlight Dimmer, Arrows, Boxes, Text Callouts, and optional Tesseract OCR scan.

---

## Companion Extensions & Desktop Bridge

Browsers restrict OS-global mouse/keyboard capture during screen sharing. Framely includes two optional local-only companions (origin-restricted to `framely.works`, `localhost`, and preview hosts):

1. **Chrome Extension (`extension/`):** Captures 60Hz cursor moves, clicks, and keyboard shortcuts across browser tabs cleanly (`cursor-companion-extension.zip` via `chrome://extensions` -> Load unpacked).
2. **Desktop Cursor Bridge (`desktop-bridge/`):** Local Python WebSocket server (`ws://127.0.0.1:48123` with origin validation) capturing OS-wide mouse coordinates and modifier shortcut chords across native desktop apps (`framely-desktop-bridge.zip`).

---

## Known Limitations

- **OS-Wide Cursor Tracking Outside Browser Tabs:** Chrome/Web browsers sandbox cursor events to browser pages; tracking cursor coordinates over native desktop windows requires running the optional local Desktop Bridge (`desktop-bridge/framely_bridge.py`).
- **Browser Support (`getDisplayMedia`, WebCodecs & MediaRecorder):** Full screen recording and hardware/software H.264 MP4 encoding require desktop Chromium browsers (Chrome, Edge, Brave). Firefox and Safari fall back to real-time `MediaRecorder` WebM export only where exposed; browsers without both `VideoEncoder` and `MediaRecorder` (such as mobile iOS browsers or Playwright Windows WebKit) cannot record, generate the procedural demo clip, or export MP4/WebM video and surface an unsupported-encoder notice. Importing videos depends on native `<video>` codec support (H.264/AAC MP4 or VP8/VP9 WebM work reliably; `.mkv` or HEVC/ProRes `.mov` streams depend on platform codecs).
- **Optional AI Model Downloads on First Use:** Core recording, timeline editing, and MP4/GIF/PNG exports require zero external network requests, whereas optional AI features (**Whisper** transcription, **MediaPipe** background cutout, **Tesseract** PII OCR) download model weights/workers once from public CDNs (`jsDelivr` / `HuggingFace` / `GCS`) and cache them locally. If invoked offline before caching, Framely shows actionable offline guidance without crashing.
- **Local Storage Quota & Memory:** Projects and crash-recovery chunks are stored in browser IndexedDB/OPFS; long multi-track 4K recordings require sufficient free local browser disk quota (use **Stream to Disk** or `.framely` archive export for portable backups).

---

## Local Development & Verification

### Prerequisites
- Node.js `>=20.19.0` or `>=22.12.0` (matching Vite 8 engine requirements; CI runs Node 22 LTS) and npm 10+

### Setup & Run
```bash
npm install
npm run dev
```

### Lint, Unit Tests, Typecheck, Build & Automated E2E Tests
```bash
npm run lint
npm run test:unit
npm run typecheck
npm run build
npm run test:e2e
```

- `npm run build` automatically runs `prebuild` (`zip-extension.mjs` and `generate-brand-assets.mjs`) and outputs the static SPA into `dist/`.
- Deploy `dist/` to Cloudflare Workers Static Assets (`npx wrangler deploy` using root `wrangler.jsonc` with `single-page-application` routing) or Cloudflare Pages (security/CSP/caching headers are in `public/_headers`).

---

## Documentation & Resources

- [Getting Started Guide](./docs/GETTING_STARTED.md)
- [Frequently Asked Questions](./docs/FAQ.md)
- [Browser Compatibility & Known Limitations](./docs/COMPATIBILITY.md)
- [Privacy & Zero-Upload Architecture](./docs/PRIVACY.md)
- [Changelog](./CHANGELOG.md)

---

## Voluntary Support

Framely is 100% free and open-source with zero subscriptions, accounts, or watermarks. If it makes your work better, voluntary contributions help fund ongoing maintenance:

- **Buy Me a Coffee:** [buymeacoffee.com/framely](https://buymeacoffee.com/framely)
- **UPI (India):** `rhythmsanghi06@pingpay` (`RHYTHM SANGHI`, QR code available in-app via **Support Framely** or [`public/upi-qr.png`](./public/upi-qr.png))

---

## License & Brand Attribution

- Application source code and custom Framely B03-R3.1 SVG brand geometry are released under the [MIT License](./LICENSE).
- Outlined lowercase `framely` wordmark paths are derived from [Inter Medium](https://rsms.me/inter/) (SIL Open Font License 1.1).
