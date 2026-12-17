# Framely ([framely.works](https://framely.works/))

![Framely Studio Showcase](docs/framely-readme-hero.png)

**Free, open-source, local-first browser screen recorder and video editor.**  
Record your screen, camera, or microphone, polish edits in Studio with zooms, on-device captions, audio cleanup, and camera layouts, and export MP4, WebM, GIF, or PNG directly in your browser — with zero subscriptions, zero ads, no accounts, and no watermarks.

---

## Key Capabilities

- **Browser Recording & Media Import:**
  - Record **Screen**, **Screen + Camera**, **Camera only**, or **Voice / Microphone only** directly in supported browsers, with configurable countdown (**Off**, **3s**, **5s**), live mic level and clipping feedback, optional floating Teleprompter, and crash-safe IndexedDB chunk recovery.
  - Import existing browser-decodable video files (`.mp4`, `.webm`, `.mov`, and compatible OS screen recordings from desktop or mobile) without forced re-encoding, or restore `.framely` portable project archives.
- **Studio Timeline & Motion Editing:**
  - Multi-track timeline supporting split (`S`), trim handles, freeze frames (`F`), pitch-safe WSOLA clip speed (`0.5x–2.0x`), transitions, undo/redo (`Cmd/Ctrl + Z`), and Command Palette (`Cmd/Ctrl + K`).
  - **Manual Zoom** (`Z` keyframe + interactive focal crosshair) and **Automatic Zoom** (`Suggest Zooms` analyzing tracked pointer clicks or visual motion in video frames).
  - Independent **Aspect Ratio Layouts** (`16:9`, `9:16`, `1:1`, `4:5`, etc.) saving camera dimensions and positioning separately per format across Picture-in-Picture, Split Screen, Presenter, and Camera Focus modes.
  - **Studio Looks & Visual Polish:** Wallpaper/gradient backdrops, macOS/Windows/browser/phone device frames, WebGL2 3D perspective tilt, and optional on-device MediaPipe webcam background blur/cutout.
- **Captions, Audio Cleanup & Privacy Redaction:**
  - **Caption Editing & On-Device Transcription:** Edit captions inline offline or import/export `.SRT`/`.VTT` files; optionally generate timed speech captions locally via on-device **Whisper** (`@huggingface/transformers`, WebGPU with WASM fallback).
  - **Audio Cleanup:** Local 85 Hz Voice Enhance high-pass filter, Noise Reduction, Auto-Level normalization, master/clip volume, fade-in/out ramps, reviewable silence/pause detection & cut, voiceover recording, click SFX (when clicks are tracked), and ducked background music.
  - **Overlays & Privacy Redaction:** **Solid Mask** concealment in rendered video/frame exports (note: source recordings and portable `.framely` archives retain original unredacted footage), visual Privacy Blur and Mosaic overlays (not guaranteed irreversible redaction), Spotlight Dimmer, arrows, shapes, text callouts, timeline-aligned chapters & recording bookmarks (`M`), lower-thirds, and optional on-device **Optical Character Recognition (OCR)** via `tesseract.js` to flag visible sensitive text for review before proposing opaque Solid Masks by default.
- **Local Export, Organization & Storage Architecture:**
  - Non-realtime WebCodecs H.264 + AAC/Opus `.mp4` export (`mp4-muxer`) with custom saved export presets, multi-aspect batch pack (`16:9`, `9:16`, `1:1`), automatic Origin Private File System (OPFS) streaming and Web Locks protection for exports over 150 MB, plus File System Access **Stream to Disk** where supported.
  - Local Project Library supporting search, sort, pins, safe shared-media duplication, lightweight edit snapshots, reusable Styles, and safe deletion confirmation alongside `.framely` portable archives.
  - Explicit user-confirmed **WebM (`MediaRecorder`)** fallback disclosure when WebCodecs cannot initialize, alongside Animated GIF (`gifenc`) and lossless PNG frame export.
  - Inspectable session network diagnostics (`Zero-Upload Network Audit`) verifying outgoing HTTP payload bytes.

---

## Optional Cursor Tracking Companions

Browsers sandbox pointer coordinates to the active web page for security. Two optional local companions are included for recordings that need tracked pointer coordinates across tabs or native desktop apps (restricted strictly to `https://framely.works` and explicit local development loopback origins, with cursor-only tracking by default and opt-in allowlisted shortcut telemetry):

1. **Chrome Extension (`extension/`):** Unpacked MV3 extension using `activeTab` and optional recording-scoped host permissions to capture cursor movement, clicks, and opt-in allowlisted shortcuts during active sessions (`public/downloads/cursor-companion-extension.zip` via `chrome://extensions`).
2. **Desktop Cursor Bridge (`desktop-bridge/framely_bridge.py`):** Opt-in local Python WebSocket utility binding strictly to `ws://127.0.0.1:48123` with explicit one-time pairing codes and short-lived leases for OS-wide native app cursor events (`public/downloads/framely-desktop-bridge.zip`).

