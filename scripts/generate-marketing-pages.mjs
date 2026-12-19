import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  escapeHtml,
  renderPublicHeader,
  renderPublicFooter,
} from './public-shell.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');

/**
 * Generates consumer-grade, zero-Studio-JS public product, use-case, and comparison pages.
 * Every page uses approved `/media/showcase/` media, plain-language benefits, and deep links.
 */
const PAGES = [
  {
    slug: 'screen-recorder',
    kind: 'product',
    crumb: 'Screen Recorder',
    title: 'Screen Recorder — Record Your Screen in the Browser | Framely',
    description:
      'Record your display, window, or browser tab in Chrome, Edge, or Brave without creating an account or adding watermarks. Your recordings stay on your device.',
    h1: 'Record your screen. Keep it yours.',
    lead: 'Capture an entire monitor, a single app window, or a browser tab straight from your browser—with microphone audio, optional camera framing, and instant entry into Studio.',
    ctaHref: '/?intent=record',
    ctaLabel: 'Start recording',
    secondaryHref: '/?intent=demo',
    secondaryLabel: 'Try the demo',
    microNote: 'Desktop Chrome, Edge, and Brave · Free, ad-free, watermark-free',
    media: {
      badge: 'Screen capture · Finished walkthrough',
      poster: '/media/showcase/reset/review-queue-finished-wide.webp',
      video: '/media/showcase/reset/review-queue-finished-wide.mp4',
      alt: 'Finished Framely screen recording walkthrough showing crisp framing and smooth cursor emphasis',
      caption: 'Recorded locally in the browser and refined in Framely Studio without cloud processing.',
    },
    benefits: [
      {
        title: 'Choose what you share',
        body: 'Use your browser’s built-in picker to record a full display, one application window, or a single tab—nothing captures without your explicit permission.',
      },
      {
        title: 'Resilient crash recovery',
        body: 'Longer captures save continuously to local browser storage as you go, helping recover interrupted sessions if a tab closes unexpectedly.',
      },
      {
        title: 'Zero upload wait times',
        body: 'Stop recording and begin trimming, zooming, or adding captions immediately on your machine instead of waiting for cloud transcoding.',
      },
    ],
    workflowHeading: 'From capture to finished walkthrough',
    steps: [
      { label: '01 · Set up safely', title: 'Camera and mic stay off until clicked', body: 'Open Recording Setup to pick Screen or Screen + Cam, verify microphone levels manually, and set an optional countdown.' },
      { label: '02 · Mark moments live', title: 'Pause, resume, and bookmark chapters', body: 'Drop chapter markers on the fly during longer demos so key steps are easy to find once you open Studio.' },
      { label: '03 · Polish locally', title: 'Refine and export watermark-free', body: 'Trim quiet pauses, add smooth focus zooms, conceal sensitive values, and download crisp MP4, WebM, or GIF files.' },
    ],
    limitsHeading: 'Browser & device scope',
    limits: [
      'Screen recording relies on browser display-capture support and works best on desktop Chrome, Edge, and Brave.',
      'Phone and tablet browsers do not expose web screen capture; record with your device’s built-in screen recorder and choose Import video in Framely.',
      'System and tab audio options vary by operating system and browser permissions.',
    ],
    related: [
      { href: '/video-editor/', label: 'Explore Video Editor' },
      { href: '/for-developers/', label: 'Bug Reporting Workflow' },
      { href: '/compatibility/', label: 'Compatibility Guide' },
      { href: '/docs/#recording', label: 'Recording Documentation' },
    ],
  },
  {
    slug: 'video-editor',
    kind: 'product',
    crumb: 'Video Editor',
    title: 'Browser Video Editor — Trim, Reframe, Zoom & Caption | Framely',
    description:
      'Make every edit count in your browser. Cut pauses cleanly, reframe for desktop or portrait video, style backgrounds, add captions, and export MP4 or WebM with no watermarks.',
    h1: 'Make every edit count.',
    lead: 'Bring fresh captures or existing MP4, WebM, and MOV recordings into an uncluttered Studio timeline built for fast tutorials, demos, and clear storytelling.',
    ctaHref: '/?intent=demo',
    ctaLabel: 'Open Demo in Studio',
    secondaryHref: '/?intent=import',
    secondaryLabel: 'Import a video',
    microNote: 'Non-destructive timeline · Local export · No account required',
    media: {
      badge: 'Framely Studio · Looks & Framing',
      poster: '/media/showcase/campaign/feature-studio-looks.webp',
      video: '/media/showcase/campaign/feature-studio-looks.mp4',
      alt: 'Framely Studio workspace demonstrating Product Demo, Tutorial, and Minimal Look framing without losing edits',
      caption: 'Switch visual Look presets, framing, and proportions cleanly without erasing your cuts or captions.',
    },
    benefits: [
      {
        title: 'Clean multi-track precision',
        body: 'Split clips at the playhead, drag trims, hold freeze frames, speed up slow builds, or remove pauses cleanly with full undo and redo.',
      },
      {
        title: 'Layouts that adapt per format',
        body: 'Switch between 16:9 widescreen, 9:16 Reels/Shorts, 4:5 portrait, and 1:1 square—your webcam size and corner placement save separately for each.',
      },
      {
        title: 'Flexible local exports',
        body: 'Download standard MP4 or WebM video, compact GIF loops, lossless still frames, standalone WAV/Opus audio, or timed caption files.',
      },
    ],
    workflowHeading: 'Built for focused editing',
    steps: [
      { label: '01 · Trim cleanly', title: 'Cut dead air in seconds', body: 'Select multiple clips, apply ripple deletes to close gaps safely, and snap trims to edit points or chapter markers.' },
      { label: '02 · Frame with Studio Looks', title: 'Add balanced polish', body: 'Choose Product Demo, Tutorial, or Minimal device framing with subtle wallpapers—zero clutter, fully reversible.' },
      { label: '03 · Protect sensitive details', title: 'Mask before you share', body: 'Cover tokens or personal info with opaque masks, review moving tracks, and save a portable project backup anytime.' },
    ],
    limitsHeading: 'What to expect',
    limits: [
      'Designed around crisp sequential storytelling and screen walkthroughs rather than heavy Hollywood visual effects.',
      'Maximum hardware-accelerated MP4 resolution (up to 4K) depends on your computer and browser codec support; WebM fallback is offered explicitly if needed.',
    ],
    related: [
      { href: '/screen-recorder/', label: 'Browser Screen Recorder' },
      { href: '/auto-captions/', label: 'On-Device Captions' },
      { href: '/audio-cleanup/', label: 'Audio Cleanup' },
      { href: '/docs/#timeline', label: 'Timeline & Shortcuts Docs' },
    ],
  },
  {
    slug: 'webcam-recorder',
    kind: 'product',
    crumb: 'Webcam Recorder',
    title: 'Browser Webcam & Voice Recorder with Camera Layouts — Framely',
    description:
      'Record camera-only, picture-in-picture, split-screen, or voice narration right in your browser. Permissions stay off until you enable preview manually.',
    h1: 'Look natural on camera beside your work.',
    lead: 'Capture standalone camera takes, smooth picture-in-picture walkthroughs, or crisp voiceovers—with flexible Studio layouts and optional on-device background blur.',
    ctaHref: '/?intent=webcam',
    ctaLabel: 'Open Camera Setup',
    secondaryHref: '/?intent=demo',
    secondaryLabel: 'Try the demo',
    microNote: 'Explicit camera/mic consent · Independent camera tracks · No uploads',
    media: {
      badge: 'Recording setup · Explicit camera & mic consent',
      poster: '/media/webcam-camera-preview.webp',
      alt: 'Framely Camera recording setup showing inactive camera guard, microphone level test, countdown selector, and Record Camera button',
      caption: 'Preview camera and microphone only on explicit click, then configure corner or split presenter layouts in Studio.',
    },
    benefits: [
      {
        title: 'Hardware respects your privacy',
        body: 'Opening Recording Setup never activates your camera or microphone automatically—preview feeds only start when you ask.',
      },
      {
        title: 'Dynamic timeline layouts',
        body: 'Keep your camera tucked in a rounded corner during UI walkthroughs, then switch to Presenter or Split Screen during introductions.',
      },
      {
        title: 'Optional backdrop blur & cutout',
        body: 'Soften or replace a busy room background directly inside your browser after downloading a compact segmentation model once.',
      },
    ],
    workflowHeading: 'Simple three-step capture',
    steps: [
      { label: '01 · Pick Camera or Voice', title: 'Select only what you need', body: 'Choose Camera for face-to-camera takes, Screen + Cam for dual tracks, or Voice for standalone audio narration.' },
      { label: '02 · Check levels & frame', title: 'Test mic without guesswork', body: 'Verify live signal strength and clipping warnings using the microphone check before clicking Record.' },
      { label: '03 · Reframe per aspect', title: 'Keep portrait crops centered', body: 'Resize or drag your camera directly on the preview canvas; 16:9 and 9:16 coordinates stay independent.' },
    ],
    limitsHeading: 'Camera & mobile boundaries',
    limits: [
      'Negotiated camera resolution and frame rate depend on your hardware webcam and browser driver limits.',
      'Background segmentation effects require downloading a small optional model once before working offline.',
      'Switching away from the browser tab or locking a mobile phone during recording may pause OS media streams.',
    ],
    related: [
      { href: '/screen-recorder/', label: 'Screen + Cam Recording' },
      { href: '/audio-cleanup/', label: 'Voice Cleanup' },
      { href: '/compatibility/', label: 'Device & Mobile Support' },
      { href: '/docs/#looks-layouts', label: 'Camera Layouts Guide' },
    ],
  },
  {
    slug: 'auto-captions',
    kind: 'product',
    crumb: 'Auto Captions',
    title: 'Give Every Word a Caption — Private Local Subtitles | Framely',
    description:
      'Generate speech captions directly in your browser without uploading audio. Edit transcripts inline, trim filler pauses, style subtitles, and export SRT, VTT, or text files.',
    h1: 'Give every word a caption.',
    lead: 'Create clean, readable subtitles right on your computer—without sending private calls or internal walkthrough audio to third-party transcription servers.',
    ctaHref: '/?intent=demo-captions',
    ctaLabel: 'Try Captions in Studio',
    secondaryHref: '/?intent=demo',
    secondaryLabel: 'Try interactive demo',
    microNote: 'On-device models · Inline editor · SRT, VTT & text export',
    media: {
      badge: 'On-device captions · Live transcript editor',
      poster: '/media/showcase/campaign/feature-captions-on-device.webp',
      video: '/media/showcase/campaign/feature-captions-on-device.mp4',
      alt: 'Framely Studio displaying timed phrase captions and inline transcript correction',
      caption: 'Download a speech model once for offline transcription, or import and edit existing SRT and VTT subtitles anytime.',
    },
    benefits: [
      {
        title: 'Choose English or Multilingual',
        body: 'Start quickly with compact English captions or install the Multilingual model for broader accuracy—nothing downloads until you click.',
      },
      {
        title: 'Edit every word & cue inline',
        body: 'Click any line in your transcript to jump the playhead, fix names or technical terms manually, split long phrases cleanly, and spot filler pauses.',
      },
      {
        title: 'Safe portrait placement',
        body: 'Keep burned-in captions readable above phone bottom interfaces on vertical videos while keeping preview and export completely aligned.',
      },
    ],
    workflowHeading: 'Clean subtitle workflow',
    steps: [
      { label: '01 · Download once', title: 'On-device when you want it', body: 'Open Captions inside Studio to download English or Multilingual speech models once for future offline reuse—or remove them anytime.' },
      { label: '02 · Polish quickly', title: 'Search, split & check fillers', body: 'Find specific words, audition highlighted filler suggestions, and keep your edited cues untouched unless you explicitly replace them.' },
      { label: '03 · Burn in or export', title: 'Use styled captions or files', body: 'Pick clean editorial subtitle themes in exported video or download UTF-8 subtitle and transcript files separately.' },
    ],
    limitsHeading: 'Honest transcription limits',
    limits: [
      'Automatic speech captioning requires a one-time online download of open speech weights (~39 MB English or ~73 MB Multilingual) before working offline.',
      'Accuracy depends on microphone clarity, speaking pace, and background noise—always proofread names and technical terms before exporting.',
      'Current open speech models generate editable phrase-level timing blocks rather than word-by-word karaoke highlights.',
    ],
    related: [
      { href: '/audio-cleanup/', label: 'Clean Audio Before Captions' },
      { href: '/for-educators/', label: 'Lesson Subtitles Workflow' },
      { href: '/tools/', label: 'On-Device Intelligence Directory' },
      { href: '/docs/#captions', label: 'Captions Documentation' },
    ],
  },
  {
    slug: 'audio-cleanup',
    kind: 'product',
    crumb: 'Audio Cleanup',
    title: 'Local Browser Audio Cleanup & Silence Removal | Framely',
    description:
      'Reduce room rumble, balance spoken levels, trim dead air pauses, add voiceovers, and compare A/B audio before and after processing right inside your browser.',
    h1: 'Clear speech without a sound booth.',
    lead: 'Strip low-end laptop fan hum, gently smooth vocal levels, review quiet pauses before cutting, and compare filtered audio against your original recording in one click.',
    ctaHref: '/?intent=demo-audio',
    ctaLabel: 'Open Audio Controls in Studio',
    secondaryHref: '/?intent=demo',
    secondaryLabel: 'Try the demo',
    microNote: 'Before / after comparison · Silence review · WAV, Opus & MP4 audio',
    mediaDuo: [
      {
        badge: 'Before · Original microphone recording',
        poster: '/media/showcase/campaign/feature-audio-cleanup-before.webp',
        video: '/media/showcase/campaign/feature-audio-cleanup-before.mp4',
        alt: 'Original voice take inside Framely before enabling local speech cleanup filters',
        caption: 'Unfiltered microphone take prior to Voice Enhance and noise trim.',
      },
      {
        badge: 'After · Filtered cleanly in Studio',
        poster: '/media/showcase/campaign/feature-audio-cleanup-after.webp',
        video: '/media/showcase/campaign/feature-audio-cleanup-after.mp4',
        alt: 'Same voice recording inside Framely after applying Voice Enhance and Noise Reduction',
        caption: 'Cleaned spoken audio using identical filtering shared across preview and final export.',
      },
    ],
    benefits: [
      {
        title: 'Consistent preview & export',
        body: 'Hear exact high-pass Voice Enhance warmth, background hum reduction, fade ramps, and level balancing live before rendering.',
      },
      {
        title: 'Reviewable silence trimming',
        body: 'Scan long dead air across your timeline, inspect detected quiet sections visually on the track, and remove only what slows your point down.',
      },
      {
        title: 'Voiceovers & background music',
        body: 'Record extra narration clips right inside the timeline or add music tracks that duck subtly underneath your voice.',
      },
    ],
    workflowHeading: 'Tune sound in three clicks',
    steps: [
      { label: '01 · Enhance clarity', title: 'Trim rumble and 50/60 Hz hum', body: 'Switch on Voice Enhance and background rumble trim while toggling A/B Bypass to judge every change honestly.' },
      { label: '02 · Balance & fade', title: 'Check clipping feedback cleanly', body: 'Adjust clip gain and smooth Fade In / Fade Out ramps while keeping an eye on estimated peak levels.' },
      { label: '03 · Export video or audio', title: 'Keep synced sound anywhere', body: 'Download finished MP4 video with matched audio, or export standalone uncompressed WAV audio directly.' },
    ],
    limitsHeading: 'What audio filters cannot do',
    limits: [
      'Automatic Gain Leveling applies dynamic compression leveling rather than calibrated broadcast loudness normalization.',
      'Local EQ and high-pass filters reduce steady fan or electrical hum cleanly, though heavy room echo or loud background music remains audible.',
    ],
    related: [
      { href: '/auto-captions/', label: 'Generate Captions from Clean Audio' },
      { href: '/for-educators/', label: 'Educator Recording Tips' },
      { href: '/video-editor/', label: 'Timeline Speed & Transitions' },
      { href: '/docs/#audio', label: 'Audio Documentation' },
    ],
  },
  {
    slug: 'auto-zoom',
    kind: 'product',
    crumb: 'Automatic Zoom',
    title: 'Browser Screen Recorder with Smooth Spring Zoom | Framely',
    description:
      'Highlight buttons, code, and interface transitions automatically with Suggest Zooms or place manual spring-physics keyframes right on your browser timeline.',
    h1: 'Guide attention right to the click.',
    lead: 'Instead of tiny unreadable UI on laptop recordings, focus your viewer naturally onto buttons, forms, and menus using smooth spring zoom animations.',
    ctaHref: '/?intent=demo-zoom',
    ctaLabel: 'Try Zooms in Studio',
    secondaryHref: '/screen-studio-alternative/',
    secondaryLabel: 'Compare vs desktop zoom tools',
    microNote: 'Interactive focal target · Automatic suggestions · Works on imported clips',
    media: {
      badge: 'Suggested zoom · Motion & click focus',
      poster: '/media/showcase/campaign/feature-autozoom-suggested.webp',
      video: '/media/showcase/campaign/feature-autozoom-suggested.mp4',
      alt: 'Framely automatically placing editable spring zoom keyframes over changing screen regions',
      caption: 'Review suggested zoom blocks cleanly on the timeline, move any target crosshair manually, or undo with one keystroke.',
    },
    benefits: [
      {
        title: 'Natural spring curves',
        body: 'Pick Restrained, Balanced, or Snappy motion timing so zooms glide rather than snapping mechanically.',
      },
      {
        title: 'Precision manual reticle',
        body: 'Press Z anywhere on the timeline and drag the visual focal crosshair directly over the button or snippet you want enlarged.',
      },
      {
        title: 'Works even on imports',
        body: 'Already recorded in another tool? Import your MP4 or MOV clip and run visual motion zoom suggestions right inside Studio.',
      },
    ],
    workflowHeading: 'Combine auto suggestions with control',
    steps: [
      { label: '01 · Propose focus areas', title: 'Run Suggest Zooms', body: 'Framely scans recorded clicks or visual UI changes across frames and proposes calm, non-dizzy zoom blocks.' },
      { label: '02 · Aim or fine-tune', title: 'Adjust scale and duration', body: 'Drag zoom edges directly on the track or customize zoom magnification and hold time in the inspector.' },
      { label: '03 · Lock and export', title: 'Protect edits while polishing', body: 'Lock your Zoom track when timing is final so ripple deletions on video clips stay safe and predictable.' },
    ],
    limitsHeading: 'Pointer tracking note',
    limits: [
      'Automatic pointer coordinates across external browser tabs or desktop apps require pairing one of Framely’s optional local cursor companions.',
      'Without companions, imported videos analyze visual frame changes and manual Z keyframes give exact control anytime.',
    ],
    related: [
      { href: '/screen-recorder/', label: 'Browser Screen Recorder' },
      { href: '/for-developers/', label: 'Developer Bug Demos' },
      { href: '/screen-studio-alternative/', label: 'Framely vs Screen Studio' },
      { href: '/docs/#zooms', label: 'Zoom Documentation' },
    ],
  },
  {
    slug: 'for-developers',
    kind: 'use-case',
    crumb: 'For Developers',
    title: 'Screen Recording for Developers & Bug Reports | Framely',
    description:
      'Capture failing interfaces locally, zoom onto console output or buttons, mask visible tokens and emails, add concise captions, and export small MP4 or GIF files for GitHub PRs.',
    h1: 'Record bug repros without leaking secrets.',
    lead: 'Capture tricky state bugs and pull request walkthroughs right inside Chrome—zoom onto the exact failing UI, mask visible tokens before export, and attach crisp MP4 or GIF clips to issues.',
    ctaHref: '/?intent=record',
    ctaLabel: 'Record a Bug Repro',
    secondaryHref: '/privacy/',
    secondaryLabel: 'Verify local-first boundary',
    microNote: 'Zero uploads · Solid Mask concealment · Fast GIF & 720p/1080p MP4',
    media: {
      badge: 'Developer walkthrough · Zoom & Export control',
      poster: '/media/showcase/campaign/feature-manual-zoom-cursor.webp',
      video: '/media/showcase/campaign/feature-manual-zoom-cursor.mp4',
      alt: 'Developer screen recording zoomed closely onto an application interface control in Framely Studio',
      caption: 'Enlarge cramped developer UI controls cleanly before exporting compact clips for pull requests.',
    },
    benefits: [
      {
        title: 'Keep internal apps private',
        body: 'Staging dashboards, localhost ports, and unreleased features stay completely on your computer instead of uploading to hosted video clouds.',
      },
      {
        title: 'Conceal sensitive text',
        body: 'Place opaque Solid Masks manually—or run on-device sensitive-text detection—and confirm uncertain tracked frames cleanly before exporting.',
      },
      {
        title: 'Lightweight issue attachments',
        body: 'Speed through long build waits at up to 2x, trim idle setup steps, and export small-footprint MP4 or looping GIF clips for PR comments.',
      },
    ],
    workflowHeading: 'The 60-second PR walkthrough',
    steps: [
      { label: '01 · Capture the window', title: 'Record repro cleanly', body: 'Select only the browser tab or local app window showing the issue—no extra desktop clutter or account logins.' },
      { label: '02 · Focus & redact', title: 'Zoom errors, mask secrets', body: 'Drop a zoom over the failing control and cover staging keys or emails using opaque Solid Masks.' },
      { label: '03 · Attach & share', title: 'Export MP4 or GIF directly', body: 'Download finished video ready to drag into GitHub issues, Jira, Linear, or Slack.' },
    ],
    limitsHeading: 'Sharing & archive note',
    limits: [
      'Framely creates local files rather than hosted share URLs, making it ideal when attaching media directly inside GitHub, GitLab, or Jira.',
      'Portable Framely project archives store original recordings for re-editing—always share exported video files externally when applying privacy masks.',
    ],
    related: [
      { href: '/screen-recorder/', label: 'Screen Recorder' },
      { href: '/auto-zoom/', label: 'Zoom Controls' },
      { href: '/loom-alternative/', label: 'Compare vs Loom' },
      { href: '/docs/#overlays', label: 'Privacy Mask Docs' },
    ],
  },
  {
    slug: 'for-educators',
    kind: 'use-case',
    crumb: 'For Educators',
    title: 'Free Screen & Lesson Recorder for Educators & Students | Framely',
    description:
      'Record lectures, code walkthroughs, and assignment feedback with no 5-minute time cap, clean spoken audio, editable subtitles, and downloadable transcripts.',
    h1: 'Teach clearly—without five-minute limits.',
    lead: 'Explain slides, homework solutions, or lab code on screen alongside your webcam, trim long pauses out automatically, and export captioned videos plus transcript text for students.',
    ctaHref: '/?intent=record',
    ctaLabel: 'Start Recording a Lesson',
    secondaryHref: '/?intent=demo-captions',
    secondaryLabel: 'See Captions Workflow',
    microNote: 'No time ceiling · Teleprompter · Downloadable SRT/VTT & TXT',
    media: {
      badge: 'Lesson pacing · Pause removal at playhead',
      poster: '/media/showcase/campaign/feature-cut-the-pause.webp',
      video: '/media/showcase/campaign/feature-cut-the-pause.mp4',
      alt: 'Framely timeline splitting an opening pause cleanly so a spoken lesson begins immediately',
      caption: 'Cut hesitations and quiet setup moments in seconds while keeping slides and narration synchronized.',
    },
    benefits: [
      {
        title: 'Teach at your pace',
        body: 'No artificial 5-minute video limits or 25-recording account walls cut off an explanation mid-proof.',
      },
      {
        title: 'Accessibility-friendly outputs',
        body: 'Generate editable on-device captions or import scripts cleanly, then download both captioned video and standalone subtitle/text notes.',
      },
      {
        title: 'Split long modules easily',
        body: 'Mark topic chapters as you record, then export individual chapters or selected timeline ranges cleanly for class LMS uploads.',
      },
    ],
    workflowHeading: 'Lesson creation made simple',
    steps: [
      { label: '01 · Teach naturally', title: 'Slides, webcam & Teleprompter', body: 'Pair your presentation window with a floating webcam and keep talking points steady inside the built-in Teleprompter.' },
      { label: '02 · Tidy pacing & sound', title: 'Clean audio & trim pauses', body: 'Cut awkward quiet gaps automatically, soften fan noise, and preview changes before rendering.' },
      { label: '03 · Publish anywhere', title: 'Upload MP4 + transcripts', body: 'Download standard video and caption files compatible with Canvas, Moodle, Google Classroom, or unlisted YouTube.' },
    ],
    limitsHeading: 'Platform expectations',
    limits: [
      'Framely does not host video pages or track student view counts—upload downloaded files cleanly to your institution portal.',
      'Very long multi-hour recordings remain subject to available disk storage on your laptop or computer.',
    ],
    related: [
      { href: '/audio-cleanup/', label: 'Audio Cleanup' },
      { href: '/auto-captions/', label: 'Subtitle & Transcript Export' },
      { href: '/webcam-recorder/', label: 'Webcam Layouts' },
      { href: '/docs/#export', label: 'Chapter Export Docs' },
    ],
  },
  {
    slug: 'for-creators',
    kind: 'use-case',
    crumb: 'For Creators',
    title: 'Multi-Format Browser Video Studio for Creators | Framely',
    description:
      'Publish polished 16:9 tutorials, 9:16 Reels and Shorts, and 4:5 feeds from one Studio project—with independent camera crops, safe-area guides, and local captions.',
    h1: 'One edit. Ready for desktop and vertical feeds.',
    lead: 'Turn horizontal app demos or phone screen captures into framed 16:9 YouTube guides and 9:16 Shorts without rebuilding your timeline or corrupting desktop crops.',
    ctaHref: '/?intent=demo',
    ctaLabel: 'Open Creator Studio',
    secondaryHref: '/?intent=import',
    secondaryLabel: 'Import phone recording',
    microNote: '16:9, 9:16, 4:5 & 1:1 · Safe-area guides · Zero watermarks',
    media: {
      badge: 'Multi-aspect · Widescreen & Portrait preserved',
      poster: '/media/showcase/campaign/feature-aspect-ratios.webp',
      video: '/media/showcase/campaign/feature-aspect-ratios.mp4',
      alt: 'Framely Studio exporting 16:9 landscape and 9:16 portrait versions cleanly from the same recording',
      caption: 'Switch formats freely while keeping separate webcam positioning and legible safe-zone captions intact.',
    },
    benefits: [
      {
        title: 'Separate per-format framing',
        body: 'Reframe your webcam generously for 9:16 portrait Reels while leaving your 16:9 YouTube layout completely untouched.',
      },
      {
        title: 'Advisory social safe zones',
        body: 'Preview where Reels, Shorts, and TikTok controls tend to sit so captions and callouts stay legible on phones.',
      },
      {
        title: 'Music ducking & batch export',
        body: 'Layer background audio that steps aside gracefully while you speak, then queue multiple aspect ratios cleanly.',
      },
    ],
    workflowHeading: 'Cross-format publishing flow',
    steps: [
      { label: '01 · Record or import', title: 'Start from desktop or phone', body: 'Capture straight in desktop Chrome/Edge or drop mobile MP4/MOV recordings straight onto Framely.' },
      { label: '02 · Frame & style', title: 'Apply Looks & safe captions', body: 'Add clean framing presets, background music, and bold readable captions positioned inside portrait safe zones.' },
      { label: '03 · Export your pack', title: 'Render locally watermark-free', body: 'Download finished MP4 files sized cleanly for YouTube, Shorts, LinkedIn, X, or Instagram.' },
    ],
    limitsHeading: 'Workflow boundaries',
    limits: [
      'Framely saves finished video files to your computer rather than posting straight into social media APIs.',
      'Safe-area guides provide visual assistance only; social app button placements vary across devices and OS releases.',
    ],
    related: [
      { href: '/video-editor/', label: 'Studio Editor' },
      { href: '/auto-captions/', label: 'Caption Styling' },
      { href: '/auto-zoom/', label: 'Spring Zooms' },
      { href: '/docs/#looks-layouts', label: 'Aspect Ratio Docs' },
    ],
  },
  {
    slug: 'loom-alternative',
    kind: 'comparison',
    crumb: 'Loom Alternative',
    title: 'Framely vs. Loom — Free Local Screen Recorder Comparison | Framely',
    description:
      'An objective comparison between Framely and Loom: zero 5-minute free time limits, no account requirements, and local MP4 export vs hosted team video workspaces.',
    h1: 'Framely as a free, local-first Loom alternative.',
    lead: 'Need quick screen + webcam walkthroughs without Loom’s 5-minute free limit, 25-video cap, or mandatory cloud account? Compare both tools clearly before deciding.',
    ctaHref: '/?intent=record',
    ctaLabel: 'Start recording free',
    secondaryHref: '/?intent=demo',
    secondaryLabel: 'Try Framely demo',
    microNote: 'No signup · No 5-minute limit · Starter limits checked Dec 2026',
    comparisonTable: {
      verifiedNote: 'Loom Starter limits and download eligibility checked on December 19, 2026.',
      sources: [
        ['Starter limits', 'https://support.atlassian.com/loom/docs/starter-plan-faq/'],
        ['Download permissions', 'https://support.atlassian.com/loom/docs/download-your-loom-video/'],
      ],
      competitorName: 'Loom Starter (Free) & Paid Plans',
      rows: [
        ['Free plan time limit', 'None (bound only by free device storage)', 'Up to 5 minutes per video on Starter (Free)'],
        ['Free video count', 'No preset video ceiling', 'Up to 25 videos and screenshots on Starter'],
        ['Free watermark-free MP4 downloads', 'Included free up to 4K where browser/hardware supported', 'Downloads unavailable on Starter. Eligible roles on Business, Business + AI and Enterprise can download.'],
        ['Account & login required', 'None for core workflows', 'Account signup required'],
        ['Where footage is stored', 'On your device in local browser storage', 'Uploaded to Loom cloud workspaces'],
        ['Instant share links & viewer comments', 'Not built in — export MP4, WebM, or GIF to share anywhere', 'Core Loom strength — instant hosted links, reactions & threads'],
        ['Zoom keyframes & silence trimming', 'Included free in Studio', 'Check the current plan for editing and AI features'],
      ],
    },
    media: {
      badge: 'Compare raw recording vs Studio output',
      poster: '/media/showcase/reset/review-queue-finished-wide.webp',
      video: '/media/showcase/reset/review-queue-finished-wide.mp4',
      alt: 'Finished Framely walkthrough demo exported watermark-free locally in the browser',
      caption: 'Framely exports clean standalone MP4, WebM, and GIF files locally—ideal when you already share files via GitHub, Slack, Drive, or email.',
    },
    benefits: [
      {
        title: 'Choose Loom when…',
        body: 'Your team relies heavily on instant hosted links, emoji reactions, timestamped viewer comments, or automated workspace meeting recaps.',
      },
      {
        title: 'Choose Framely when…',
        body: 'You want private local storage, zero 5-minute caps, free watermark-free MP4 files, or clean zooms and captions without paying per seat.',
      },
      {
        title: 'Unaffiliated & open source',
        body: 'Framely is an independent MIT open-source project with no affiliation to Atlassian or Loom.',
      },
    ],
    limitsHeading: 'Trade-offs to keep in mind',
    limits: [
      'Framely intentionally has no cloud server, so there are no auto-generated shareable watch URLs or view-count analytics.',
      'Browser screen capture requires desktop Chromium (`Chrome`, `Edge`, `Brave`) for full display + audio workflows.',
    ],
    related: [
      { href: '/screen-recorder/', label: 'Screen Recorder' },
      { href: '/screen-studio-alternative/', label: 'Framely vs Screen Studio' },
      { href: '/for-developers/', label: 'Developer Walkthroughs' },
      { href: '/privacy/', label: 'Privacy Architecture' },
    ],
  },
  {
    slug: 'screen-studio-alternative',
    kind: 'comparison',
    crumb: 'Screen Studio Alternative',
    title: 'Framely vs. Screen Studio — Browser & Cross-Platform Comparison',
    description:
      'Compare Framely and Screen Studio across Windows, Linux, and macOS: free browser spring zooms, captions, and MP4 exports vs native macOS subscription software.',
    h1: 'Framely vs. Screen Studio for product demos.',
    lead: 'Appreciate Screen Studio’s calm zoomed demo aesthetic but work on Windows, Linux, or want an open-source browser tool with no paid export gate? Here is how they compare.',
    ctaHref: '/?intent=demo-zoom',
    ctaLabel: 'Try Zooms in Framely',
    secondaryHref: '/?intent=record',
    secondaryLabel: 'Open Recorder',
    microNote: 'Runs on Windows, Linux & macOS · Free MIT license · Verified Dec 2026',
    comparisonTable: {
      verifiedNote: 'Screen Studio platform and export options checked on December 19, 2026.',
      sources: [
        ['Mac requirements', 'https://screen.studio/download'],
        ['Export guide', 'https://screen.studio/guide/exporting-the-video'],
      ],
      competitorName: 'Screen Studio',
      rows: [
        ['Operating system support', 'Desktop Chrome, Edge & Brave (Windows, Linux, macOS)', 'Native Mac app. macOS 13.1 or later recommended.'],
        ['Price to export video', '$0 (open source, no watermark)', 'Check current subscription and export terms with Screen Studio'],
        ['Automatic OS-wide cursor tracking', 'Desktop Bridge for supported desktop apps. The extension tracks supported tabs only.', 'Built-in cursor smoothing and automatic zoom'],
        ['Visual framing, zoom & layouts', 'Included free (Studio Looks, spring zooms, aspect layouts)', 'Automatic zoom and export presets'],
        ['Subtitles, audio cleanup & privacy masks', 'On-device captions, audio filters, silence cut, Solid Mask + OCR review', 'Built-in captions & preset workflows focused on demo aesthetics'],
      ],
    },
    media: {
      badge: 'Cross-platform spring zooms & device framing',
      poster: '/media/showcase/campaign/feature-autozoom-suggested.webp',
      video: '/media/showcase/campaign/feature-autozoom-suggested.mp4',
      alt: 'Framely Studio adding smooth spring zoom animations over interface transitions in the browser',
      caption: 'Build zoomed walkthroughs right in desktop browsers on Windows, Linux, or macOS—or import existing footage to polish cleanly.',
    },
    benefits: [
      {
        title: 'Choose Screen Studio when…',
        body: 'You use a Mac and want built-in cursor smoothing and automatic zoom in a native app.',
      },
      {
        title: 'Choose Framely when…',
        body: 'You use Windows or Linux, prefer a free open-source browser workflow without subscriptions, or need built-in privacy masking and SRT/VTT caption control.',
      },
      {
        title: 'No affiliation claimed',
        body: 'Framely is independent open-source software and is not affiliated with Screen Studio.',
      },
    ],
    limitsHeading: 'Honest technical differences',
    limits: [
      'Desktop browsers sandbox mouse tracking inside tabs; capturing OS-wide clicks across native apps in Framely requires the optional Desktop Bridge on a supported system.',
      'Export speed varies with the project, hardware and available encoders.',
    ],
    related: [
      { href: '/auto-zoom/', label: 'Automatic & Manual Zoom' },
      { href: '/loom-alternative/', label: 'Framely vs Loom' },
      { href: '/video-editor/', label: 'Explore Studio Editor' },
      { href: '/compatibility/', label: 'Compatibility Guide' },
    ],
  },
];

