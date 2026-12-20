# Changelog

All notable releases and engineering updates for Framely are documented here.

## [2.2.0] — Release candidate (unreleased)

### What's new
- Edit multiple clips with ripple controls, track locks, frame navigation and per-aspect layouts.
- Review local captions, suggested zooms and chapters. Download optional models for offline use.
- Export selected ranges, queue outputs and save separate audio, subtitle and image files.
- Recover interrupted voice recordings and check local storage from Studio.

### Compatibility
- Keeps the existing local database. Back up projects before switching versions. Archives contain original media even when masks hide it in exports.
- Retries reordered H.264 output with a compatible profile and preserves archive media when browser storage rejects Blobs.
- Capture, local playback and export support vary by browser. The optional extension and Desktop Bridge remain at security release 2.1.1.

## [2.1.1] — Security, Privacy & Export Correctness Hotfix

### Security & Privacy
- **Strict Companion Origin Allowlist & Desktop Bridge Session Pairing (`SEC-02`):** Removed obsolete third-party (`framely.pages.dev`, `*.framely.pages.dev`) and unowned (`framely-studio.workers.dev`, `www.framely.works`) origins across extension and desktop bridge manifests, validators, and packaged downloads. Switched origin validation to exact parsed URL matching (`https://framely.works` plus explicit CLI `--dev` / popup-approved Vite loopback ports) and added cryptographically random short-lived pairing codes, lease expiration, and automatic authorization revocation on stop/disconnect.
- **Explicit Camera & Microphone Activation (`SEC-01`):** Opening Recording Setup no longer acquires `getUserMedia` or `getDisplayMedia` streams automatically. Added opt-in **Enable Camera / Enable Camera Preview** and **Test Microphone** controls with generation-guarded cleanup across mode switches, device changes, denials, countdown cancel, and navigation.
- **Least-Privilege Extension Permissions (`SEC-03`):** Removed blanket `<all_urls>` static `host_permissions` and permanent `<all_urls>` content-script injection. Isolated `studioBridge.js` to `https://framely.works/*`, scoped active telemetry to `activeTab` by default with explicit optional Cross-Tab permission toggle in popup, and tore down listeners/overlays on stop or permission removal.
- **Sensitive Keyboard & `AltGr` Privacy Guard (`SEC-04`):** Defaulted both companions to cursor-only mode. When opt-in shortcut overlays are enabled, suppressed password inputs, editable fields, textareas, `contenteditable`, Shadow DOM editables, IME composition, Windows/international `AltGr` (`Ctrl+Alt` synthesis), and raw printable typing in favor of strict shortcut allowlists.
- **Self-Hosted AI Runtimes & Tightened CSP (`SEC-06`):** Eliminated third-party `cdn.jsdelivr.net` script/WASM execution by self-hosting version-matched `@mediapipe/tasks-vision@1.3.0` WASM/JS (`14.9 MB` < 25 MiB limit) and `tesseract.js@7.0.0` worker + core WASM runtimes, pinning MediaPipe `selfie_segmenter.tflite` to immutable `float16/1` with SHA-256 verification, pinning Tesseract `eng` language data (`@tesseract.js-data/eng@1.0.0`), excluding AI runtimes from initial SW precaching, and removing `https://cdn.jsdelivr.net` from CSP `script-src`.
- **Privacy Mask Defaults & Unredacted Archive Disclosure (`SEC-07`):** Defaulted OCR Auto-Scan proposals to opaque **Solid Mask** with pre-application region review and style selection, and added clear unredacted-source warnings across Studio toolbar, Project Library, Delete Backup, Command Palette, and Crash Recovery archive exports.

### Export & CI Correctness
- **Honest Export Quality Labels (`BUG-02`):** Renamed the user-facing `"Lossless"` tier to **`Maximum`** (`"Highest available bitrate. Larger files with reduced compression artifacts."`) while retaining internal `lossless` preset compatibility, and fixed `webmFallback` bitrate scaling so Maximum stays strictly above High across resolutions/fps.
- **Target-Range Export Size Estimation (`BUG-03`):** Updated size estimator to reflect MP4/WebM VBR compression range (`~0.20x–0.98x` target bitrate) using `projectExpectsAudio(project)` (including voiceovers, music bed, click SFX, and mute state) while keeping OPFS `>150 MB` routing conservative.
- **CI Reliability & Unit Discovery (`BUG-08`):** Added automatic unit test file discovery (`scripts/run-unit-tests.mjs`), workflow concurrency cancellation on superseded branches, `npm audit` gate, Node 24-compatible GitHub Action versions (`v7`), and separated heavy `>150 MB` 4K OPFS stress execution into its own mandatory CI job.

## [2.1.0] — Production Maturity, Cross-Tab Safety & Mobile Capture

### Recording
- **Genuine Camera-Only & Microphone-Only Modes:** Record front or rear cameras directly without `getDisplayMedia` on mobile and desktop, or capture voice/microphone clips with real duration and pause/resume support.
- **Pre-Recording Microphone Readiness & Configurable Countdown:** Added live audio level / clipping checks with ephemeral non-persisted audio, selectable **Off / 3s / 5s** countdown (cancelable with full track cleanup), negotiated capture feedback, and crash-safe cross-tab recording session locks (`navigator.locks` + heartbeats).
- **Responsive Teleprompter:** Fixed narrow `320px` safe-area layout, accessible close controls, keyboard/touch operation, and script preservation without obscuring active recording buttons.

