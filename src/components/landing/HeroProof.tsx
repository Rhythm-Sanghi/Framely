import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, VolumeX } from 'lucide-react';
import { Button } from '../ui/Button';

type Version = 'raw' | 'finished';
const versions = ['finished', 'raw'] as const;
const mobile = '(max-width: 639px)';
const media = '/media/showcase/reset';
const frame = 1 / 30;
const other = (version: Version): Version => version === 'raw' ? 'finished' : 'raw';

function clampVideoTime(video: HTMLVideoElement, time: number): number {
  if (!Number.isFinite(time) || time <= 0) return 0;
  if (Number.isFinite(video.duration) && video.duration > frame) {
    return Math.min(time, video.duration - frame);
  }
  return time;
}

function waitForMetadata(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= HTMLMediaElement.HAVE_METADATA && Number.isFinite(video.duration)) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const clean = () => {
      clearTimeout(timer);
      video.removeEventListener('loadedmetadata', onReady);
      video.removeEventListener('loadeddata', onReady);
      video.removeEventListener('error', onFail);
    };
    const onReady = () => {
      if (!Number.isFinite(video.duration)) return;
      clean();
      resolve();
    };
    const onFail = () => {
      clean();
      reject(new Error('Comparison metadata unavailable'));
    };
    const timer = window.setTimeout(onFail, 5000);
    video.addEventListener('loadedmetadata', onReady);
    video.addEventListener('loadeddata', onReady);
    video.addEventListener('error', onFail);
  });
}

function waitForFrame(video: HTMLVideoElement) {
  const hasFrame = () => !video.seeking && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
  if (hasFrame()) return Promise.resolve();

  return new Promise<void>((resolve, reject) => {
    const events = ['loadeddata', 'canplay', 'seeked', 'timeupdate'];
    const clean = () => {
      clearTimeout(timer);
      for (const event of events) video.removeEventListener(event, ready);
      video.removeEventListener('error', fail);
    };
    const ready = () => {
      if (!hasFrame()) return;
      clean();
      resolve();
    };
    const fail = () => {
      clean();
      reject(new Error('Comparison frame unavailable'));
    };
    const timer = window.setTimeout(fail, 5000);
    for (const event of events) video.addEventListener(event, ready);
    video.addEventListener('error', fail);
  });
}

async function align(video: HTMLVideoElement, time: number, tolerance = frame / 2): Promise<number> {
  await waitForMetadata(video);
  await waitForFrame(video);
  const destination = clampVideoTime(video, time);
  if (Math.abs(video.currentTime - destination) > tolerance) {
    video.currentTime = destination;
    await waitForFrame(video);
  }
  return destination;
}

