import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Pause, Play } from 'lucide-react';
import type { ProductInfoTab } from './ProductInfoModal';

export function FeatureStories({
  onOpenExtensionModal,
  onOpenInfoModal,
}: {
  onOpenExtensionModal: () => void;
  onOpenInfoModal: (tab: ProductInfoTab) => void;
}) {
  const [stylingVariant, setStylingVariant] = useState<'dark' | 'light'>('dark');
  const [zoomPlaying, setZoomPlaying] = useState(false);
  const userPausedZoomRef = useRef(false);
  const zoomVideoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const videoEl = zoomVideoRef.current;
    if (!videoEl || typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
      return;
    }
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (!entry.isIntersecting) {
          if (!videoEl.paused) videoEl.pause();
        } else if (!reduced && !userPausedZoomRef.current) {
          void videoEl.play().catch(() => {});
        }
      },
      { threshold: 0.3 }
    );
    observer.observe(videoEl);
    return () => observer.disconnect();
  }, []);

  const toggleZoomVideo = () => {
    const videoEl = zoomVideoRef.current;
    if (!videoEl) return;
    if (videoEl.paused) {
      userPausedZoomRef.current = false;
      void videoEl.play().catch(() => {});
    } else {
      userPausedZoomRef.current = true;
      videoEl.pause();
    }
  };

  return (
    <div className="space-y-10 sm:space-y-20">
      {/* Feature 1 — Auto-zoom and cursor */}
      <article
        aria-labelledby="feature-zoom-heading"
        className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-8 lg:gap-12 items-center"
      >
        <div className="lg:col-span-7 order-2 lg:order-1">
          <figure className="rounded-[var(--radius-media)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
            <video
              ref={zoomVideoRef}
              src="/media/feature-autozoom.mp4"
              poster="/media/feature-autozoom-poster.png"
              muted
              loop
              playsInline
              preload="none"
              aria-label="Spring auto-zoom and cursor smoothing clip on a Northstar CLI developer tutorial rendered in Framely"
              onPlay={() => setZoomPlaying(true)}
              onPause={() => setZoomPlaying(false)}
              className="w-full aspect-video object-cover block"
            />
            <figcaption className="px-4 py-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
              <span>Spring zoom region focusing on click action</span>
              <button
                type="button"
                onClick={toggleZoomVideo}
                aria-label={
                  zoomPlaying
                    ? 'Pause — pause zoom demonstration'
                    : 'Play clip — play zoom demonstration'
                }
                className="inline-flex items-center gap-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] rounded-[var(--radius-xs)] px-1.5 py-0.5"
              >
                {zoomPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{zoomPlaying ? 'Pause' : 'Play clip'}</span>
              </button>
            </figcaption>
          </figure>
        </div>

        <div className="lg:col-span-5 order-1 lg:order-2 space-y-3 sm:space-y-4">
          <h3
            id="feature-zoom-heading"
            className="text-[26px] sm:text-[34px] lg:text-[42px] leading-[1.1] tracking-[-0.024em] font-medium text-[var(--text-primary)]"
          >
            Guide the eye.
          </h3>
          <p className="text-[15px] sm:text-[16px] leading-[1.55] text-[var(--text-secondary)] max-w-[42ch]">
            Bring important moments into focus with smooth zooms and natural cursor movement.
            Browser-tab cursor tracking uses our optional companion extension; native desktop
            tracking uses a local bridge.
          </p>
          <button
            type="button"
            onClick={onOpenExtensionModal}
            className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--text-accent)] hover:text-[var(--text-primary)] underline underline-offset-4 cursor-pointer"
          >
            <span>Cursor tracking extension options</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </article>

      {/* Feature 2 — Styling and composition */}
      <article
        aria-labelledby="feature-styling-heading"
        className="pt-10 sm:pt-16 border-t border-[var(--border-subtle)] grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-8 lg:gap-12 items-center"
      >
        <div className="lg:col-span-5 space-y-3 sm:space-y-4">
          <h3
            id="feature-styling-heading"
            className="text-[26px] sm:text-[34px] lg:text-[42px] leading-[1.1] tracking-[-0.024em] font-medium text-[var(--text-primary)]"
          >
            Make it your own.
          </h3>
          <p className="text-[15px] sm:text-[16px] leading-[1.55] text-[var(--text-secondary)] max-w-[40ch]">
            Choose the framing, background and finishing details that suit your recording.
          </p>
          <div
            role="tablist"
            aria-label="Preview Framely styling configurations"
            className="inline-flex p-1 rounded-[var(--radius-sm)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] gap-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={stylingVariant === 'dark'}
              onClick={() => setStylingVariant('dark')}
              className={`px-3 py-1.5 rounded-[var(--radius-xs)] text-[13px] font-medium cursor-pointer transition-colors ${
                stylingVariant === 'dark'
                  ? 'bg-[var(--bg-interactive)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Minimal dark frame
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={stylingVariant === 'light'}
              onClick={() => setStylingVariant('light')}
              className={`px-3 py-1.5 rounded-[var(--radius-xs)] text-[13px] font-medium cursor-pointer transition-colors ${
                stylingVariant === 'light'
                  ? 'bg-[var(--bg-interactive)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Light backdrop frame
            </button>
          </div>
        </div>

        <div className="lg:col-span-7">
          <figure className="rounded-[var(--radius-media)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
            <img
              src={
                stylingVariant === 'dark'
                  ? '/media/feature-styling-dark.png'
                  : '/media/feature-styling-light.png'
              }
              alt={
                stylingVariant === 'dark'
                  ? 'Atelier Form architectural site rendered inside Minimal Browser chrome on dark slate backdrop'
                  : 'Atelier Form architectural site rendered inside macOS Sonoma window chrome on Nordic Ice light backdrop'
              }
              width={1280}
              height={720}
              loading="lazy"
              decoding="async"
              className="w-full aspect-video object-cover block"
            />
            <figcaption className="px-4 py-2.5 border-t border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
              {stylingVariant === 'dark'
                ? 'Minimal browser chrome with matte dark canvas (#121216) and 8% padding.'
                : 'macOS Sonoma window chrome with soft Nordic Ice gradient backdrop.'}
            </figcaption>
          </figure>
        </div>
      </article>

      {/* Feature 3 — Captions */}
      <article
        aria-labelledby="feature-captions-heading"
        className="pt-10 sm:pt-16 border-t border-[var(--border-subtle)] grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-8 lg:gap-12 items-center"
      >
        <div className="lg:col-span-7 order-2 lg:order-1">
          <figure className="rounded-[var(--radius-media)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
            <img
              src="/media/feature-captions.png"
              alt="Acoustics Lesson 03 recording with Framely Apple Minimal caption overlay and active word highlighting"
              width={1280}
              height={720}
              loading="lazy"
              decoding="async"
              className="w-full aspect-video object-cover block"
            />
            <figcaption className="px-4 py-2.5 border-t border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
              On-screen caption pass with inline word-by-word highlight on Acoustics Lesson 03.
            </figcaption>
          </figure>
        </div>

        <div className="lg:col-span-5 order-1 lg:order-2 space-y-3 sm:space-y-4">
          <h3
            id="feature-captions-heading"
            className="text-[26px] sm:text-[34px] lg:text-[42px] leading-[1.1] tracking-[-0.024em] font-medium text-[var(--text-primary)]"
          >
            Let every word land.
          </h3>
          <p className="text-[15px] sm:text-[16px] leading-[1.55] text-[var(--text-secondary)] max-w-[42ch]">
            Add readable captions that help viewers follow your recording. Import subtitles or
            generate local transcripts on-device after downloading open model weights on first use,
            with full inline editing.
          </p>
          <button
            type="button"
            onClick={() => onOpenInfoModal('compatibility')}
            className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--text-accent)] hover:text-[var(--text-primary)] underline underline-offset-4 cursor-pointer"
          >
            <span>AI model &amp; offline requirements</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </article>
    </div>
  );
}
