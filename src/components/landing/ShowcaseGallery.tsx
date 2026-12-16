import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Download, Link2, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { Button } from '../ui/Button';

export const SHOWCASE_MEDIA = '/media/showcase';
export const SHOWCASE_ARCHIVE = SHOWCASE_MEDIA + '/release-polished.framely';
export const CAMPAIGN_MEDIA = SHOWCASE_MEDIA + '/campaign';

const examples = [
  {
    id: 'zoom',
    asset: 'feature-manual-zoom-cursor',
    label: 'Manual zoom & cursor',
    title: 'Place precise zoom emphasis over controls',
    description: 'Manual zoom enlarges the Export panel at your chosen timestamp and magnification. Cursor movement and click smoothing are recorded here using Framely’s optional browser extension (desktop app tracking uses the local bridge; imported videos track zoom targets without synthetic cursor coordinates).',
    alt: 'The tracked pointer and 30 fps control in the enlarged Export panel',
  },
  {
    id: 'captions',
    asset: 'feature-caption-edit',
    label: 'Caption editing',
    title: 'Fix caption wording and timing offline',
    description: 'Change “Release overview.” to “Release walkthrough.” inside the Script panel or import .SRT/.VTT files — caption editing and subtitle styling work without any model download.',
    alt: 'The corrected Release walkthrough caption over the Studio recording',
  },
  {
    id: 'looks',
    asset: 'feature-studio-looks',
    label: 'Studio Looks',
    title: 'Compare visual Looks without losing edits',
    description: 'Product Demo adds framing and window chrome. Tutorial brings controls closer, and Minimal removes padding — each Look can be replaced or removed without touching captions or cuts.',
    alt: 'The same tutorial frame with a Studio Look applied',
  },
  {
    id: 'camera',
    asset: 'feature-camera-to-split',
    label: 'Camera layout',
    title: 'Move a camera from the corner to its own panel',
    description: 'A webcam track starts in picture-in-picture, then shifts cleanly beside the screen capture as the timeline reaches a split layout segment.',
    alt: 'A camera feed and the Framely screen recording in a split layout',
  },
  {
    id: 'formats',
    asset: 'feature-aspect-ratios',
    label: 'Aspect ratios',
    title: 'Reframe independently for widescreen or portrait',
    description: 'Compare 16:9 and 9:16 exports from the same timeline. Camera dimensions and placement save per aspect ratio so portrait adjustments do not distort widescreen framing.',
    alt: 'Widescreen and portrait exports side by side, with Framely’s Export panel visible in both',
  },
  {
    id: 'autozoom',
    asset: 'feature-autozoom-suggested',
    label: 'Automatic zoom',
    title: 'Detect focus changes automatically',
    description: 'Suggest Zooms analyzes visual movement in the recorded frames (for imported clips or captures without pointer tracking) and adds editable zoom regions you can adjust or remove.',
    alt: 'A Studio-generated zoom region and the original recorded action',
  },
  {
    id: 'on-device-captions',
    asset: 'feature-captions-on-device',
    label: 'On-device captions',
    title: 'Transcribe speech locally on your device',
    description: 'Whisper Tiny English downloads model weights once on first use, then runs locally to draft timed phrases you can refine. Offline use works once cached. Enable sound to hear the source take.',
    alt: 'The spoken instruction with a corrected phrase caption',
    sound: true,
  },
  {
    id: 'audio-cleanup',
    asset: 'feature-audio-cleanup-before',
    afterAsset: 'feature-audio-cleanup-after',
    label: 'Audio cleanup',
    title: 'Compare speech before and after filtering',
    description: 'Compare the same passage at matched loudness. The After take applies Framely’s 85 Hz high-pass Voice Enhance filter and Noise Reduction locally in your browser.',
    alt: 'The same voice take prepared for a Before and After audio comparison',
    sound: true,
  },
  {
    id: 'timeline',
    asset: 'feature-cut-the-pause',
    label: 'Timeline split',
    title: 'Remove pauses cleanly at the playhead',
    description: 'Split clips with S, trim quiet openings or mistakes, and preview immediately with frame-accurate audio and video sync.',
    alt: 'The edit point separates the starting pause from the spoken tutorial',
  },
] as const;

type ExampleId = (typeof examples)[number]['id'];

