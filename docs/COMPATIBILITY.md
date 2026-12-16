# Browser Compatibility and Known Limitations

Framely checks actual browser APIs, secure-context state, and codec support at runtime rather than assuming identical behavior across engines and operating systems.

## Capability Summary

| Capability | Desktop Chromium (Chrome, Edge, Brave) | Firefox / Safari (Desktop) | Mobile Browsers (Android / iOS) |
|---|---|---|---|
| Screen capture (`getDisplayMedia`) | Supported with picker; tab/system audio varies by OS | Partial; system audio limits vary across versions | Usually unavailable; use built-in OS screen recorder + Import |
| Camera-only & mic-only recording (`getUserMedia`) | Supported (device picker, flip, pause/resume) | Supported where `MediaRecorder` and permissions exist | Capability-dependent; exposed when browser provides required APIs |
| Video import & Studio timeline editing | Supported (H.264, VP8, VP9, AV1 where browser decodes) | Supported for native browser `<video>` codecs | Supported within device memory and native decoder codecs |
| WebCodecs H.264 MP4 export | Hardware accelerated when available, software H.264 fallback otherwise | Falls back to WebM where WebCodecs H.264/audio encoding is unavailable | Capability-dependent; WebM fallback used when WebCodecs is absent |
| WebM fallback export (`MediaRecorder`) | Supported (explicitly disclosed before starting) | Supported where `MediaRecorder` supports WebM/VP8/VP9 | Limited by platform codec support |
| Direct-to-disk / OPFS streaming export | Supported (File System Access + OPFS >150 MB) | OPFS / in-memory depending on File System Access API | OPFS / standard browser download fallback |
| Companion cursor extension | Supported (unpacked Chrome/Edge extension) | Unavailable | Unavailable |

## Important Platform & Codec Details

- **HTTPS / Secure Context Requirement:** Browser media capture, WebCodecs, OPFS, and Service Worker caching require HTTPS (or `localhost`).
- **Verification Scope:** Automated tests verify Chromium end-to-end plus capability surfaces across Firefox/WebKit engines; Playwright's Windows WebKit build omits `MediaRecorder`. Physical iPhone Safari and physical Android Chrome hardware capture, mobile orientation transitions, and OS backgrounding suspension require testing on real devices.
- **Mobile Backgrounding:** Mobile OS browsers often pause or stop active camera/microphone streams when switching apps or locking the screen.
- **Native Desktop Cursor Tracking:** Browsers block reading OS cursor coordinates outside web pages. OS-wide pointer capture requires running the optional local Desktop Cursor Bridge (`desktop-bridge/`) with an explicit one-time pairing code (cursor-only by default; allowlisted shortcut overlays require explicit opt-in).
- **Offline Scope & AI Weights:** Core capture, editing, subtitle import/export, and MP4/GIF/PNG exports work offline once the Service Worker shell is cached. Executable runtimes for **Whisper**, **MediaPipe**, and **Tesseract** are self-hosted on your origin and loaded only on demand; first use downloads public model/language weights once from `cdn.jsdelivr.net`, `huggingface.co`, or `storage.googleapis.com` before working offline.
- **No Silent Format Downgrades:** If WebCodecs MP4 cannot initialize or lacks a browser audio encoder, Framely discloses exact changes before asking whether you want to proceed with a real-time WebM fallback.
