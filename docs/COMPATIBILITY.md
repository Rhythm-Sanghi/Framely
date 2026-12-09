# Browser Compatibility and Known Limitations

Framely runs in modern desktop browsers using WebCodecs, IndexedDB, and WebGL2. Feature availability varies by browser engine and operating system.

## Browser Support Summary

| Capability | Desktop Chromium (Chrome, Edge, Brave) | Firefox / Safari | Mobile Browsers (iOS / Android) |
|---|---|---|---|
| Screen capture (`getDisplayMedia`) | Supported | Partial (system audio limits vary; unavailable on iOS/Playwright Win WebKit) | Generally unsupported by OS/browser APIs |
| Video import, editing & timeline | Supported (H.264/VP8/VP9/AV1) | Supported (native browser `<video>` codecs only) | Supported for preview when codecs decode |
| Interactive procedural demo | Supported (WebCodecs or MediaRecorder) | Supported if `VideoEncoder` or `MediaRecorder` exists | Requires encoder API |
| H.264 MP4 export (WebCodecs) | Hardware/software accelerated | Falls back to WebM where `MediaRecorder` is supported | Unavailable without encoder API |
| WebM fallback export (`MediaRecorder`) | Supported | Supported where `MediaRecorder` is exposed (absent in Win WebKit) | Limited by OS codecs |
| Companion cursor extension | Supported (Chromium unpacked extension) | Unavailable | Unavailable |

## Known Limitations

- **OS-wide cursor tracking outside browser tabs:** Web browsers isolate pointer events to web pages for security. Tracking pointer positions over native desktop applications (code editors, terminals, native design apps) requires running the optional local Desktop Cursor Bridge alongside your recording.
- **Offline readiness scope:** Once installed or loaded cleanly, the core recorder, editor, and MP4/GIF/PNG exporters run offline via `/sw.js`. Optional AI features (**Whisper** captions, **MediaPipe** presenter segmentation, **Tesseract** OCR) require a network connection on first invocation to download and cache their model files. Homepage marketing showcase videos are excluded from core offline precache so offline startup remains lightweight.
- **Export resolution and clip duration:** Export resolution (up to 4K 60fps where supported) and recording length depend on your system GPU/CPU, available RAM, and browser storage quota. For long multi-track sessions, enable **Stream to Disk** during export or export `.framely` archives periodically.
- **AI transcription accuracy:** Local Whisper transcription convenience-edits spoken audio on-device; specialized vocabulary, accents, or background noise may still require manual typo fixes inside the Script panel before exporting captions.
