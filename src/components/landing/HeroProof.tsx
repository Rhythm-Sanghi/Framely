import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

interface ShowcaseProps {
  poster: string;
  description: string;
  video: string;
  hero?: { seconds: number; cropChecklist?: boolean };
}

export function ProductFrame({ poster, description, video, hero }: ShowcaseProps) {
  const player = useRef<HTMLVideoElement>(null);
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
    return () => motion.removeEventListener('change', pause);
  }, []);

  const action = playing ? 'Pause' : hero ? 'Watch the edit' : 'Play';
  return (
    <figure className={hero ? 'product-frame flagship' : 'product-frame'}>
      <div className={hero?.cropChecklist ? 'checklist' : undefined}>
        <img alt={description} src={poster} loading={hero ? 'eager' : 'lazy'}
          fetchPriority={hero ? 'high' : 'auto'} />
        {!failed && <video ref={player} muted playsInline loop preload="none" aria-label={description}
          hidden={!started} src={video}
          onLoadedMetadata={event => setDuration(event.currentTarget.duration)}
          onTimeUpdate={hero ? event => setTime(event.currentTarget.currentTime) : undefined}
          onPlaying={() => { setPlaying(true); setStarted(true); }}
          onPause={() => setPlaying(false)}
          onError={() => setFailed(true)} />}
      </div>
      {failed ? <span className="frame-error" role="status">Video unavailable</span> :
        <button className="frame-toggle"
          aria-label={action + ' ' + description}
          onClick={() => {
            const media = player.current;
            if (media?.paused) void media.play().catch(() => setFailed(true));
            else media?.pause();
          }}>
          {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
          {hero && <>{action}<span>{Math.round(duration)}s preview</span></>}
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
    </figure>
  );
}

export function HeroProof() {
  return <ProductFrame hero={{ seconds: 5.6, cropChecklist: true }}
    poster="/media/showcase/campaign/feature-review.webp"
    description="Finished release checklist recording"
    video="/media/showcase/reset/review-queue-finished-wide.mp4" />;
}
