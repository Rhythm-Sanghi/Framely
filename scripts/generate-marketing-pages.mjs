import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatInline(value) {
  return escapeHtml(value).replace(/`([^`]+)`/g, '<code>$1</code>');
}

const FOOTER_GROUPS = {
  product: [
    { href: '/screen-recorder/', label: 'Screen Recorder' },
    { href: '/video-editor/', label: 'Video Editor' },
    { href: '/webcam-recorder/', label: 'Webcam Recorder' },
    { href: '/auto-captions/', label: 'Auto Captions' },
    { href: '/audio-cleanup/', label: 'Audio Cleanup' },
    { href: '/auto-zoom/', label: 'Auto Zoom' },
  ],
  useCases: [
    { href: '/for-developers/', label: 'For Developers' },
    { href: '/for-educators/', label: 'For Educators' },
    { href: '/for-creators/', label: 'For Creators' },
    { href: '/loom-alternative/', label: 'Loom Alternative' },
    { href: '/screen-studio-alternative/', label: 'Screen Studio Alternative' },
    { href: '/tools/', label: 'All Studio Tools' },
  ],
  resources: [
    { href: '/docs/', label: 'Documentation' },
    { href: '/compatibility/', label: 'Browser Compatibility' },
    { href: '/privacy/', label: 'Privacy & Storage' },
    { href: 'https://github.com/Rhythm-Sanghi/Framely', label: 'GitHub (MIT)', external: true },
    { href: 'https://x.com/framelyworks', label: 'X (@framelyworks)', external: true },
    { href: 'https://bsky.app/profile/framely.bsky.social', label: 'Bluesky', external: true },
  ],
};

/**
 * Generates clean, zero-Studio-JS static HTML pages that share `/site-pages.css`
 * and keep Studio bundle & CSS budgets untouched.
 */
const PAGES = [
  {
    slug: 'screen-recorder',
    crumb: 'Screen Recorder',
    title: 'Free Browser Screen Recorder (No Account or Watermark) — Framely',
    description:
      'Record your screen, window, or browser tab directly in Chrome, Edge, or Brave with optional system audio, camera overlay, live mic monitoring, and local IndexedDB recovery.',
    h1: 'Free Browser Screen Recorder with Local Storage',
    lead: 'Capture your monitor, application window, or browser tab directly in supported desktop browsers—free forever, watermark-free, and saved locally without cloud uploads.',
    primaryCtaLabel: 'Open Screen Recorder',
    workflowSteps: [
      'Click Start recording from the Framely workspace and select Screen or Screen + Cam.',
      'Enable your microphone or system/tab audio explicitly when needed and preview audio levels before recording.',
      'Press Record, use pause/resume or keyboard chapter bookmarks, and stop to edit immediately inside Studio.',
    ],
    capabilities: [
      'Explicit browser picker control for screen, app window, or single browser tab',
      'Optional picture-in-picture camera overlay saved on an independent track',
      'Progressive chunk persistence in IndexedDB for unexpected tab crash recovery',
      'Optional Chrome cursor extension and local Python bridge for cross-app zoom tracking',
    ],
    limitations: [
      'Screen capture (`getDisplayMedia`) is supported cleanly on desktop Chromium browsers (`Chrome`, `Edge`, `Brave`).',
      'Mobile browsers (`iOS`, `Android`) generally block web screen recording—use your phone OS recorder and click Import video in Framely.',
      'System audio capture depends on browser tab sharing and OS permissions.',
    ],
    related: [
      { href: '/video-editor/', label: 'Browser Video Editor' },
      { href: '/auto-zoom/', label: 'Automatic & Manual Zoom' },
      { href: '/compatibility/', label: 'Browser Compatibility Matrix' },
      { href: '/docs/#recording', label: 'Recording Documentation' },
    ],
  },
  {
    slug: 'video-editor',
    crumb: 'Browser Video Editor',
    title: 'Free Browser Video Editor for Walkthroughs & Demos — Framely',
    description:
      'Edit MP4, WebM, MOV, or Framely recordings in a multi-track browser timeline with split, ripple delete, speed ramps, zooms, captions, audio cleanup, and local MP4 export.',
    h1: 'Multi-Track Browser Video Editor Built for Clarity',
    lead: 'Import existing recordings or edit fresh captures non-destructively in Studio—with keyboard shortcuts, multi-aspect layouts, and fast hardware-accelerated export.',
    primaryCtaLabel: 'Open Framely Studio',
    workflowSteps: [
      'Drop any browser-decodable MP4, WebM, MOV, or `.framely` archive onto Framely—or record directly inside the browser.',
      'Split (`S`), ripple delete (`Shift + Del`), adjust speed (`0.5x–2x`), insert freeze frames (`F`), or switch formats (`16:9`, `9:16`, `4:5`, `1:1`).',
      'Export locally as H.264 MP4 (`WebCodecs`), WebM fallback, Animated GIF, WAV audio, still frames, or `.SRT`/`.VTT` captions.',
    ],
    capabilities: [
      'Multi-clip selection, duplicate, ripple edit, and unlocked/locked track safety',
      'Independent camera layouts preserved per aspect ratio without losing desktop edits',
      'Solid Mask and blur overlays for sensitive values during rendered video/image export',
      'Portable `.framely` project archives and OPFS streaming for large (>150 MB) MP4 exports',
    ],
    limitations: [
      'Designed as an intentional sequential showcase editor rather than an unlimited arbitrary compositor.',
      'Browser WebCodecs support governs maximum hardware H.264 export resolutions (720p–2160p on supported Chromium desktop hardware).',
    ],
    related: [
      { href: '/auto-captions/', label: 'On-Device Captions' },
      { href: '/audio-cleanup/', label: 'Audio Cleanup' },
      { href: '/docs/#timeline', label: 'Timeline & Shortcuts Docs' },
      { href: '/privacy/', label: 'Local Storage Architecture' },
    ],
  },
  {
    slug: 'webcam-recorder',
    crumb: 'Webcam Recorder',
    title: 'Browser Webcam & Voice Recorder with Background Effects — Framely',
    description:
      'Record camera-only, split-screen, or voice-only clips directly in desktop and supported mobile browsers with on-device MediaPipe backdrop blur and local recovery.',
    h1: 'Webcam & Voice Recording Right in Your Browser',
    lead: 'Camera and microphone access stays off until you turn it on explicitly. Record front or rear cameras, frame Picture-in-Picture layouts, or capture standalone narration.',
    primaryCtaLabel: 'Open Camera & Voice Setup',
    workflowSteps: [
      'Choose Camera or Voice mode inside Recording Setup; hardware stays inactive until clicked.',
      'Preview framing, pick microphone hardware, check the live dB/clipping level bar, and start with an optional countdown.',
      'Switch Picture-in-Picture, Split Screen, Presenter, or Camera Focus inside Studio or enable optional on-device MediaPipe background blur/cutout.',
    ],
    capabilities: [
      'Zero eager camera or microphone activation on page load',
      'Dedicated voice-only recording mode with progressive IndexedDB chunk recovery',
      'Separate saved camera coordinates for `16:9` landscape and `9:16` / `4:5` vertical exports',
      'Optional on-device MediaPipe selfie segmentation after explicit one-time model download',
    ],
    limitations: [
      'Camera codec support varies across desktop Safari, Firefox, and mobile OS browsers; negotiated resolution is shown after preview starts.',
      'Switching browser apps or locking a mobile phone screen can pause browser camera streams under mobile OS rules.',
    ],
    related: [
      { href: '/screen-recorder/', label: 'Screen Recorder' },
      { href: '/audio-cleanup/', label: 'Audio Enhancement' },
      { href: '/compatibility/', label: 'Mobile & Browser Support' },
      { href: '/docs/#looks-layouts', label: 'Camera Layouts Guide' },
    ],
  },
  {
    slug: 'auto-captions',
    crumb: 'Auto Captions',
    title: 'Free On-Device Video Captions & Subtitle Generator — Framely',
    description:
      'Generate speech captions privately inside your browser using optional local Whisper Tiny or Base models, edit transcripts inline, trim filler words, and export SRT/VTT/TXT.',
    h1: 'Private On-Device Speech Captions & Transcript Editing',
    lead: 'Turn spoken walkthroughs into styled subtitles and editable transcripts without uploading a single byte of audio to cloud transcription APIs.',
    primaryCtaLabel: 'Try Captions in Studio',
    workflowSteps: [
      'Open the Captions tab inside Studio and download English (`Whisper Tiny`) or Multilingual (`Whisper Base`) once inside On-Device Intelligence.',
      'Generate timed cues locally via WebGPU or WASM CPU, search or edit text inline, review suggested filler words, or import `.SRT`/`.VTT`.',
      'Burn clean safe-area captions into video exports or export standalone `.SRT`, `.VTT`, and `.TXT` files.',
    ],
    capabilities: [
      '100% client-side speech decoding and Whisper ONNX worker execution',
      'Bounded chunked long-recording processing with overlap deduplication and cancel safety',
      'Safe-area-aware portrait (`9:16` / `4:5`) caption positioning inside preview and export',
      'Clean offline reuse once optional weights are cached locally; one-click model deletion',
    ],
    limitations: [
      'First-time model usage downloads pinned open-weight assets (`~39 MB` English / `~73 MB` Base) over HTTPS; manual caption editing and `.SRT`/`.VTT` work without downloads.',
      'Transcription accuracy varies with speech clarity, mic quality, accents, and background noise; `whisper-tiny.en` / `whisper-base` use phrase timing when word alignment heads are omitted upstream.',
    ],
    related: [
      { href: '/tools/', label: 'On-Device Intelligence Tools' },
      { href: '/docs/#captions', label: 'Captions Documentation' },
      { href: '/audio-cleanup/', label: 'Audio Cleanup' },
      { href: '/privacy/', label: 'Model Cache & Privacy' },
    ],
  },
  {
    slug: 'audio-cleanup',
    crumb: 'Audio Cleanup',
    title: 'Local Browser Video Audio Cleanup & Silence Removal — Framely',
    description:
      'Improve speech clarity locally with 85 Hz Voice Enhance filtering, noise trim, compressor leveling, fade ramps, reviewable silence removal, and A/B preview bypass.',
    h1: 'Clean Spoken Audio & Trim Awkward Pauses Locally',
    lead: 'Make built-in laptop microphones sound cleaner inside Studio with real-time Web Audio filtering, visual waveforms, peak/clipping feedback, and explicit silence review.',
    primaryCtaLabel: 'Open Audio Studio',
    workflowSteps: [
      'Open the Audio tab in Studio to inspect waveforms, noise floor estimates, and peak clipping feedback.',
      'Toggle Voice Enhance (`85 Hz` high-pass warmth), Background Rumble/Hum Trim, optional `50/60 Hz` notch filtering, and A/B comparison bypass.',
      'Click Detect Silences to review awkward dead air before cutting, add fades (`Fade In / Out`), or record overdubs and ducked background music.',
    ],
    capabilities: [
      'Real Web Audio filtering shared across live Studio preview and final WebCodecs MP4/WAV export',
      'Track Mute, Speech Solo, clip gain adjustments, and lossless WAV PCM / Opus / M4A audio-only export',
      'WSOLA pitch-preserving time stretching when speeding clips up (`0.5x–2.0x`)',
      'Review-first hesitation & pause deletion that automatically shifts unlocked companion overlays safely',
    ],
    limitations: [
      'Automatic Gain Leveling uses dynamic compressor makeup leveling rather than measured EBU R128 / LUFS broadcast loudness calibration.',
      'Extreme reverberant rooms or overlapping background music cannot always be separated cleanly by local EQ/high-pass filters.',
    ],
    related: [
      { href: '/auto-captions/', label: 'On-Device Captions' },
      { href: '/video-editor/', label: 'Browser Video Editor' },
      { href: '/docs/#audio', label: 'Audio Documentation' },
      { href: '/for-educators/', label: 'Recording for Educators' },
    ],
  },
  {
    slug: 'auto-zoom',
    crumb: 'Automatic Zoom',
    title: 'Browser Screen Recorder with Spring & Auto Zoom — Framely',
    description:
      'Emphasize clicks and interface details using spring-physics zoom keyframes (`Z`) or Suggest Zooms motion/click analysis without leaving your browser.',
    h1: 'Smooth Spring Zooms & Focus Keyframes in the Browser',
    lead: 'Guide viewer attention toward buttons, code snippets, and forms cleanly—either by dropping manual zoom keyframes (`Z`) or reviewing automatic zoom suggestions.',
    primaryCtaLabel: 'Try Zooms in Studio',
    workflowSteps: [
      'Press `Z` at any playhead timestamp (or open Zoom / Cursor tabs) to place a zoom keyframe with drag-to-aim focal crosshair.',
      'Or click Suggest Zooms to analyze tracked pointer clicks (from recording companions) or visual pixel movement in imported clips.',
      'Tune zoom magnification, hold timing, and spring stiffness/tension/mass presets, then preview live or export cleanly.',
    ],
    capabilities: [
      'Interactive canvas focal reticle supporting touch and desktop dragging at any aspect ratio',
      'Restrained / Balanced / Snappy pacing modes for click-backed and visual motion suggestions',
      'Atomic one-click Undo/Redo and zoom track locking protections',
      'Works on both new browser captures and imported screen videos (`MP4`/`WebM`/`MOV`)',
    ],
    limitations: [
      'Cursor-click coordinates across other browser tabs or native OS windows require the optional Chrome extension or local Desktop Bridge; plain web capture only tracks clicks over Framely unless companions are used.',
      'For imported videos, Suggest Zooms infers high-motion regions visually from pixels and should be reviewed on the timeline.',
    ],
    related: [
      { href: '/screen-recorder/', label: 'Screen Recorder' },
      { href: '/screen-studio-alternative/', label: 'Screen Studio Alternative' },
      { href: '/for-developers/', label: 'For Developers' },
      { href: '/docs/#zooms', label: 'Zoom Documentation' },
    ],
  },
  {
    slug: 'for-developers',
    crumb: 'For Developers',
    title: 'Screen Recording & Bug Reproduction Studio for Developers — Framely',
    description:
      'Record bug repros and PR walkthroughs privately in your browser, zoom onto failing UI states, mask emails/tokens with Solid Mask, add captions, and export MP4 or GIF locally.',
    h1: 'Screen Recording for Developers, Bug Repros & PR Walkthroughs',
    lead: 'Share crisp repro videos in GitHub pull requests and bug tickets without uploading proprietary codebases, `.env` secrets, or staging dashboards to third-party servers.',
    primaryCtaLabel: 'Record a Bug Repro',
    workflowSteps: [
      'Capture the failing tab or window locally in Chrome/Edge/Brave—zero sign-in and zero upload telemetry.',
      'Press `S` to trim idle setup, `Z` to zoom onto console errors or DOM behavior, and `M` to mark reproduction steps.',
      'Run Privacy Detection or draw opaque Solid Masks over email addresses, tokens, or staging URLs—reviewing every uncertain tracked range before exporting compact MP4 or Animated GIF.',
    ],
    capabilities: [
      'Opaque Solid Mask export concealment across MP4, WebM, GIF, and PNG outputs',
      'Fast trim, `1.25x–2x` speed-up over slow builds, and small-footprint GIF / 720p MP4 presets',
      'Optional Chrome extension (`activeTab`) and open-source Python Desktop Bridge (`127.0.0.1`) for IDE cursor tracking',
      'MIT licensed (`github.com/Rhythm-Sanghi/Framely`) with inspectable Zero-Upload Network Audit',
    ],
    limitations: [
      'Framely exports standard files rather than hosting public team share URLs; drag exported MP4s or GIFs directly into GitHub PRs or Jira/Linear.',
      'Portable `.framely` archives retain unmasked original recordings for non-destructive editing—always share exported video/image files externally, not raw `.framely` archives.',
    ],
    related: [
      { href: '/screen-recorder/', label: 'Browser Screen Recorder' },
      { href: '/loom-alternative/', label: 'Loom Alternative' },
      { href: '/privacy/', label: 'Privacy & Redaction Disclosure' },
      { href: '/docs/#overlays', label: 'Overlays & Privacy Docs' },
    ],
  },
  {
    slug: 'for-educators',
    crumb: 'For Educators',
    title: 'Free Screen & Lesson Recorder for Educators & Students — Framely',
    description:
      'Record lessons, homework walkthroughs, and slides in your browser with no 5-minute time caps, plus webcam layouts, silence trimming, on-device captions, and SRT transcripts.',
    h1: 'Screen & Lesson Recording for Educators & Students',
    lead: 'Create clear tutorials, code reviews, and lecture explainers with zero 5-minute recording caps, zero watermarks, downloadable transcripts, and complete offline caption editing.',
    primaryCtaLabel: 'Start Recording a Lesson',
    workflowSteps: [
      'Record your slides or browser tab alongside webcam Picture-in-Picture or Presenter mode using the built-in Teleprompter for lecture scripts.',
      'Clean up background fan hum via Voice Enhance, trim awkward dead air via Detect Silences, and generate on-device captions.',
      'Export standard `.mp4` videos plus `.SRT`/`.VTT`/`.TXT` transcripts ready for Moodle, Canvas, Google Classroom, or YouTube.',
    ],
    capabilities: [
      'No 5-minute recording ceiling and no 25-video account limit',
      'Built-in floating Teleprompter window during capture',
      'Multi-chapter markers (`M`) and individual chapter/range exports for splitting long modules',
      'Downloadable `.SRT`, `.VTT`, and `.TXT` notes alongside clean 1080p/720p MP4',
    ],
    limitations: [
      'Framely has no built-in LMS hosting or student viewer analytics—upload exported `.mp4` and `.vtt` files to your existing school portal.',
      'Long multi-hour lectures remain constrained by free local browser disk quota; back up important raw sessions with `.framely` archives.',
    ],
    related: [
      { href: '/auto-captions/', label: 'Automatic Captions' },
      { href: '/audio-cleanup/', label: 'Audio Cleanup' },
      { href: '/webcam-recorder/', label: 'Webcam Studio' },
      { href: '/docs/#export', label: 'Export & Chapters Docs' },
    ],
  },
  {
    slug: 'for-creators',
    crumb: 'For Creators',
    title: 'Free Browser Video Studio for Vertical & Landscape Creators — Framely',
    description:
      'Turn screen captures or phone recordings into polished 16:9 YouTube, 9:16 Reels/Shorts/TikTok, or 4:5 portrait videos with safe-area guides, custom camera layouts, and captions.',
    h1: 'Multi-Format Creator Studio for Tutorials & Short-Form Video',
    lead: 'Publish landscape desktop walkthroughs and portrait short-form clips from one timeline—preserving your webcam placement, safe captions, and custom styles across aspect ratios.',
    primaryCtaLabel: 'Open Creator Studio',
    workflowSteps: [
      'Import an OS phone recording or capture a fresh walkthrough directly in desktop Chrome/Edge/Brave.',
      'Switch cleanly between `16:9`, `9:16`, `4:5`, `1:1`, and custom dimensions while toggling social safe-area preview guides.',
      'Use YouTube, Shorts, Reels, TikTok, or LinkedIn export presets—non-destructively previewing framing without breaking your master project.',
    ],
    capabilities: [
      'Independent camera coordinates stored per aspect ratio (`16:9` vs `9:16` / `4:5`)',
      'Advisory safe-area guides keeping burned-in portrait captions clear of bottom mobile overlays',
      'Background music track with automatic voice ducking, fades, and Batch Pack multi-aspect export',
      'Browser, macOS, Windows, and phone device frames with crisp wallpapers and shadow polish',
    ],
    limitations: [
      'Framely does not publish directly to YouTube/TikTok APIs or connect social accounts—download finished `.mp4` files cleanly to upload anywhere.',
      'Social safe zones are advisory guides only; platform UI overlays vary by device and app release.',
    ],
    related: [
      { href: '/video-editor/', label: 'Video Editor Overview' },
      { href: '/auto-captions/', label: 'Auto Captions' },
      { href: '/auto-zoom/', label: 'Spring Zooms' },
      { href: '/docs/#looks-layouts', label: 'Styles & Formats Docs' },
    ],
  },
  {
    slug: 'loom-alternative',
    crumb: 'Loom Alternative',
    title: 'Free, Open-Source Loom Alternative (No 5-Min Limit) — Framely',
    description:
      'Compare Framely vs Loom for free screen recording: zero 5-minute video limits, zero account walls, local MP4/WebM export, and complete client-side privacy vs hosted team links.',
    h1: 'Framely as a Free, Local-First Loom Alternative',
    lead: 'Want clean screen + camera walkthroughs without hitting Loom’s 5-minute free limit, 25-video cap, or mandatory cloud account? Here is an honest side-by-side comparison.',
    primaryCtaLabel: 'Try Framely Without an Account',
    workflowSteps: [
      'Open framely.works in Chrome, Edge, or Brave—no signup required.',
      'Record your screen, webcam, or audio locally, edit out pauses, and add zooms or captions right inside the tab.',
      'Export standard watermark-free MP4 or WebM files to share over Slack, email, GitHub, Drive, or YouTube.',
    ],
    capabilities: [
      'Free MIT open-source software with zero watermarks or monthly per-user pricing',
      'No 5-minute free video ceiling or 25-video Starter quota',
      '1080p–4K local MP4 export included free (`WebCodecs`), plus free on-device Whisper captions',
      'Zero cloud uploads of sensitive dashboards, unreleased product UI, or customer data',
    ],
    limitations: [
      'Where Loom is stronger: instant hosted `loom.com/share` links, zero-export link copying, viewer comment threads, emoji reactions, engagement analytics, and Slack/Jira workspace video libraries.',
      'Framely generates local files rather than hosted share URLs, making it best when you already attach clips to GitHub, Slack, Drive, LMS portals, or YouTube.',
    ],
    comparisonTable: {
      verifiedNote: 'Competitor details verified against official Loom pricing & Starter plan documentation on 2026-12-17 (`loom.com`).',
      competitorName: 'Loom Starter (Free)',
      competitorPaidNote: 'Paid Business (~$15–$18/user/mo) / Business + AI (~$20–$24/user/mo)',
      rows: [
        ['Price for core MP4 downloads', '$0 forever (MIT open source)', 'Downloads require Business plan (~$15/user/mo billed annually)'],
        ['Recording length limit (free)', 'Browser storage / disk quota dependent (no artificial 5-min cap)', '5 minutes per video on Starter'],
        ['Stored video count (free)', 'Local disk / IndexedDB space dependent', '25 videos per person on Starter'],
        ['Account required', 'None', 'Required'],
        ['Where video lives', 'Local device (IndexedDB / OPFS)', 'Hosted on Loom cloud workspaces'],
        ['Hosted share link & viewer comments', 'Not included (file export workflow)', 'Strong native strength (instant share URLs + reactions)'],
        ['Zoom keyframes & multi-track timeline', 'Built in free (spring zoom, speed, silence trim, layouts)', 'Trim/stitch + AI editing require paid tiers'],
      ],
    },
    related: [
      { href: '/screen-recorder/', label: 'Browser Screen Recorder' },
      { href: '/for-developers/', label: 'For Developers' },
      { href: '/screen-studio-alternative/', label: 'Framely vs Screen Studio' },
      { href: '/privacy/', label: 'Privacy Architecture' },
    ],
  },
  {
    slug: 'screen-studio-alternative',
    crumb: 'Screen Studio Alternative',
    title: 'Cross-Platform Browser Screen Studio Alternative — Framely',
    description:
      'Compare Framely vs Screen Studio for product demos on Windows, Linux, and macOS: free spring zooms, camera framing, device mockups, captions, and MP4 exports right in the browser.',
    h1: 'Framely vs. Screen Studio for Demo Videos',
    lead: 'Love Screen Studio’s polished zoomed walkthrough aesthetic but need it free, open-source, or cross-platform on Windows or Linux? Compare both tools honestly.',
    primaryCtaLabel: 'Open Framely Demo',
    workflowSteps: [
      'Launch Framely directly in Chrome, Edge, or Brave on Windows, macOS, or Linux—or import an existing screen video.',
      'Apply Studio Looks (wallpapers, padding, device frames), add spring zooms (`Z` or Suggest Zooms), and frame your webcam per aspect ratio.',
      'Clean speech, generate on-device captions, conceal secrets with Solid Masks, and export MP4 free without watermarks.',
    ],
    capabilities: [
      'Runs in desktop browsers across Windows, Linux, and macOS (Screen Studio is macOS-only)',
      'Completely free and MIT open source (no $9/mo annual or $29/mo subscription needed to unlock exports)',
      'Built-in voice enhancement, silence removal, Solid Mask privacy redaction, and `.SRT`/`.VTT` subtitle workflows',
      'Optional Chrome extension and local Python bridge add smooth click-tracked zoom coordinates across desktop windows',
    ],
    limitations: [
      'Where Screen Studio is stronger: native macOS Apple Silicon performance, deep OS-level cursor & keyboard hooks across any native desktop app without companion installs, hardware ProRes export, and polished native preset workflows.',
      'Framely’s browser pipeline (`getDisplayMedia` + `WebCodecs`) delivers best results on desktop Chromium and requires an optional companion for cross-app OS cursor coordinates.',
    ],
    comparisonTable: {
      verifiedNote: 'Competitor details verified against official Screen Studio documentation & pricing (`screen.studio`) on 2026-12-17.',
      competitorName: 'Screen Studio',
      competitorPaidNote: 'Subscription: $9/mo billed yearly ($108/yr) or $29/mo monthly (educational discount available)',
      rows: [
        ['Operating systems', 'Browser (Windows, Linux, macOS Chromium)', 'Native macOS only (Ventura 13.1+; no Windows/Linux version)'],
        ['Price to export watermark-free', '$0 forever (MIT open source)', 'Active paid subscription required ($9/mo annual or $29/mo monthly)'],
        ['Automatic OS cursor zoom capture', 'Available via optional Chrome extension / local Python bridge', 'Strong native strength (built-in OS cursor & window hooks)'],
        ['Manual zooms & Studio Look framing', 'Included free (spring zoom, device frames, 3D tilt, wallpapers)', 'Included native Apple Silicon accelerated pipeline'],
        ['Captions & filler cleanup', 'On-device Whisper models + inline editor + `.SRT`/`.VTT`', 'Built-in captions & transcript features'],
        ['Browser editing tools & privacy mask', 'Multi-track timeline, Solid Mask + OCR scan, audio filters', 'Focused primarily on demo zoom/cursor polishing'],
      ],
    },
    related: [
      { href: '/auto-zoom/', label: 'Automatic & Spring Zoom' },
      { href: '/loom-alternative/', label: 'Framely vs Loom' },
      { href: '/for-creators/', label: 'For Creators' },
      { href: '/compatibility/', label: 'Compatibility Guide' },
    ],
  },
];

function buildComparisonTableHtml(table) {
  if (!table) return '';
  return `
    <section aria-labelledby="h-compare">
      <h2 id="h-compare">Side-by-side comparison</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Capability</th>
              <th>Framely (v2.2.0 candidate)</th>
              <th>${escapeHtml(table.competitorName)}</th>
            </tr>
          </thead>
          <tbody>
            ${table.rows
              .map(
                ([feat, fVal, cVal]) => `
              <tr>
                <td><strong>${escapeHtml(feat)}</strong></td>
                <td>${escapeHtml(fVal)}</td>
                <td>${escapeHtml(cVal)}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
      <p style="font-size:0.85rem;color:var(--text-muted)">
        ${formatInline(table.verifiedNote)} ${formatInline(table.competitorPaidNote)}.
      </p>
    </section>
  `;
}

function renderPage(page) {
  const canonical = `https://framely.works/${page.slug}/`;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Framely', item: 'https://framely.works/' },
          { '@type': 'ListItem', position: 2, name: page.crumb, item: canonical },
        ],
      },
      {
        '@type': 'SoftwareApplication',
        name: 'Framely',
        applicationCategory: 'MultimediaApplication',
        operatingSystem: 'Web browser (desktop Chromium recommended)',
        url: canonical,
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      },
    ],
  };

  return `<!doctype html>
<html lang="en" class="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#0C0C0E" />
    <link rel="canonical" href="${canonical}" />
    <link rel="icon" type="image/svg+xml" href="/icon.svg" />
    <link rel="alternate icon" type="image/x-icon" href="/favicon.ico" />
    <link rel="stylesheet" href="/site-pages.css" />
    <title>${escapeHtml(page.title)}</title>
    <meta name="description" content="${escapeHtml(page.description)}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Framely" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:title" content="${escapeHtml(page.title)}" />
    <meta property="og:description" content="${escapeHtml(page.description)}" />
    <meta property="og:image" content="https://framely.works/og-image.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(page.title)}" />
    <meta name="twitter:description" content="${escapeHtml(page.description)}" />
    <meta name="twitter:image" content="https://framely.works/og-image.png" />
    <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
  </head>
  <body>
    <a class="skip-link" href="#main">Skip to content</a>
    <header class="site-header">
      <div class="header-inner">
        <a class="brand-link" href="/">
          <img src="/icon.svg" alt="" width="24" height="24" />
          <span>Framely</span>
        </a>
        <nav class="top-nav" aria-label="Primary navigation">
          <a href="/">Home</a>
          <a href="/#examples">Examples</a>
          <a href="/tools/">Tools</a>
          <a href="/docs/">Docs</a>
          <a href="/compatibility/">Compatibility</a>
          <a href="/privacy/">Privacy</a>
          <a class="cta-link" href="/">Open Framely</a>
        </nav>
      </div>
    </header>

    <main id="main" class="page-shell">
      <ol class="breadcrumb" aria-label="Breadcrumb">
        <li><a href="/">Framely</a> /</li>
        <li aria-current="page">${escapeHtml(page.crumb)}</li>
      </ol>

      <div class="hero-block">
        <h1>${escapeHtml(page.h1)}</h1>
        <p class="lead">${escapeHtml(page.lead)}</p>
        <div class="action-row">
          <a class="cta-link" href="/">${escapeHtml(page.primaryCtaLabel)}</a>
          <a class="cta-secondary" href="/#examples">Watch Product Examples</a>
        </div>
      </div>

      <div class="content-flow">
        <section aria-labelledby="h-workflow">
          <h2 id="h-workflow">How the workflow works</h2>
          <ol>
            ${page.workflowSteps.map((s) => `<li>${formatInline(s)}</li>`).join('\n            ')}
          </ol>
        </section>

        <section aria-labelledby="h-capabilities">
          <h2 id="h-capabilities">Verified capabilities</h2>
          <ul>
            ${page.capabilities.map((c) => `<li>${formatInline(c)}</li>`).join('\n            ')}
          </ul>
        </section>

        ${buildComparisonTableHtml(page.comparisonTable)}

        <section aria-labelledby="h-limits">
          <h2 id="h-limits">Practical scope &amp; limitations</h2>
          <div class="callout">
            <ul>
              ${page.limitations.map((l) => `<li>${formatInline(l)}</li>`).join('\n              ')}
            </ul>
          </div>
        </section>

        <section aria-labelledby="h-related">
          <h2 id="h-related">Related pages &amp; documentation</h2>
          <div class="action-row">
            ${page.related
              .map((r) => `<a class="cta-secondary" href="${r.href}">${escapeHtml(r.label)}</a>`)
              .join('\n            ')}
          </div>
        </section>
      </div>
    </main>

    <footer class="site-footer">
      <div class="footer-inner">
        <span>framely.works &middot; Free, open-source MIT software</span>
        <nav class="footer-links" aria-label="Footer navigation">
          ${[...FOOTER_GROUPS.product, ...FOOTER_GROUPS.useCases.slice(0, 3), ...FOOTER_GROUPS.resources]
            .map((l) =>
              l.external
                ? `<a href="${l.href}" target="_blank" rel="noreferrer">${escapeHtml(l.label)}</a>`
                : `<a href="${l.href}">${escapeHtml(l.label)}</a>`
            )
            .join('\n          ')}
        </nav>
      </div>
    </footer>
  </body>
</html>
`;
}

async function main() {
  for (const page of PAGES) {
    const dir = path.join(PUBLIC_DIR, page.slug);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'index.html'), renderPage(page), 'utf8');
  }
  console.log(`Generated ${PAGES.length} static public pages cleanly under public/.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
