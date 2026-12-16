# Security Policy

Framely is an open-source, client-side screen recorder and video editor. Media processing, timeline edits, IndexedDB/OPFS storage, and exports execute locally in your browser.

## Reporting a Vulnerability

If you discover a security or privacy issue in Framely (such as XSS, `.framely` archive parsing vulnerabilities, companion extension/bridge origin bypasses, Content Security Policy bypasses, or unexpected network transmission):

- **Preferred private channel:** Submit a private report through the repository's GitHub Security Advisories page (`https://github.com/Rhythm-Sanghi/Framely/security/advisories/new`) if enabled on the repository.
- **Public issue fallback:** For non-sensitive bug reports or if private advisories are unavailable, open an issue on `https://github.com/Rhythm-Sanghi/Framely/issues` **without** posting private screen recordings, tokens, API keys, or exploit material targeting live users.

### Helpful Details to Include

- Affected component or file path (for example, archive importer, preset codec, extension manifest, CSP header, or export pipeline).
- Minimal reproducible steps using synthetic test media or sample JSON inputs.
- Browser name, version, and operating system.

## Security Boundaries

- Browser storage (`IndexedDB`, `OPFS`, `localStorage`, and `Cache` API) relies on the user's browser origin sandbox and OS account security; Framely does not implement custom client-side encryption keys over local IndexedDB/OPFS files.
- Source recordings imported or stored in `.framely` project archives preserve original pixels; **Privacy Solid Mask**, Blur, and Mosaic overlays apply during rendered video/frame exports.
- Optional AI helpers (**Whisper**, **MediaPipe**, **Tesseract OCR**) use self-hosted WASM/worker runtimes on `framely.works`; only open model weights/language data are fetched on demand when explicitly invoked by the user and remain cached locally afterward.
- Companion extensions (`extension/`) and the desktop bridge (`desktop-bridge/framely_bridge.py`) strictly trust `https://framely.works` (plus explicit `--dev` / popup-approved local dev loopback ports), require short-lived session pairing for native cursor capture, default to cursor-only mode without raw keyboard capture, and inject telemetry scripts only during authorized recordings.
