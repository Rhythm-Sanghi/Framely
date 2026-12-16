# Getting Started with Framely

Framely is a free, open-source, local-first screen, camera, and voice recorder paired with a browser video editor. No account, subscription, or server upload is required.

## 1. Choose How to Start

- **Record Screen / Screen + Camera (Desktop Chrome, Edge, Brave):** Click **Start recording** on the homepage to capture a monitor, application window, or browser tab with optional microphone audio, camera overlay, and tab/system audio where supported by your OS.
- **Record Camera Only or Voice Only (Desktop & Supported Mobile):** Choose **Camera** (front/rear selection and mic toggle) or **Voice** (microphone-only narration) without requesting screen-sharing permission.
- **Import Existing Video or `.framely` Archive:** Click **Import video** (or drag and drop `.mp4`, `.webm`, `.mov`, or `.framely` onto the page). On phones and tablets where browser screen capture is unavailable, record with your device's built-in screen recorder and import the video into Framely.

## 2. Prepare Your Recording Setup

1. Click **Enable Camera Preview** (or **Enable Camera**) only when you want to verify framing, and click **Test Microphone** to watch the **live microphone level meter** or run a **2.5s Mic Check** loopback test before starting. Opening setup leaves cameras and microphones inactive.
2. Choose a countdown preference (**Off**, **3s**, or **5s**) — you can cancel cleanly mid-countdown if needed.
3. Optionally toggle the draggable **Teleprompter** and adjust scroll speed, and drop **Bookmarks (`M`)** during recording to create initial chapter markers in Studio.
4. Click **Start Recording** and complete any browser share prompt. Recording chunks save continuously to local IndexedDB so interrupted sessions can be recovered on reload.

## 3. Edit & Polish in Studio

- **Timeline (`S` to split, `F` to freeze frame):** Trim pauses by dragging clip edges, split takes at the playhead, and adjust clip playback speed with pitch-safe WSOLA audio processing.
- **Aspect Ratios & Camera Layouts:** Switch freely between `16:9`, `9:16`, `1:1`, `4:5`, and more. Camera framing is saved independently per aspect ratio across Picture-in-Picture, Split Screen, Presenter, and Camera Focus layouts. Drag or pinch/drag the corner resize handle directly on the canvas.
- **Manual vs. Automatic Zoom:** Press `Z` to add custom manual spring zoom keyframes with exact focal targets, or click **Suggest Zooms** to automatically propose zooms from tracked pointer clicks or visual motion in the video pixels.
- **Captions & Subtitles:** Edit text inline in the **Script** panel or import/export `.SRT`/`.VTT` offline. To generate speech transcripts locally, start Whisper transcription (downloads model weights once on first use).
- **Audio Cleanup & Overlays:** Toggle **Voice Enhance** (85 Hz high-pass), **Noise Reduction**, **Auto-Level**, audio **Fade In / Fade Out**, per-clip volume, pause/silence scan-and-cut review, background music ducking, callout shapes, arrows, and opaque **Solid Mask / Privacy Blur / Mosaic** (with optional Optical Character Recognition (OCR) text detection).
- **Styles, Snapshots & Organization:** Save reusable **Saved Styles** and lightweight **Project Snapshots** without duplicating video files, and search, sort, pin, duplicate, or safely delete projects from Recent Local Projects.

## 4. Export & Back Up Locally

- Open **Export** (`Cmd/Ctrl + E` or `Shift + E`) to export **MP4**, **WebM**, **Animated GIF**, composite **PNG Frame**, save **Custom Export Presets**, or batch export `16:9`, `9:16`, `1:1`, GIF, and PNG sequentially.
- Large exports over 150 MB automatically stream via Origin Private File System (OPFS) or native **Stream to Disk** without duplicating the entire file in memory.
- For long-term retention outside browser storage, click **`.framely`** to download a self-contained portable project archive.

See [COMPATIBILITY.md](./COMPATIBILITY.md) and [PRIVACY.md](./PRIVACY.md) for platform boundaries and storage behavior.
