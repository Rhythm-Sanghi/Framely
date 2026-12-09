import { useEffect, useRef, useState } from 'react';
import { MoveHorizontal } from 'lucide-react';

export function BeforeAfterSlider() {
  const [splitPct, setSplitPct] = useState(52);
  const [introDeltaPct, setIntroDeltaPct] = useState(0);
  const hasInteractedRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    let rafId = 0;
    const startWall = performance.now();
    const durationMs = 1400;

    const tick = (now: number) => {
      if (hasInteractedRef.current) {
        setIntroDeltaPct(0);
        return;
      }
      const p = Math.min(1, (now - startWall) / durationMs);
      const delta = Math.sin(p * Math.PI * 2) * (1 - p) * 10;
      setIntroDeltaPct(delta);
      if (p < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setIntroDeltaPct(0);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const updateFromClientX = (clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPct(Math.max(8, Math.min(92, Math.round(pct))));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Only capture primary pointer / touch drag horizontally; allow normal scroll outside drag
    hasInteractedRef.current = true;
    setIntroDeltaPct(0);
    updateFromClientX(e.clientX);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if unsupported
    }

    const onMove = (ev: PointerEvent) => updateFromClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      hasInteractedRef.current = true;
      setIntroDeltaPct(0);
      setSplitPct((v) => Math.max(8, v - 5));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      hasInteractedRef.current = true;
      setIntroDeltaPct(0);
      setSplitPct((v) => Math.min(92, v + 5));
    } else if (e.key === 'Home') {
      e.preventDefault();
      hasInteractedRef.current = true;
      setIntroDeltaPct(0);
      setSplitPct(8);
    } else if (e.key === 'End') {
      e.preventDefault();
      hasInteractedRef.current = true;
      setIntroDeltaPct(0);
      setSplitPct(92);
    }
  };

  const displayPct = Math.max(8, Math.min(92, splitPct + introDeltaPct));

  return (
    <div className="space-y-3">
      {/* Labels positioned cleanly outside clipped media boundary */}
      <div className="flex items-center justify-between text-[13px] font-medium">
        <span className="text-[var(--text-secondary)]">Before · Raw screen capture</span>
        <span className="text-[var(--text-accent)]">After · Framely studio polish</span>
      </div>

      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onKeyDown={handleKeyDown}
        tabIndex={0}
        role="slider"
        aria-label="Before and after Framely polish comparison"
        aria-valuemin={8}
        aria-valuemax={92}
        aria-valuenow={splitPct}
        aria-valuetext={`${splitPct}% raw capture visible`}
        data-testid="before-after-slider"
        style={{ touchAction: 'pan-y' }}
        className="relative aspect-video w-full rounded-[var(--radius-lg)] overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-panel)] select-none cursor-ew-resize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]"
      >
        {/* Base Layer: Genuine Framely Processed Output */}
        <img
          src="/media/demo-after-frame.png"
          alt="Same browser recording framed and zoomed with Framely"
          width={1280}
          height={720}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="absolute inset-0 w-full h-full object-cover pointer-events-none"
        />

        {/* Clipped Layer: Matching Raw Screen Capture */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{ clipPath: `inset(0 ${100 - displayPct}% 0 0)` }}
        >
          <img
            src="/media/demo-before-frame.png"
            alt="Original unframed raw browser recording before Framely polish"
            width={1280}
            height={720}
            loading="lazy"
            decoding="async"
            draggable={false}
            className="w-full h-full object-cover"
          />
        </div>

        {/* Restrained Divider Line & Handle */}
        <div
          style={{ left: `${displayPct}%` }}
          aria-hidden="true"
          className="absolute top-0 bottom-0 w-px -translate-x-1/2 bg-[var(--brand-porcelain)] pointer-events-none"
        >
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-[var(--brand-porcelain)] text-[var(--brand-obsidian)] border border-[var(--border-subtle)] shadow-[var(--shadow-menu)] flex items-center justify-center">
            <MoveHorizontal className="w-4 h-4" strokeWidth={1.75} />
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
        <span>Drag handle or press Left / Right arrow keys to compare</span>
        <span className="tabular-nums text-[var(--text-secondary)]">
          {splitPct}% raw · {100 - splitPct}% Framely
        </span>
      </div>
    </div>
  );
}
