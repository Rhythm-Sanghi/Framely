# Getting Started with Framely

Framely is an open-source, 100% client-side screen recording and video editing studio that runs directly in modern desktop browsers with zero server uploads and zero watermarks.

## 1. Browser Requirements

- **Best experience:** Desktop **Chrome**, **Edge**, or **Brave** (supports screen + system audio via `getDisplayMedia`, WebCodecs H.264/AAC MP4 export, and optional WebGPU Whisper acceleration).
- **Firefox / Safari:** Video import, editing, and real-time `MediaRecorder` WebM fallback work where supported; screen capture (`getDisplayMedia`) works without system tab audio or WebCodecs hardware MP4 in some versions.
- **Mobile browsers:** Display capture APIs are not available on iOS/Android browsers. You can inspect the demo, preview the editor UI, or copy/share the link to desktop.

See [COMPATIBILITY.md](./COMPATIBILITY.md) for the detailed matrix.

## 2. Recording a Demo

1. Click **Open studio** on the landing page.
2. Choose optional **Camera** and **Microphone** inputs (live mic meter & peak indicator help avoid clipping). Toggle **System Audio** if capturing a browser tab or screen with audio.
3. Click **Select Screen & Record**, approve your browser share prompt, and wait for the 3-2-1 countdown (or cancel safely).
4. During capture, recording chunks flush continuously to local IndexedDB so interrupted sessions can be recovered on reload.
5. Click **Stop & Edit** (or your browser's **Stop sharing** control) to enter the Studio editor.

## 3. Importing Existing Video or `.framely` Backups

- Drop `.mp4`, `.webm`, `.mov` (using browser-supported H.264/VP8/VP9/AV1 codecs), or `.framely` archives directly onto the landing page or click **Import video**. `.mkv` files depend strictly on native browser `<video>` codec support; convert HEVC/ProRes/MKV files to H.264 MP4 or WebM if your browser cannot decode them.
- Portable `.framely` files bundle your project JSON and recorded media blobs into a standard ZIP archive for long-term backup or moving between devices.

## 4. Polishing & Exporting

- **Background & Look:** Apply a two-column Studio Look Recipe or tune gradients, padding, corner radius, and window frames.
- **Spring Zooms & Source Crop:** Press `Z` at the playhead to add a zoom keyframe and drag the focal target directly on the stage, or toggle Source Crop to hide taskbars/chrome.
- **Privacy Masks & Captions:** Add opaque Privacy Blur or Mosaic boxes, generate local Whisper AI captions (downloads model weights once on first use), or import `.SRT` / `.VTT` subtitles.
- **Adaptive Preview:** Toggle `Auto / 720p / Fast 480p` in the preview bar if needed on lower-power laptops — exported quality (`720p`, `1080p`, `4K`) stays full resolution.
- **Export:** Choose **MP4**, **Animated GIF**, **PNG Frame**, or batch social packs with real-time progress and cancellation.
