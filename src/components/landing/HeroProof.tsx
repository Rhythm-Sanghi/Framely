import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

interface ShowcaseProps {
  poster: string;
  phonePoster?: string;
  description: string;
  video?: string;
  phoneVideo?: string;
  hero?: boolean;
  autoplay?: boolean;
}

export function ProductFrame({
  poster, phonePoster, description, video, phoneVideo, hero, autoplay,
}: ShowcaseProps) {
  const player = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const media = player.current;
    if (!media || !autoplay || !video) return;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const reset = () => {
      if (motion.matches) {
        media.pause();
        setStarted(false);
      }
    };
    const image = media.parentElement?.querySelector('img');
    const start = () => {
      if (!motion.matches && media.isConnected) void media.play().catch(() => {});
    };
    if (!motion.matches) {
      if (image && !image.complete) image.addEventListener('load', start, { once: true });
      else start();
    }
    motion.addEventListener('change', reset);
    return () => {
      image?.removeEventListener('load', start);
      motion.removeEventListener('change', reset);
    };
  }, [autoplay, video]);

  return (
    <figure className={hero ? 'product-frame flagship' : 'product-frame'}>
      <picture>
        {phonePoster && <source media="(max-width: 620px)" srcSet={phonePoster} />}
        <img alt={description} src={poster} loading={hero ? 'eager' : 'lazy'}
          fetchPriority={hero ? 'high' : 'auto'} />
      </picture>
      {video && !failed && <>
        <video ref={player} muted playsInline loop preload="none" aria-label={description}
          hidden={!started}
          onPlaying={() => { setPlaying(true); setStarted(true); }}
          onPause={() => setPlaying(false)}
          onError={() => setFailed(true)}>
          {phoneVideo && <source media="(max-width: 620px)" src={phoneVideo} type="video/mp4" />}
          <source src={video} type="video/mp4" />
        </video>
        <button className="frame-toggle" aria-label={(playing ? 'Pause ' : 'Play ') + description}
          onClick={() => {
            const media = player.current;
            if (media?.paused) void media.play().catch(() => setFailed(true));
            else media?.pause();
          }}>
          {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
          {hero && (playing ? 'Pause' : 'Watch the edit')}
        </button>
      </>}
      {failed && <span className="frame-error" role="status">Video unavailable</span>}
    </figure>
  );
}

export function HeroProof() {
  return <ProductFrame hero poster="/media/studio-review.webp"
    phonePoster="/media/studio-review-phone.webp"
    description="Release walkthrough in Framely Studio"
    video="/media/showcase/campaign/feature-cut-the-pause.mp4" />;
}
