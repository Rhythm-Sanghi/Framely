# Framely — V5.1 Architecture

## 1. Core Principles
- **100% Client-Side & Zero-Server Cost:** Runs entirely in the browser (and as an installable offline Desktop PWA) as a static Single-Page Application deployable to Cloudflare Pages. Zero backend APIs, zero auth, zero cloud telemetry uploads, zero watermarks.
- **Deterministic Preview == Export Contract:** Every visual layer—animated/cached background, non-destructive source crop, 3D tilt, device frame, zoomed screen (with freeze-frame & edge-clamped zoom), synthetic cursor (with calibration + velocity motion-blur trail + synthesized click SFX) + ripples + keystrokes, privacy redaction/loupe/spotlight/annotations, AI webcam cutout + dynamic scene layouts, title cards, balanced custom-font captions, retention progress bar, chapter badges, lower-thirds, and brand watermark—renders purely as a deterministic function of `(ctx, projectState, timeMs, assets)` inside `renderFrame.ts`.
- **Zero-OOM Disk & OPFS Streaming Export:** MP4 exports >150 MB (or user-selected disk streaming) pipe `mp4-muxer` chunks directly to `FileSystemWritableFileStreamTarget` (`showSaveFilePicker`) or OPFS temporary storage instead of giant in-memory buffers, paired with static background scratch caching and HW->SW fallback.
- **Command-First UX & Crash Recovery:** `Cmd/Ctrl+K` Command Palette (`CommandPalette.tsx`), studio shortcut hint bar, 6 single-click Look Recipes, `<AdvancedSection>` disclosures, and a root `StudioErrorBoundary` with emergency `.framely` rescue.
- **OS-Wide Local Desktop Cursor Bridge:** Optional localhost-only (`ws://127.0.0.1:48123`) Python companion (`desktop-bridge/framely_bridge.py`) with 1-click `.bat`/`.sh` launchers and active-window bounds captures 60Hz OS cursor & shortcut chords across native desktop apps into `TelemetryTrack`.

---

## 2. Directory Structure (V1 – V5.0)

