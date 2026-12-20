# Getting Started with Framely

Framely is a free, open-source, local-first screen, camera, and voice recorder paired with a browser video editor. No account, subscription, or server upload is required.

## 1. Choose How to Start

- **Record Screen / Screen + Camera (Desktop Chrome, Edge, Brave):** Click **Start recording** on the homepage to capture a monitor, application window, or browser tab with optional microphone audio, camera overlay, and tab/system audio where supported by your OS.
- **Record Camera Only or Voice Only (Desktop & Supported Mobile):** Choose **Camera** (front/rear selection and mic toggle) or **Voice** (microphone-only narration) without requesting screen-sharing permission.
- **Import Existing Video or `.framely` Archive:** Click **Import video** (or drag and drop `.mp4`, `.webm`, `.mov`, or `.framely` onto the page). On phones and tablets where browser screen capture is unavailable, record with your device's built-in screen recorder and import the video into Framely.

## 2. Prepare Your Recording Setup

1. Click **Enable Camera Preview** (or **Enable Camera**) only when you want to verify framing, and click **Test Microphone** to watch the **live microphone level meter** or run a **2.5s Mic Check** loopback test before starting. Opening setup leaves cameras and microphones inactive.
2. Choose a countdown preference (**Off**, **3s**, **5s**, or **10s**) — you can cancel cleanly mid-countdown if needed.
3. Optionally toggle the draggable **Teleprompter** and adjust scroll speed, and drop **Bookmarks (`M`)** during recording to create initial chapter markers in Studio.
4. Choose **Select Screen & Record**, **Record Camera** or **Record Microphone**. For screen capture, choose a source in the browser prompt. Use **Stop & Edit** to finish. After an interruption, reopen **Projects** in the same browser profile. Choose **Recover project** if recording chunks are available.

## 3. Edit & Polish in Studio

- **Timeline (`S` to split, `Shift + Del` for Ripple Delete, `F` to freeze frame):** Trim pauses cleanly, select multiple clips (`Ctrl/Cmd` or `Shift`), duplicate (`Cmd/Ctrl + D`), and adjust clip playback speed with pitch-safe WSOLA audio stretching.
- **Aspect Ratios & Camera Layouts:** Switch freely between `16:9`, `9:16`, `1:1`, `4:5`, `4:3`, and custom dimensions. Camera framing is saved independently per aspect ratio across Picture-in-Picture, Split Screen, Presenter, and Camera Focus layouts.
- **Manual vs. Automatic Zoom:** Press `Z` to add custom manual spring zoom keyframes with exact focal targets, or click **Suggest Zooms** to automatically propose zooms from tracked pointer clicks or visual motion in the video pixels.
- **Captions & On-Device Intelligence:** Edit text inline in the **Captions** tab or import/export `.SRT`/`.VTT`/`.TXT` offline. Download **Whisper Tiny** or **Whisper Base** once inside **On-Device Intelligence** (`AI Models`) to transcribe locally without uploads.
- **Audio Cleanup & Overlays:** Toggle **Voice Enhance**, **Background Rumble & Hum Trim**, 50/60 Hz hum notch filtering, **Automatic Gain Leveling** (compressor leveling, not LUFS), audio **Fade In / Fade Out**, per-clip volume, pause/silence scan-and-cut review, background music ducking, callout shapes, arrows, and opaque **Solid Mask / Privacy Blur / Mosaic** (with optional OCR scan and `Review` alerts for moving tracked masks).
- **Styles, Snapshots & Organization:** Save reusable **Saved Styles** and lightweight **Project Snapshots** without duplicating video files, and search, sort, pin, duplicate, or safely delete projects from the **Project library**.

## 4. Export & Back Up Locally

- Open **Export** (`Cmd/Ctrl + E` or `Shift + E`) to export **MP4**, **WebM**, **Animated GIF**, **Audio-only** (`WAV PCM` / Opus / M4A where supported), **Subtitles** (`.SRT` / `.VTT` / `.TXT`), still images (`PNG` / `JPEG` / `WebP`), save **Custom Export Presets**, queue sequential jobs, or batch export multi-aspect packs.
- For MP4 exports estimated above 150 MB, Framely attempts to stream to a chosen file or to temporary browser storage (OPFS). Free up local space if storage is limited.
- For long-term retention outside browser storage, choose **Projects** → **More actions** → **Export .framely** to download a self-contained portable project archive.

See [COMPATIBILITY.md](./COMPATIBILITY.md) and [PRIVACY.md](./PRIVACY.md) for platform boundaries and storage behavior.