function formatBodyCopy(text) {
  return escapeHtml(text);
}

function renderMediaBlock(media) {
  const mediaBody = media.video
    ? `<div class="media-stage-body" data-video-src="${escapeHtml(media.video)}" data-video-poster="${escapeHtml(media.poster)}" data-video-label="${escapeHtml(media.alt)}">
          <img class="media-poster" src="${escapeHtml(media.poster)}" alt="${escapeHtml(media.alt)}" width="1280" height="720" decoding="async" />
          <button type="button" class="media-play-pill" aria-label="Play ${escapeHtml(media.badge)}">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="#7a89d7" aria-hidden="true"><path d="M3 2l7 4-7 4V2z"/></svg>
            <span>Play preview</span>
          </button>
          <noscript><video controls muted playsinline preload="none" width="1280" height="720" poster="${escapeHtml(media.poster)}" aria-label="${escapeHtml(media.alt)}"><source src="${escapeHtml(media.video)}" type="video/mp4" /></video></noscript>
        </div>`
    : `<div class="media-stage-body">
          <img class="media-poster" src="${escapeHtml(media.poster)}" alt="${escapeHtml(media.alt)}" width="1280" height="720" decoding="async" />
        </div>`;

  return `<figure class="media-stage">
        <div class="media-stage-header">
          <span>${escapeHtml(media.badge)}</span>
          <span>${media.video ? 'Muted preview' : 'Interface preview'}</span>
        </div>
        ${mediaBody}
        <figcaption class="media-caption">${escapeHtml(media.caption)}</figcaption>
      </figure>`;
}

