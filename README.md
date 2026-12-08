# Framely

**Open-source, 100% client-side screen recorder and polished product-demo video studio.**  
Record your screen, webcam, and microphone on separate tracks, add spring-physics zooms, on-device AI captions, 3D device frames, and export crisp 60fps MP4 or GIF directly in your browser — with **zero cloud uploads**, **zero watermarks**, and **₹0 server costs**.

---

## Key Capabilities

- **100% Browser-Native WebCodecs + WebGPU Architecture:**
  - Hardware-accelerated frame-by-frame H.264 / AAC MP4 export via the **WebCodecs API** + `mp4-muxer` (`fastStart: 'in-memory'`) with automatic WebM (`MediaRecorder`) fallback.
  - On-device **Whisper** transcription (`@huggingface/transformers`) running on **WebGPU** (with single-threaded WASM fallback when COOP/COEP headers are absent).
  - On-device **MediaPipe** selfie segmentation (`@mediapipe/tasks-vision`) for portrait blur, transparent presenter cutout, and dynamic scene layouts (`PiP`, `Split Screen`, `Camera Focus`, `Screen Only`).
- **Privacy-First & Works Offline:**
  - All screen video, webcam video, voiceovers, music, and project JSON stay locally on your device inside **IndexedDB** (`dexie`).
  - Once Whisper models are cached in the browser Cache API, transcription and editing work **100% offline**.
- **Cross-Platform (Windows / macOS / Linux):**
  - Runs anywhere a modern desktop browser runs (recommended: Chrome, Edge, or Brave for full `getDisplayMedia` + WebCodecs + WebGPU support), and imports existing MP4/WebM/MOV files via drag-and-drop.
- **Studio Editing & Motion Polish:**
  - **Spring-Physics Zooms & Smart Auto-Focus:** Damped harmonic oscillator camera (`Snappy`, `Smooth`, `Bouncy`, or custom `Tension / Friction / Mass`), interactive preview crosshair, and 2fps frame-diff hotspot detection.
  - **Smooth Synthetic Cursor & Keystroke HUD:** Spring-smoothed pointer rendering, click ripples, shortcut badges (`⌘ K`, `Ctrl + S`), and 1-click Auto-Zoom from clicks.
  - **3D Perspective Tilt & Device Mockups:** WebGL2 3D quad tilt + `macOS Sonoma`, `Minimal Browser`, `MacBook Pro`, `iPhone 16 Pro`, and `Glass Bezel` frames.
  - **Edit Video Like a Doc:** Click words to seek, edit typos inline, and cut filler words (`um`, `uh`) directly from the non-destructive timeline, plus `.SRT` / `.VTT` export and 5 animated caption presets.
  - **Overlays & Privacy Redaction:** Privacy Blur, Mosaic, Glass Loupe, Spotlight Dimmer, Arrows, Boxes, Text Callouts, and optional OCR scan for emails/API keys.
  - **Studio Voice Enhance & Multi-Format Export:** 85Hz high-pass filter, noise gate, broadcast EQ, `-14 LUFS` compressor/limiter, in-editor voiceover recording, auto-ducked background music, Smart `9:16` vertical follow-crop, Brand Kits, Animated GIF (`gifenc` worker), and 1-click Thumbnail PNG.

---

## Companion Chrome Extension Setup

Browsers do not expose OS-level cursor coordinates during screen sharing. Framely includes an optional, zero-server Manifest V3 Chrome Extension in [`extension/`](./extension) that captures 60Hz cursor moves, clicks, and shortcut keystrokes across tabs and syncs locally to Framely.

1. Click **Cursor Extension** in Framely (or run `npm run pack:extension`) to download `cursor-companion-extension.zip`, and unzip it — or use the [`extension/`](./extension) folder directly.
2. Open `chrome://extensions` in Chrome/Edge/Brave and enable **Developer mode** (top right).
3. Click **Load unpacked** and select the extracted extension folder.
4. Start a recording in Framely — telemetry starts automatically across tabs and syncs back locally (or export `.telemetry.json` from the extension popup).

---

## Local Development

### Prerequisites
- Node.js 20+ and npm 10+

### Setup & Run
```bash
npm install
npm run dev
```

### Build & Package for Static Hosting (Cloudflare Pages)
```bash
npm run typecheck
npm run build
```

- `npm run build` automatically runs `prebuild` (`npm run pack:extension`) to bundle `public/downloads/cursor-companion-extension.zip` and outputs the static SPA into `dist/`.
- Deploy `dist/` directly to Cloudflare Workers Static Assets (`npx wrangler deploy` using root `wrangler.jsonc` with `single-page-application` routing) or Cloudflare Pages (caching/security headers are in `public/_headers`).

---

## License

Released under the [MIT License](./LICENSE).
