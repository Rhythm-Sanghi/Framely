# Framely Privacy & Local Storage Architecture

Framely is designed to record, edit, and export video directly in your browser without sending your footage to a processing server.

## Where Your Media and Projects Live

- **IndexedDB (`ScreenStudioWebDB`):** Recorded screen/camera/audio chunks, imported video clips, voiceovers, thumbnails, and project edit history remain locally inside your browser's database.
- **Origin Private File System (OPFS):** Long or high-bitrate MP4 exports (over 150 MB or streamed exports) write chunks incrementally to origin-private local disk storage using Web Locks to avoid cross-tab cleanup races, and remove temp files once downloads finish or the dialog closes.
- **Stream to Disk (File System Access API):** When chosen explicitly on supported browsers, exports stream directly to the local file location you select.

## Browser Storage Quotas, Eviction & Portable Backups

- **Not a permanent backup:** Browser-managed storage (IndexedDB/OPFS) shares origin quotas and free OS disk space. Browsers can evict stored data under severe disk pressure, when clearing browser site data, or upon closing private/incognito sessions.
- **Export `.framely` archives:** Use **`.framely`** archive export in Studio or the project library to save a portable, self-contained ZIP backup containing both project JSON and source media blobs.
- **Crash recovery & cleanup:** Interrupted recording sessions remain in local chunk storage for recovery on reload, and unreferenced blobs can be pruned safely via **Projects** → **Manage storage**. Ephemeral pre-recording microphone loopback tests are never saved to IndexedDB.
- **Shared media, archives & redaction boundaries:** Duplicated projects and saved styles share immutable media references cleanly so deleting one project retains files needed by surviving copies or snapshots. Local IndexedDB/OPFS relies on browser origin sandboxing rather than custom encryption-at-rest keys. `.framely` archives retain original unredacted source media so projects remain editable; use rendered MP4/WebM/PNG exports with **Solid Mask** overlays when sharing redacted footage.

## Permissions & Optional Companions

- Screen, camera, microphone, and file-save permission prompts appear only when triggered explicitly by your action (such as clicking **Enable Camera Preview**, **Test Microphone**, **Record**, or **Export**). Opening Recording Setup leaves cameras and microphones inactive, and closing or cancelling stops preview tracks immediately.
- **Cursor Tracking Extension (`extension/`)** and **Desktop Cursor Bridge (`desktop-bridge/framely_bridge.py`)** are optional, disabled by default on idle tabs, cursor-only by default (shortcuts require explicit opt-in and suppress password/editable inputs and `AltGr` characters), and trust strictly `https://framely.works` plus explicitly authorized loopback dev origins via short-lived session pairing.

## Network Requests & Strict CSP

- **Static application delivery:** Visiting framely.works downloads the static HTML/JS/CSS app bundle, bundled fonts, and example showcase videos.
- **Optional self-hosted AI runtimes & pinned model weights:** Executable JS/WASM/worker runtimes for **Whisper**, **MediaPipe**, and **Tesseract OCR** are self-hosted on-origin and excluded from initial homepage precaching. Activating those tools downloads only open model weights/language data (`huggingface.co`, `storage.googleapis.com` pinned v1 SHA-256 verified, or pinned `@tesseract.js-data/eng@1.0.0`) on demand. Audio and video frames never upload.
- **Inspectable network audit:** No telemetry scripts, ad networks, or user accounts exist in Framely, enforced alongside a strict Content Security Policy (`script-src 'self' 'wasm-unsafe-eval' blob:`). You can inspect session outbound request bytes live in **Engine Diagnostics**.