function exampleFromHash(): ExampleId | undefined {
  return examples.find(({ id }) => window.location.hash === `#example-${id}`)?.id;
}

function ExamplePlayer({ example }: { example: (typeof examples)[number] }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [error, setError] = useState(false);
  const [ended, setEnded] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [audioTake, setAudioTake] = useState<'Before' | 'After'>('Before');
  const { id, title, description, alt } = example;
  const afterAsset = 'afterAsset' in example ? example.afterAsset : undefined;
  const asset = audioTake === 'After' && afterAsset ? afterAsset : example.asset;
  const hasSound = 'sound' in example && example.sound;
  const action = playing ? 'Pause' : ended ? 'Replay' : 'Play';

  useEffect(() => {
    const video = videoRef.current;
    if (!video || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) video.pause();
    });
    observer.observe(video);
    return () => observer.disconnect();
  }, [asset]);

  const togglePlayback = async () => {
    const video = videoRef.current;
    if (!video) return;
    if (!video.paused) {
      video.pause();
      return;
    }
    setError(false);
    if (!video.hasAttribute('src')) video.src = `${CAMPAIGN_MEDIA}/${asset}.mp4`;
    try {
      await video.play();
    } catch {
      if (videoRef.current !== video) return;
      video.removeAttribute('src');
      video.load();
      setStarted(false);
      setError(true);
    }
  };

  return (
    <div role="tabpanel" id={`example-panel-${id}`} aria-labelledby={`example-tab-${id}`} tabIndex={0}
      className="grid lg:grid-cols-[minmax(0,2.15fr)_minmax(0,1fr)] overflow-hidden rounded-[var(--radius-media)] border border-[var(--border-subtle)] bg-[var(--bg-panel)]">
      <div className="relative aspect-video bg-[var(--bg-stage)]">
        <img src={`${CAMPAIGN_MEDIA}/${asset}.webp`} alt={alt} width={1280} height={720}
          loading="lazy" decoding="async"
          className={`absolute inset-0 h-full w-full object-contain ${started ? 'invisible' : ''}`} />
        <video key={asset} ref={videoRef} muted={!soundEnabled} playsInline preload="none"
          aria-label={afterAsset ? `${title} (${audioTake})` : title}
          onPlaying={() => { setStarted(true); setPlaying(true); setEnded(false); }}
          onPause={() => setPlaying(false)}
          onEnded={() => { setPlaying(false); setEnded(true); }}
          onError={() => { setStarted(false); setPlaying(false); setError(true); }}
          className={`absolute inset-0 h-full w-full object-contain ${started ? '' : 'invisible'}`} />
      </div>
      <div className="flex flex-col justify-center items-start gap-3 p-5 lg:p-8">
        <h3 className="text-lg leading-tight font-medium text-[var(--text-primary)] lg:text-xl">{title}</h3>
        <p className="text-sm leading-relaxed text-[var(--text-secondary)]">{description}</p>
        {afterAsset && (
          <div role="group" aria-label="Compare audio takes" className="flex flex-wrap gap-2">
            {(['Before', 'After'] as const).map((take) => (
              <Button key={take} variant={take === audioTake ? 'secondary' : 'ghost'} selected={take === audioTake}
                aria-pressed={take === audioTake} className="min-h-11" onClick={() => {
                  if (take === audioTake) return;
                  setAudioTake(take);
                  setPlaying(false);
                  setStarted(false);
                  setEnded(false);
                  setError(false);
                }}>
                {take}
              </Button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" size="lg" className="min-h-11"
            onClick={() => void togglePlayback()}
            iconLeft={playing ? <Pause className="size-4" /> : ended ? <RotateCcw className="size-4" /> : <Play className="size-4" />}
            aria-label={`${action} ${example.label} example`}>
            {action} example
          </Button>
          {hasSound ? (
            <Button variant="subtle" aria-pressed={soundEnabled} className="min-h-11"
              iconLeft={soundEnabled ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
              onClick={() => setSoundEnabled((enabled) => !enabled)}>
              {soundEnabled ? 'Mute sound' : 'Enable sound'}
            </Button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <VolumeX className="size-3.5" aria-hidden="true" /> No audio
            </span>
          )}
          <a href={`#example-${id}`} className="inline-flex min-h-11 items-center gap-1.5 text-xs text-[var(--text-secondary)] underline underline-offset-4 hover:text-[var(--text-primary)]">
            <Link2 className="size-3.5" aria-hidden="true" /> Example link
          </a>
        </div>
        {error && <p role="status" className="text-sm text-[var(--text-secondary)]">Video playback is unavailable here.</p>}
      </div>
    </div>
  );
}

export function ShowcaseGallery({ onLaunchDemo, demoLoading }: {
  onLaunchDemo: () => void;
  demoLoading: boolean;
}) {
  const [selected, setSelected] = useState<ExampleId>(() => exampleFromHash() ?? 'zoom');
  const tabRefs = useRef<(HTMLAnchorElement | null)[]>([]);

  useEffect(() => {
    const syncHash = () => {
      const id = exampleFromHash();
      if (id) setSelected(id);
    };
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  }, []);

  const select = (id: ExampleId) => {
    setSelected(id);
    window.history.replaceState(window.history.state, '', `#example-${id}`);
  };

  const handleTabKeys = (event: KeyboardEvent<HTMLAnchorElement>, index: number) => {
    if (event.key === ' ') {
      event.preventDefault();
      select(examples[index].id);
      return;
    }
    let next: number;
    switch (event.key) {
      case 'ArrowLeft': next = (index + examples.length - 1) % examples.length; break;
      case 'ArrowRight': next = (index + 1) % examples.length; break;
      case 'Home': next = 0; break;
      case 'End': next = examples.length - 1; break;
      default: return;
    }
    event.preventDefault();
    select(examples[next].id);
    tabRefs.current[next]?.focus();
  };

  return (
    <section id="examples" aria-labelledby="examples-heading"
      className="scroll-mt-24 border-y border-[var(--border-subtle)] bg-[#111114] py-10 sm:py-20">
      <div className="mx-auto max-w-[1280px] space-y-8 px-5 sm:px-8 lg:px-14">
        <div className="max-w-2xl space-y-2">
          <h2 id="examples-heading" className="text-[28px] font-medium leading-tight tracking-[-0.024em] sm:text-[40px]">
            See what the editor can do
          </h2>
          <p className="text-[var(--text-secondary)]">Short examples of real Studio edits and their exports.</p>
        </div>

        <div className="relative space-y-3">
          {examples.map(({ id }) => <span key={id} id={`example-${id}`} aria-hidden="true" className="absolute top-0 scroll-mt-24" />)}
          <div role="tablist" aria-label="Framely examples" className="grid grid-cols-2 gap-2 min-[430px]:grid-cols-3 lg:grid-cols-5">
            {examples.map(({ id, label }, index) => (
              <a key={id} ref={(node) => { tabRefs.current[index] = node; }}
                id={`example-tab-${id}`} href={`#example-${id}`} role="tab" aria-selected={selected === id}
                aria-controls={`example-panel-${id}`} tabIndex={selected === id ? 0 : -1}
                onClick={(event) => { event.preventDefault(); select(id); }} onKeyDown={(event) => handleTabKeys(event, index)}
                className={`inline-flex min-h-11 items-center justify-center rounded-lg text-center border px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7c2ff] ${selected === id ? 'border-[#818fe2] bg-[#282d50] text-[#e5e9ff]' : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>
                {label}
              </a>
            ))}
          </div>
          {examples.map((example) => example.id === selected
            ? <ExamplePlayer key={example.id} example={example} />
            : <div key={example.id} role="tabpanel" hidden id={`example-panel-${example.id}`} aria-labelledby={`example-tab-${example.id}`} />)}
        </div>

        <div id="studio" className="scroll-mt-24 flex flex-col items-start gap-6 border-t border-[var(--border-subtle)] pt-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-medium">Open this project directly in Studio</h3>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">Switch from watching the clips above to editing the full project: tweak Looks, zoom regions, captions, or export your own MP4/WebM cut.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" size="lg" onClick={onLaunchDemo} disabled={demoLoading}>
              {demoLoading ? 'Preparing demo…' : 'Edit project in Studio'}
            </Button>
            <a href={SHOWCASE_ARCHIVE} download className="inline-flex min-h-11 items-center gap-1.5 text-sm text-[var(--text-secondary)] underline underline-offset-4 hover:text-[var(--text-primary)]">
              <Download className="size-4" aria-hidden="true" /> Download .framely archive
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