### Studio & Editing
- **Cross-Tab Conflict Protection:** Atomic IndexedDB timestamp verification detects newer revisions saved in other tabs (or remote deletions), pauses destructive autosaves, keeps local unsaved edits intact, and lets you save a separate copy, reload the latest version, or explicitly confirm overwrite.
- **Professional Studio Layout:** Added responsive compact mobile Studio (`320px+` bottom-sheet inspector, scrollable ToolRail), overflow-aware Timeline toolbar, resizable tracks, non-destructive per-aspect composition persistence (`16:9`, `9:16`, `1:1`, `4:3`, `Auto`), unified reset workflows, and live recording bookmarks / chapters (`M`).
- **Audio & Timeline Precision:** Added visual silence/pause detection & batch removal, per-clip volume and fade-in/out ramps, automatic chapter/zoom shifting across multi-cut edits, and deterministic Web Audio export mixing.

### Project Management
- **Project Library Organization:** Added project search, sorting, favorites/pins, safe shared-media project duplication (copying projects without duplicating large immutable video blobs), bounded edit snapshots, reusable Brand Styles, and explicit permanent deletion confirmations.

### Export
- **Explicit WebM Fallback Disclosure & Parity:** Eliminated silent MP4-to-WebM downgrades; added accurate limitation disclosure before starting real-time WebM fallback, fixed Chromium `MediaRecorder` empty-cluster races on camera-only exports, preserved completed files on batch pack cancellation/failure, and enforced OPFS >150 MB streaming with repeat download parity.

### Performance
- Lazy-loaded `EditorWorkspace`, `RecordingStudio`, `ExportModal`, Whisper, MediaPipe, and Tesseract runtimes out of the initial homepage bundle (`index.html` cold shell loads with minimal JS), paused offscreen landing videos, added adaptive preview quality (`Auto / 720p / Fast 480p`), and cleaned unused legacy media.

### Privacy & Security
- Added strict ZIP validation (store-only enforcement, header/size/entry-count limits, duplicate/traversal rejection, atomic IndexedDB import transactions, and strict blob-ID isolation across projects).
- Tightened `#preset=v1.` URL codec and JSON/subtitle/image imports against unsafe schemes, SVG/HTML MIME injection, and prototype pollution.
- Restricted optional Chrome Extension and Desktop Bridge origins strictly to allowed Framely/localhost hosts and documented local security boundaries in `SECURITY.md`.
- Verified opaque **Solid Mask** concealment across preview, PNG, MP4, WebM, and GIF outputs (while clarifying that source clips and `.framely` archives retain original media).

### Accessibility & Compatibility
- Improved ARIA accessible names (`aria-labelledby` switches, Library/Timeline buttons), modal Escape/focus handling, touch target sizing, honest runtime capability detection, genuine HTTP `404` edge handling (`404.html`), and updated `/docs/`, `/tools/`, `/compatibility/`, and `/privacy/` static guides.

### Known Limitations
- Browser storage (`IndexedDB` / `OPFS`) is origin-sandboxed and unencrypted at rest; keep `.framely` archive exports for long-term backup.
- Native mobile browser screen capture (`getDisplayMedia`) remains unsupported on most iOS/Android browsers; use built-in OS screen recording + Import.
- Automated verification ran headless Chromium (`320px–1920px`) plus Firefox/WebKit checks; physical iOS Safari, physical Android Chrome, and installed companion IPC execution remain manual verification items.

## [2.0.1] — Product Maturity, Donations & Reliability Hardening

### Added
- **Support Framely Experience:** Restored centralized voluntary support via Buy Me a Coffee (`buymeacoffee.com/framely`) and verified UPI (`rhythmsanghi06@pingpay`) with scannable local QR code (`/upi-qr.png`), accessible copy confirmation, native `upi://pay` deep link with desktop QR fallback, and discoverability across the homepage navigation, homepage footer, Editor Help/About menu, Command Palette, and Export Complete card.
- **Storage Breakdown & Controls:** Expanded local storage management on the homepage showing browser quota vs. usage, per-project IndexedDB sizes, orphaned blob counts, and explicit browser-eviction backup guidance (`.framely`).
- **Live Recording Chunk-Error Surfacing:** Recording sessions now surface IndexedDB chunk write errors immediately during capture instead of only upon stopping.
- **Adaptive Live Preview Quality:** Added `Auto / 720p / Fast 480p` live canvas resolution switcher in the editor transport bar (preserving full independent export resolution).
- **Offline & AI Cache Controls:** Added Browser Cache Storage status and safe **Clear AI Cache** controls inside the **Script** panel and **Engine Diagnostics**, and updated `/sw.js` activation cleanup so app shell upgrades preserve cached Whisper weights.
- **Optional Quick Studio Tour:** Added an interactive, dismissible 4-step walkthrough accessible from the Editor Help menu and Command Palette.
- **Accessibility & Public Metadata:** Added keyboard focus trapping inside modal `Dialog` components, `aria-label` attributes on all Inspector sliders, `aria-live` status regions for active recording and export progress, `robots.txt`, `sitemap.xml`, canonical link metadata, `docs/GETTING_STARTED.md`, and `docs/FAQ.md`.

## [2.0.0] — B03-R3.1 Sculpted Signature & Client-Side WebCodecs Studio

### Highlights
- Framely **B03-R3.1 Sculpted Signature** brand identity, optical icon variants, dark editorial homepage, and two-column Look Recipes studio inspector.
- Hardware-accelerated WebCodecs H.264/AAC MP4 export (`mp4-muxer`), WebM fallback, Animated GIF (`gifenc`), PNG frame & Thumbnail Studio export.
- Multi-track IndexedDB crash recovery, spring-physics zooms, Source Crop, synthetic smooth cursor, optional Chromium Extension + local Python Desktop Bridge, on-device Whisper / MediaPipe / Tesseract integrations, and portable `.framely` ZIP archives.