```text
desktop-bridge/                 # Optional Localhost-Only OS Cursor Bridge (Windows/Mac/Linux)
├── framely_bridge.py           # 60Hz pynput cursor/shortcut/active-window WebSocket server (ws://127.0.0.1:48123)
├── start-windows.bat           # 1-click Windows venv setup & launcher
├── start-mac-linux.sh          # 1-click macOS/Linux venv setup & launcher
├── requirements.txt            # pynput + websockets
└── README.md                   # Setup & PyInstaller single-binary packaging instructions

extension/                      # Manifest V3 Companion Chrome Extension
├── manifest.json               # Cross-tab permissions & externally_connectable
├── background.js               # Persistent MV3 telemetry relay across tabs
├── content.js                  # 60Hz cursor/keystroke capture + Alt+D draw / Alt+L laser pointer
├── popup.html
└── popup.js

public/
├── manifest.webmanifest        # Offline Desktop PWA Web App Manifest
├── _headers                    # Cloudflare caching & security headers
└── downloads/
    ├── cursor-companion-extension.zip
    └── framely-desktop-bridge.zip

src/
├── types/
│   ├── project.ts              # Project, Clip, Zoom, Layout, Annotation, Chapter, Retention, LowerThird, BrandKit
│   └── telemetry.ts            # CursorEvent, KeyEvent, TelemetryTrack
├── config/
│   └── support.ts              # Centralized Buy Me a Coffee & UPI configuration
├── db/
│   └── database.ts             # Dexie IndexedDB (projects, mediaBlobs, recordingChunks, brandPresets)
├── store/
│   ├── useProjectStore.ts      # Zustand + Zundo undo/redo store (including 1-step Magic Polish, chapters, lower-thirds)
│   └── usePresetsStore.ts      # Brand kits & team JSON preset import/export
├── workers/
│   ├── whisperWorker.ts        # @huggingface/transformers WebGPU/WASM Whisper word-timestamp transcription
│   └── gifWorker.ts            # gifenc palette quantization & animated GIF encoding worker
├── engine/
│   ├── demo/
│   │   └── demoProjectGenerator.ts # Procedural 8s 1080p SaaS demo + synthesized audio + telemetry (<1.5s)
│   ├── automation/
│   │   └── magicPolish.ts      # 1-Click auto-director (trim dead air, cut silences, smart zooms, studio styling)
│   ├── storage/
│   │   └── projectArchive.ts   # Store-mode .framely archive export & import (project JSON + media blobs)
│   ├── presets/
│   │   ├── lookRecipes.ts      # 6 curated 1-click designer Look Recipes (Product Hunt, Viral, Docs, YT, Shorts, Raw)
│   │   └── presetUrlCodec.ts   # UTF-8 + base64url #preset=v1.<payload> encoder & validator
│   ├── capture/
│   │   ├── captureEngine.ts    # Multi-track screen/webcam/mic capture + extension/desktop bridge ingestion
│   │   ├── desktopBridgeClient.ts # Opt-in auto-reconnect WebSocket client for ws://127.0.0.1:48123
│   │   ├── voiceoverRecorder.ts# In-editor microphone voiceover recording
│   │   ├── webmDurationFix.ts  # EBML duration patch & metadata probe
│   │   └── mediaImport.ts      # Local MP4/WebM/MOV import & multi-clip append
│   ├── compositor/
│   │   ├── timelineMath.ts     # Multi-clip & multi-scene time mapping + smart 9:16 follow-crop
│   │   ├── springMath.ts       # Custom Tension/Friction/Mass damped oscillator camera & layout solver
│   │   ├── backgrounds.ts      # Curated mesh gradients, solid colors, noise & custom wallpapers
│   │   ├── deviceFrameRenderer.ts # Vector device frames + single-instance WebGL2/affine 3D tilt
│   │   ├── cursorRenderer.ts   # Spring/Kalman smoothed synthetic cursor, click ripples & keystroke HUD
│   │   ├── annotationRenderer.ts # Privacy blur/mosaic, Glass Loupe, Spotlight dimmer, arrows/boxes/text
│   │   ├── captionRenderer.ts  # 5 viral caption presets + .SRT/.VTT exporter
│   │   ├── titleCardRenderer.ts# Deterministic intro/chapter/outro title cards
│   │   ├── retentionRenderer.ts# Progress bar, chapter badges & animated speaker lower-thirds
│   │   └── renderFrame.ts      # Single deterministic compositor unifying all layers
│   ├── vision/
│   │   └── cameraSegmenter.ts  # Lazy-loaded @mediapipe/tasks-vision selfie segmentation + EMA temporal mask smoothing
│   ├── audio/
│   │   ├── audioProcessor.ts   # Web Audio graph + 8ms/15ms fades + micro-clip safe WSOLA + 6.8kHz De-Esser
│   │   └── clickSoundSynthesizer.ts # Procedural Web Audio click transients (macOS, Soft Mech, Glass Pop)
│   ├── analysis/
│   │   ├── audioAnalyzer.ts    # Memory-safe chunked waveform extraction & RMS silence detection
│   │   ├── motionDetector.ts   # 2fps frame-diff hotspot detector
│   │   ├── thumbnailStrip.ts   # Idle-scheduled cached 120x68 video filmstrip frames per sourceBlobId
│   │   └── privacyScanner.ts   # Contrast/regex & optional lazy tesseract.js sensitive-text redaction scanner
│   └── export/
│       ├── exportClock.ts      # Background-tab-proof Web Worker timer & Screen Wake Lock helper
│       ├── webcodecsExporter.ts# Zero-OOM Disk/OPFS streaming & in-memory H.264/AAC MP4 exporter
│       ├── gifExporter.ts      # Offscreen frame capture -> gifWorker.ts animated GIF pipeline
│       └── webmFallback.ts     # Real-time MediaRecorder fallback
└── components/
    ├── common/                 # Toasts, ShortcutsModal, CommandPalette, StudioErrorBoundary, Companions, Diagnostics
    ├── landing/                # Hero, Before/After Slider, Try Interactive Demo, Crash Recovery, .framely import
    ├── capture/                # Setup dock, live VU meter, countdown, HUD, Floating Teleprompter (Doc PiP + fallback)
    ├── editor/                 # Header (Save pulse, Magic Polish, Cmd+K), Canvas, CanvasOverlayController (crop/drag)
    ├── timeline/               # Magnetic-snapping Multi-track Timeline, Freeze Frame, Wheel/Pinch Zoom, Chapter Flags
    └── export/                 # Disk Streamer, ThumbnailStudioModal, File-size Estimator, Single + Batch Export

tests/
└── e2e.spec.ts                 # Playwright 17-test real-browser, transactional undo & filmstrip E2E suite
```
