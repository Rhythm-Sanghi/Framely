# Changelog

All notable releases and engineering updates for Framely are documented here.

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
