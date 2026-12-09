# Framely Privacy Architecture

Framely is built to record, edit, and export video directly on your device without sending your footage to a processing server.

## What Stays on Your Device

- **Screen, camera, and audio captures:** Recorded streams stay inside your browser memory and are written as chunks into local browser IndexedDB (`ScreenStudioWebDB`).
- **Imported videos and projects:** Imported MP4, WebM, MOV, MKV, and `.framely` archives are parsed and saved locally inside IndexedDB/OPFS without uploading media files.
- **Timeline editing and rendering:** Zoom curves, cursor smoothing, backgrounds, annotations, captions, and audio filters execute client-side on 2D/WebGL2 canvases.
- **Exports:** MP4 (WebCodecs), WebM (MediaRecorder fallback), GIF (`gifenc`), and PNG stills are encoded in your browser and saved straight to your disk.

## Browser Permissions

- Screen capture (`getDisplayMedia`), webcam capture (`getUserMedia`), and microphone capture are triggered strictly when you initiate recording setup or enable a device.
- File exports using the File System Access API (`Stream to Disk`) request directory or file-save permission only when selected during export.

## Optional Extensions and Helpers

- **Cursor tracking extension (`extension/`):** Optional companion extension restricted via manifest host permissions to active Framely origins and browser tabs you capture. It relays pointer coordinates and keystroke events directly inside the browser; nothing is transmitted to remote telemetry servers.
- **Desktop cursor bridge (`desktop-bridge/framely_bridge.py`):** Optional local Python utility binding strictly to `ws://127.0.0.1:48123` for native desktop cursor and modifier-shortcut capture outside the browser sandbox.

## Network Requests

- **Static application delivery:** Normal HTTP requests load the static application bundle, local Inter font files, and optional homepage demonstration media.
- **Optional first-use AI models:** Enabling on-device **Whisper** speech transcription, **MediaPipe** background cutout, or **Tesseract** text detection fetches model weights/runtimes once from public CDNs (`HuggingFace` / `jsDelivr` / `Google Cloud Storage`) and caches them in browser storage. Core recording, editing, and exports work without invoking these models.
- **No accounts, telemetry, or video servers:** Framely does not use analytics trackers, user accounts, or remote video-processing servers. You can verify active outgoing payload bytes inside **Engine Diagnostics** on the site.