export function HeroProof() {
  const [version, setVersion] = useState<Version>('finished');
  const [playback, setPlayback] = useState<'ready' | 'playing' | 'paused' | 'ended'>('ready');
  const [showVideo, setShowVideo] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState(false);
  const videos = useRef<Record<Version, HTMLVideoElement | null>>({ finished: null, raw: null });
  const section = useRef<HTMLElement>(null);
  const visible = useRef<Version>('finished');
  const playing = useRef(false);
  const request = useRef(0);
  const seeking = useRef(0);
  const playRequest = useRef(0);
  const pending = useRef(false);
  const label = version === 'finished' ? 'finished walkthrough' : 'raw capture';
  const action = playback === 'playing' ? 'Pause' : playback === 'ended' ? 'Replay' : 'Play';

  function prepare() {
    const format = window.matchMedia(mobile).matches ? 'phone' : 'wide';
    for (const item of versions) {
      const video = videos.current[item];
      if (!video || video.hasAttribute('src')) continue;
      video.preload = 'auto';
      video.src = `${media}/review-queue-${item}-${format}.mp4`;
      video.load();
    }
  }

  useEffect(() => {
    const figure = section.current;
    const pair = videos.current;
    const stop = () => {
      playing.current = false;
      playRequest.current++;
      for (const video of Object.values(pair)) video?.pause();
      setPlayback((state) => state === 'playing' ? 'paused' : state);
    };
    const observer = typeof IntersectionObserver === 'undefined' || !figure ? null : new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) stop();
    });
    if (observer && figure) observer.observe(figure);

    const breakpoint = window.matchMedia(mobile);
    const onResize = () => {
      stop();
      request.current++;
      seeking.current++;
      pending.current = false;
      for (const video of Object.values(pair)) {
        if (!video?.hasAttribute('src')) continue;
        video.removeAttribute('src');
        video.load();
      }
      setPlayback('ready');
      setPosition(0);
      setDuration(0);
      setShowVideo(false);
      setSwitching(false);
      setError(false);
    };
    breakpoint.addEventListener('change', onResize);
    return () => {
      observer?.disconnect();
      request.current++;
      seeking.current++;
      playRequest.current++;
      for (const video of Object.values(pair)) video?.pause();
      breakpoint.removeEventListener('change', onResize);
    };
  }, []);

  function syncSharedDuration() {
    const durations = versions
      .map((v) => videos.current[v]?.duration ?? NaN)
      .filter((d) => Number.isFinite(d) && d > 0);
    if (durations.length > 0) {
      setDuration(Math.min(...durations));
    }
  }

  async function selectVersion(next: Version) {
    if (next === visible.current && !pending.current) return;
    const serial = ++request.current;
    setError(false);
    if (!showVideo || next === visible.current) {
      pending.current = false;
      setSwitching(false);
      visible.current = next;
      setVersion(next);
      return;
    }
    const source = videos.current[visible.current];
    const target = videos.current[next];
    if (!source || !target) return;
    pending.current = true;
    setSwitching(true);
    try {
      await Promise.all([waitForMetadata(source), waitForMetadata(target)]);
      if (serial !== request.current) return;
      await waitForFrame(source);
      if (serial !== request.current) return;
      const shouldResumePlay = playing.current && !source.ended;
      const tolerance = shouldResumePlay ? frame * 1.5 : frame / 2;

      // Keep the visible stream running while seeking the shadow stream to the valid matching timestamp.
      for (let attempt = 0; attempt < 3; attempt++) {
        const requestedTime = source.currentTime;
        const targetDestination = await align(target, requestedTime, tolerance);
        if (serial !== request.current) return;

        if (!shouldResumePlay && !source.paused) {
          source.pause();
        }
        if (!shouldResumePlay && Math.abs(source.currentTime - targetDestination) > tolerance) {
          await align(source, targetDestination, tolerance);
          if (serial !== request.current) return;
        }

        const expectedNow = clampVideoTime(target, source.currentTime);
        const matchWindow = shouldResumePlay ? frame * 1.5 : frame;
        if (!source.seeking && Math.abs(target.currentTime - expectedNow) <= matchWindow) {
          const activePlay = playing.current && !source.ended;
          if (activePlay && target.paused && !target.ended) {
            await target.play().catch(() => undefined);
          }
          if (serial !== request.current) return;
          visible.current = next;
          setVersion(next);
          setPosition(target.currentTime);
          if (!activePlay) {
            setPlayback(source.ended || target.ended ? 'ended' : 'paused');
          }
          return;
        }
      }
      setError(true);
    } catch {
      if (serial === request.current) setError(true);
    } finally {
      if (serial === request.current) {
        pending.current = false;
        setSwitching(false);
      }
    }
  }

  async function togglePlayback() {
    if (playing.current) {
      playing.current = false;
      playRequest.current++;
      for (const video of Object.values(videos.current)) video?.pause();
      setPlayback('paused');
      return;
    }
    setError(false);
    prepare();
    const active = videos.current[visible.current];
    const alternate = videos.current[other(visible.current)];
    if (!active || !alternate) return;
    if (active.ended || playback === 'ended') {
      active.currentTime = 0;
      alternate.currentTime = 0;
    }
    const serial = ++playRequest.current;
    playing.current = true;
    try {
      // Start both muted streams in the same user gesture. Only one is visible.
      const primary = active.play();
      void alternate.play().catch(() => undefined);
      await primary;
      const selected = videos.current[visible.current];
      if (selected && selected !== active) await align(selected, active.currentTime);
      if (serial !== playRequest.current) return;
      setShowVideo(true);
      setPlayback('playing');
    } catch {
      if (serial !== playRequest.current) return;
      playing.current = false;
      alternate.pause();
      setPlayback(showVideo ? 'paused' : 'ready');
      setError(true);
    }
  }

  async function seek(time: number) {
    const serial = ++seeking.current;
    const current = videos.current[visible.current];
    const shadow = videos.current[other(visible.current)];
    if (!current || !shadow) return;
    setPosition(time);
    setError(false);
    try {
      await Promise.all([align(current, time), align(shadow, time)]);
      if (serial !== seeking.current) return;
      setPosition(current.currentTime);
      if (!playing.current) setPlayback(current.ended ? 'ended' : 'paused');
    } catch {
      if (serial !== seeking.current) return;
      setPosition(current.currentTime);
      setError(true);
    }
  }

  function updatePosition(item: Version, video: HTMLVideoElement) {
    if (item !== visible.current || video.seeking) return;
    setPosition(video.currentTime);
    const alternate = videos.current[other(item)];
    if (playing.current && !pending.current && alternate && !alternate.seeking
      && alternate.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
      && Math.abs(alternate.currentTime - video.currentTime) > frame * 2) {
      alternate.currentTime = video.currentTime;
    }
  }

  return (
    <figure ref={section} className="relative min-w-0 overflow-hidden rounded-[var(--radius-media)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] shadow-[0_28px_72px_-48px_rgba(122,137,215,0.55)]">
      <div role="group" aria-label="Compare the recording and export" aria-busy={switching}
        className="grid grid-cols-2 gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-chrome)] p-1.5 sm:flex">
        {versions.map((item) => (
          <Button key={item} variant={item === version ? 'secondary' : 'ghost'} selected={item === version}
            aria-pressed={item === version} className="min-h-10 !px-1 sm:!px-3 text-[11px] sm:text-xs whitespace-nowrap" onClick={() => void selectVersion(item)}>
            {item === 'finished' ? 'Finished walkthrough' : 'Raw capture'}
          </Button>
        ))}
      </div>
      <div className="bg-[var(--bg-stage)] w-full">
        <div data-testid="hero-media-stage" className="relative aspect-[9/16] max-h-[380px] mx-auto w-full max-w-[214px] sm:max-w-none sm:max-h-none sm:aspect-video">
        {versions.map((item) => (
          <div key={item} aria-hidden={item !== version}
            className={`absolute inset-0 ${item === 'raw'
              ? `z-[1] ${version === 'raw' ? 'opacity-100' : 'opacity-0'}`
              : ''}`}>
            <picture>
              <source media={mobile} srcSet={`${media}/review-queue-${item}-phone.webp`} width={540} height={960} />
              <img src={`${media}/review-queue-${item}-wide.webp`} width={1280} height={720}
                alt={item === 'finished' ? 'The review filter and the two remaining checks in the finished tutorial' : 'The same moment in the full review workspace recording'}
                loading={item === 'raw' ? 'lazy' : undefined}
                decoding="async"
                fetchPriority={item === 'finished' ? 'high' : 'low'}
                className={`absolute inset-0 h-full w-full object-contain ${showVideo ? 'invisible' : ''}`} />
            </picture>
            <video ref={(element) => { videos.current[item] = element; }} data-version={item}
              muted playsInline preload="none"
              aria-label={item === 'finished' ? 'Finished walkthrough' : 'Raw capture'}
              onLoadedMetadata={() => syncSharedDuration()}
              onTimeUpdate={(event) => updatePosition(item, event.currentTarget)}
              onEnded={() => {
                if (item !== visible.current) return;
                playing.current = false;
                videos.current[other(item)]?.pause();
                setPlayback('ended');
              }}
              className={`absolute inset-0 h-full w-full object-contain ${showVideo ? '' : 'invisible'}`} />
          </div>
        ))}
        </div>
      </div>
      <figcaption className="border-t border-[var(--border-subtle)] px-3.5 py-2.5 sm:px-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-sm font-medium">See which checks still need review.</p>
            <span className="mt-1 inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <VolumeX className="size-3.5" aria-hidden="true" /> Silent walkthrough
            </span>
          </div>
          <Button variant="secondary" size="lg" className="min-h-11 shrink-0"
            onClick={() => void togglePlayback()} aria-label={`${action} ${label}`}
            iconLeft={action === 'Pause' ? <Pause className="size-4" /> : action === 'Replay' ? <RotateCcw className="size-4" /> : <Play className="size-4" />}>
            {action}
          </Button>
        </div>
        {showVideo && Number.isFinite(duration) && duration > 0 && (
          <input type="range" aria-label="Walkthrough position" aria-valuetext={`${position.toFixed(1)} of ${duration.toFixed(1)} seconds`}
            min={0} max={Math.max(0, duration - frame)} step={frame} value={position} onChange={(event) => void seek(event.currentTarget.valueAsNumber)}
            className="mt-2 block h-7 w-full cursor-pointer accent-[var(--brand-periwinkle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]" />
        )}
        {error && <p role="status" className="text-xs text-[var(--status-error-text)]">The matching frame could not load. Try again.</p>}
      </figcaption>
    </figure>
  );
}
