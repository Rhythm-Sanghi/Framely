# Frequently Asked Questions

## Privacy & Local Storage

**Do my recordings or camera feeds leave my computer?**  
No. Recording, timeline editing, audio filtering, and MP4/WebM/GIF/PNG exporting execute inside your browser. Zero user video bytes are uploaded to Framely servers. See [PRIVACY.md](./PRIVACY.md).

**Is IndexedDB project storage permanent?**  
No. Browser storage is subject to origin quotas, manual site-data clearing, private browsing windows, and OS disk pressure. Always download a **`.framely`** archive for important projects you want to keep long term or transfer across devices.

**Can I inspect or clean local storage?**  
Yes. In **Projects**, open **Manage storage** to check usage against browser quota, inspect per-project sizes, and clear unreferenced blobs without removing active projects.

## Recording & Mobile Use

**Why can't I record my phone screen directly inside a mobile browser?**  
Mobile operating systems generally do not expose the browser screen-sharing API (`getDisplayMedia`). Instead, supported mobile browsers can record **Camera only** or **Voice only** directly in Framely, or you can record your screen with your phone's built-in screen recorder and click **Import video** to edit and export in Framely.

**What happens if I lose power or refresh during a recording?**  
Reopen Framely in the same browser profile and choose **Projects**. If playable chunks were saved before the interruption, choose **Recover project** above the saved projects. The last few seconds may be missing. **Discard** asks for confirmation and permanently removes the unsaved recording.

## Offline Mode & On-Device AI

**Does Framely work offline?**  
Yes, once the app shell is cached by the Service Worker (`/sw.js`), core recording, video import, editing, `.SRT`/`.VTT` captions, and local exports work offline.

**Why do Whisper captions, background cutout, or OCR require downloading files first?**  
Optional on-device AI tools (**Whisper** speech transcription, **MediaPipe** background segmentation, and **Tesseract** Optical Character Recognition (OCR)) fetch open model weights once on first invocation from public CDNs (`huggingface.co`, `cdn.jsdelivr.net`, `storage.googleapis.com`) and cache them locally. Your footage stays on your device, and cached models can be cleared anytime without affecting your projects.

## Pricing & Voluntary Support

**Why is Framely free without accounts or watermarks?**  
Framely is open-source MIT software whose processing happens on your own hardware, eliminating recurring server compute and video bandwidth fees.

**How can I support Framely voluntarily?**  
Optional donations are welcome via **Buy Me a Coffee** (`https://buymeacoffee.com/framely`) or **UPI** (`rhythmsanghi06@pingpay` — QR available via **Support Framely**). All core features remain unlocked regardless of donations.