function renderComparisonSection(table) {
  return `<section class="band" aria-labelledby="h-compare">
        <h2 id="h-compare">Side-by-side comparison</h2>
        <div class="table-wrap">
          <table class="responsive-table">
            <thead>
              <tr>
                <th>Area</th>
                <th>Framely</th>
                <th>${escapeHtml(table.competitorName)}</th>
              </tr>
            </thead>
            <tbody>
              ${table.rows
                .map(
                  ([label, framelyVal, compVal]) => `<tr>
                <td><strong>${escapeHtml(label)}</strong></td>
                <td data-label="Framely">${escapeHtml(framelyVal)}</td>
                <td data-label="${escapeHtml(table.competitorName)}">${escapeHtml(compVal)}</td>
              </tr>`
                )
                .join('\n              ')}
            </tbody>
          </table>
        </div>
        <p class="micro-note">${escapeHtml(table.verifiedNote)} ${table.sources.map(([title, url]) => `<a href="${escapeHtml(url)}">${escapeHtml(title)}</a>`).join(' · ')}</p>
      </section>`;
}

function renderPage(page) {
  const canonical = `https://framely.works/${page.slug}/`;
  const activeHref = `/${page.slug}/`;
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

  const heroSection =
    page.kind === 'comparison'
      ? `<section class="hero-block" aria-labelledby="h-hero">
          <h1 id="h-hero">${escapeHtml(page.h1)}</h1>
          <p class="lead">${escapeHtml(page.lead)}</p>
          <div class="action-row">
            <a class="cta-link" href="${escapeHtml(page.ctaHref)}">${escapeHtml(page.ctaLabel)}</a>
            <a class="cta-secondary" href="${escapeHtml(page.secondaryHref)}">${escapeHtml(page.secondaryLabel)}</a>
          </div>
          <p class="micro-note">${escapeHtml(page.microNote)}</p>
        </section>
        ${renderComparisonSection(page.comparisonTable)}
        <section class="band" aria-labelledby="h-proof">
          <h2 id="h-proof">See Framely in action</h2>
          ${renderMediaBlock(page.media)}
        </section>`
      : page.mediaDuo
      ? `<section class="hero-block" aria-labelledby="h-hero">
          <h1 id="h-hero">${escapeHtml(page.h1)}</h1>
          <p class="lead">${escapeHtml(page.lead)}</p>
          <div class="action-row">
            <a class="cta-link" href="${escapeHtml(page.ctaHref)}">${escapeHtml(page.ctaLabel)}</a>
            <a class="cta-secondary" href="${escapeHtml(page.secondaryHref)}">${escapeHtml(page.secondaryLabel)}</a>
          </div>
          <p class="micro-note">${escapeHtml(page.microNote)}</p>
        </section>
        <section class="media-duo" aria-label="Before and after audio comparison">
          ${page.mediaDuo.map((m) => renderMediaBlock(m)).join('\n          ')}
        </section>`
      : `<section class="hero-split" aria-labelledby="h-hero">
          <div>
            <h1 id="h-hero">${escapeHtml(page.h1)}</h1>
            <p class="lead">${escapeHtml(page.lead)}</p>
            <div class="action-row">
              <a class="cta-link" href="${escapeHtml(page.ctaHref)}">${escapeHtml(page.ctaLabel)}</a>
              <a class="cta-secondary" href="${escapeHtml(page.secondaryHref)}">${escapeHtml(page.secondaryLabel)}</a>
            </div>
            <p class="micro-note">${escapeHtml(page.microNote)}</p>
          </div>
          <div>
            ${renderMediaBlock(page.media)}
          </div>
        </section>`;

  const workflowSection = page.steps
    ? `<section class="band" aria-labelledby="h-workflow">
        <h2 id="h-workflow">${escapeHtml(page.workflowHeading)}</h2>
        <div class="workflow-steps">
          ${page.steps
            .map(
              (s) => `<div class="step-card">
            <p class="step-num">${escapeHtml(s.label)}</p>
            <h3>${escapeHtml(s.title)}</h3>
            <p>${escapeHtml(s.body)}</p>
          </div>`
            )
            .join('\n          ')}
        </div>
      </section>`
    : '';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#0C0C0E" />
    <link rel="canonical" href="${canonical}" />
    <link rel="icon" type="image/svg+xml" href="/icon.svg" />
    <link rel="alternate icon" type="image/x-icon" href="/favicon.ico" />
    <script src="/site-theme.js"></script>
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
    ${renderPublicHeader(activeHref, page.ctaHref, 'Open Framely')}

    <main id="main" class="page-shell">
      <ol class="breadcrumb" aria-label="Breadcrumb">
        <li><a href="/">Framely</a> /</li>
        <li aria-current="page">${escapeHtml(page.crumb)}</li>
      </ol>

      ${heroSection}

      <section class="band" aria-labelledby="h-benefits">
        <h2 id="h-benefits">What stands out</h2>
        <div class="benefit-grid">
          ${page.benefits
            .map(
              (b) => `<div class="benefit-item">
            <h3>${escapeHtml(b.title)}</h3>
            <p>${formatBodyCopy(b.body)}</p>
          </div>`
            )
            .join('\n          ')}
        </div>
      </section>

${workflowSection ? '      ' + workflowSection : ''}

      <section class="band band-narrow" aria-labelledby="h-limits">
        <h2 id="h-limits">${escapeHtml(page.limitsHeading)}</h2>
        <div class="callout">
          <ul>
            ${page.limits.map((l) => `<li>${formatBodyCopy(l)}</li>`).join('\n            ')}
          </ul>
        </div>
      </section>

      <section class="band" aria-labelledby="h-related">
        <h2 id="h-related">Explore next</h2>
        <div class="action-row">
          ${page.related
            .map((r) => `<a class="cta-secondary" href="${r.href}">${escapeHtml(r.label)}</a>`)
            .join('\n          ')}
        </div>
      </section>
    </main>

    ${renderPublicFooter()}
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
  console.log(`Generated ${PAGES.length} redesigned public pages cleanly under public/.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