---

## Browser Compatibility & Known Limitations

- **Desktop Chromium (`Chrome`, `Edge`, `Brave`):** Fullest support including display capture, system/tab audio where exposed by the OS, WebCodecs H.264 MP4 export, and WebGPU acceleration.
- **Firefox & Safari:** Support depends on browser-exposed capture APIs, native video decoder codecs, and `MediaRecorder` availability; exports use WebM fallback where WebCodecs H.264/audio encoding is unsupported.
- **Mobile Browsers (Android / iOS):** Mobile OS browsers generally do not expose `getDisplayMedia`. Framely exposes **Camera only**, **Voice only**, or importing recordings made with your device's built-in screen recorder, subject to mobile OS media-backgrounding rules and codec support. Physical iOS Safari and Android Chrome runs require manual hardware testing beyond desktop browser emulation.
- **First-Use AI Model Downloads:** Core recording, timeline editing, caption editing, `.SRT`/`.VTT`, and local exports require zero external model downloads once loaded offline via `/sw.js`. Optional on-device AI tools (**Whisper**, **MediaPipe**, **Tesseract OCR**) download public weights once from `cdn.jsdelivr.net`, `huggingface.co`, or `storage.googleapis.com` and cache them locally before offline use.
- **Browser Storage Is Not a Permanent Backup:** IndexedDB and OPFS depend on disk space and browser eviction policies. Export portable `.framely` archives for projects you want to keep long term.

See [`docs/COMPATIBILITY.md`](./docs/COMPATIBILITY.md) and [`docs/PRIVACY.md`](./docs/PRIVACY.md) for details.

---

## Local Development

### Prerequisites
- Node.js `^20.19.0` or `>=22.12.0` and npm

### Setup & Verification
```bash
npm install
npm run dev
```

Run checks and production build:
```bash
npm run lint
npm run typecheck
npm run test:unit
npm audit --audit-level=moderate
npm run build
npm run test:e2e
```

- `npm run build` runs `prebuild` (`zip-extension.mjs` and `generate-brand-assets.mjs`), compiles TypeScript, and outputs the static bundle into `dist/` (including static documentation pages under `public/docs/`, `public/tools/`, `public/compatibility/`, and `public/privacy/`).
- Production hosting targets Cloudflare Workers Static Assets (`wrangler.jsonc`) with strict response headers defined in `public/_headers`.

---

## Documentation & Resources

- [Live Application](https://framely.works/) · [Screen Recorder](https://framely.works/screen-recorder/) · [Video Editor](https://framely.works/video-editor/)
- [Getting Started Guide](./docs/GETTING_STARTED.md)
- [Browser Compatibility & Known Limitations](./docs/COMPATIBILITY.md)
- [Privacy & Local Storage Architecture](./docs/PRIVACY.md)
- [Architecture Overview](./ARCHITECTURE.md)
- [Contributing Guide](./CONTRIBUTING.md) & [Code of Conduct](./CODE_OF_CONDUCT.md)
- [Security Policy](./SECURITY.md)
- [Frequently Asked Questions](./docs/FAQ.md)
- [Changelog](./CHANGELOG.md)

## Community & Official Channels

- [X (`@framelyworks`)](https://x.com/framelyworks) · [Bluesky (`framely.bsky.social`)](https://bsky.app/profile/framely.bsky.social) · [YouTube (`@framelyworks`)](https://youtube.com/@framelyworks) · [Instagram (`@framelyworks`)](https://instagram.com/framelyworks) · [Threads (`@framelyworks`)](https://www.threads.com/@framelyworks) · [Reddit (`u/framelyworks`)](https://reddit.com/user/framelyworks/)

---

## Voluntary Support

Framely is free, ad-free, and open source under the MIT License with no paid tiers or watermarks. Voluntary contributions help support ongoing maintenance:

- **Buy Me a Coffee:** [buymeacoffee.com/framely](https://buymeacoffee.com/framely)
- **UPI (India):** `rhythmsanghi06@pingpay` (`RHYTHM SANGHI` — QR code available via **Support Framely** in-app or [`public/upi-qr.png`](./public/upi-qr.png))

---

## License & Attribution

- Application source code and custom Framely B03-R3.1 SVG brand geometry are licensed under the [MIT License](./LICENSE).
- Outlined lowercase `framely` wordmark paths are derived from [Inter Medium](https://rsms.me/inter/) (SIL Open Font License 1.1).
