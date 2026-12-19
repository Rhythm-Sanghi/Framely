import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

interface ShowcaseProps {
  poster: string;
  description: string;
  video: string;
  hero?: { seconds: number; mobilePoster: string };
}

export function ProductFrame({ poster, description, video, hero }: ShowcaseProps) {
  const player = useRef<HTMLVideoElement>(null);
  const pending = useRef<AbortController | null>(null);
  const previewUrl = useRef<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(hero?.seconds ?? 0);

  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const pause = () => {
      if (motion.matches) player.current?.pause();
    };
    motion.addEventListener('change', pause);
    return () => {
      motion.removeEventListener('change', pause);
      pending.current?.abort();
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    };
  }, []);

  async function togglePlayback() {
    const media = player.current;
    if (!media || pending.current) return;
    if (!media.paused) {
      media.pause();
      return;
    }
    try {
      // Workers can return the full MP4 for Range requests. A local URL makes
      // the small, user-requested showcase seekable even on those responses.
      if (hero && !previewUrl.current) {
        const request = new AbortController();
        pending.current = request;
        setLoading(true);
        const response = await fetch(video, { signal: request.signal });
        if (!response.ok) throw new Error('Preview unavailable');
        const clip = await response.blob();
        if (request.signal.aborted) return;
        previewUrl.current = URL.createObjectURL(clip);
        media.src = previewUrl.current;
      }
      await media.play();
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setFailed(true);
    } finally {
      pending.current = null;
      setLoading(false);
    }
  }

  const lengthLabel = Math.round(duration) + 's preview';
  const action = playing ? 'Pause' : loading ? 'Loading…' : hero ? 'Watch the edit' : 'Play';
  return (
    <figure className={hero ? 'product-frame flagship' : 'product-frame'}>
      <div>
        <picture>
          {hero && <source media="(max-width: 620px)" srcSet={hero.mobilePoster} />}
          <img alt={description} src={poster} loading={hero ? 'eager' : 'lazy'}
            fetchPriority={hero ? 'high' : 'auto'} />
        </picture>
        {!failed && <video ref={player} muted playsInline loop preload="none" aria-label={description}
          hidden={!started} src={hero ? undefined : video}
          onLoadedMetadata={event => setDuration(event.currentTarget.duration)}
          onTimeUpdate={hero ? event => setTime(event.currentTarget.currentTime) : undefined}
          onPlaying={() => { setPlaying(true); setStarted(true); }}
          onPause={() => setPlaying(false)}
          onError={() => setFailed(true)} />}
      </div>
      {failed ? <span className="frame-error" role="status">Video unavailable</span> :
        <button className="frame-toggle"
          aria-label={hero ? undefined : action + ' ' + description}
          aria-busy={loading}
          onClick={() => void togglePlayback()}>
          {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
          {hero && <>{action} <span>{lengthLabel}</span><span className="sr-only"> {description}</span></>}
        </button>}
      {hero && started && !failed && <input type="range" aria-label="Seek preview"
        min={0} max={duration - 0.05} step={0.1} value={time}
        aria-valuetext={time.toFixed(1) + ' seconds'}
        onChange={event => {
          // Seeking to the exact end of a looping video rewinds it.
          const next = event.target.valueAsNumber;
          setTime(next);
          if (player.current) player.current.currentTime = next;
        }} />}
      {hero && started && !failed && (
        <a className="preview-link" href={video} target="_blank" rel="noopener noreferrer">
          Open video<span className="sr-only"> in a new tab</span>
        </a>
      )}
    </figure>
  );
}

export function HeroProof() {
  return <ProductFrame hero={{ seconds: 15, mobilePoster: "/media/showcase/campaign/feature-review-mobile.webp" }}
    poster="/media/showcase/campaign/studio-edit.webp"
    description="Zooming in on a release checklist, comparing Studio Looks and playing the finished video"
    video="/media/showcase/campaign/studio-edit.mp4" />;
}
