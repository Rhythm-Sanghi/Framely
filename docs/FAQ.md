# Frequently Asked Questions

## Privacy & Storage

**Do my screen recordings or camera footage leave my computer?**  
No. All recording, timeline editing, compositing, and MP4/GIF/PNG exporting run locally inside your browser. Zero video bytes are uploaded to any Framely server. See [PRIVACY.md](./PRIVACY.md).

**Is IndexedDB project storage permanent?**  
No browser-local database can guarantee permanence. Browsers or your OS may evict cached site storage under severe disk pressure or when site data is cleared manually. Use the **`.framely`** archive button in the editor to download portable self-contained project backups for anything important.

**Can I inspect or clean local storage?**  
Yes. On the landing page under **Recent Local Projects**, click **Manage local cache** to view your IndexedDB usage vs. browser quota, per-project storage sizes, and safely clean unreferenced orphaned blobs without touching active projects.

## Offline & Optional AI Models

**Does Framely work offline?**  
Once loaded, the core Service Worker (`/sw.js`) caches the application shell so screen capture, video import, editing, and MP4/GIF/PNG export work completely offline.

**Why does Whisper transcription download ~40–75 MB on first use?**  
On-device AI tools (**Whisper** speech-to-text via `@huggingface/transformers`, **MediaPipe** background segmentation, and **Tesseract** PII scan) download open model weights once on first invocation directly from public CDNs (`huggingface.co`, `cdn.jsdelivr.net`, `storage.googleapis.com`) and cache them in your browser. Nothing is uploaded, and you can clear cached AI model files anytime from the **Script** tab without losing any video recordings.

## Pricing & Support

**Why is Framely free with no accounts or watermarks?**  
Framely is built as open-source software (MIT License) that runs purely on your own hardware, costing zero server compute or video bandwidth.

**How can I support Framely's development?**  
If Framely saves you time, voluntary support is warmly appreciated via **Buy Me a Coffee** (`https://buymeacoffee.com/framely`) or **UPI** (`rhythmsanghi06@pingpay` — QR code available via **Support Framely** in the navigation bar, footer, Help menu, or Export Complete card). There are no paid tiers, nag screens, or locked export features.
