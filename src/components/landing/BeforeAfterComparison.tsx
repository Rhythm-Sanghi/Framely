import { useState } from 'react';

type ComparisonMode = 'raw' | 'framely';

export function BeforeAfterComparison() {
  const [mode, setMode] = useState<ComparisonMode>('framely');

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setMode('raw');
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setMode('framely');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-2">
          <h2
            id="before-after-heading"
            className="text-[28px] sm:text-[36px] leading-[1.12] tracking-[-0.024em] font-medium text-[var(--text-primary)]"
          >
            A better way to show your work.
          </h2>
          <p className="text-[15px] sm:text-[16px] text-[var(--text-secondary)] max-w-[46ch]">
            Start with an ordinary screen recording. Make it something worth sharing.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Compare raw capture and Framely output"
          onKeyDown={handleKeyDown}
          data-testid="before-after-toggle"
          className="inline-flex self-start md:self-auto p-1 rounded-[var(--radius-sm)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] gap-1 shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'raw'}
            onClick={() => setMode('raw')}
            className={`px-3.5 py-1.5 rounded-[var(--radius-xs)] text-[13px] font-medium cursor-pointer transition-colors duration-[var(--dur-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
              mode === 'raw'
                ? 'bg-[var(--bg-interactive)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Raw recording
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'framely'}
            onClick={() => setMode('framely')}
            className={`px-3.5 py-1.5 rounded-[var(--radius-xs)] text-[13px] font-medium cursor-pointer transition-colors duration-[var(--dur-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
              mode === 'framely'
                ? 'bg-[var(--bg-interactive)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Framely output
          </button>
        </div>
      </div>

      <figure className="space-y-2.5">
        <div className="relative aspect-video w-full rounded-[var(--radius-media)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
          <img
            src={mode === 'raw' ? '/media/demo-before-frame.png' : '/media/demo-after-frame.png'}
            alt={
              mode === 'raw'
                ? 'Original unframed browser capture before Framely processing'
                : 'Same recording framed with macOS window chrome, balanced padding, shadow, and smoothed cursor in Framely'
            }
            width={1280}
            height={720}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover block"
          />
        </div>
        <figcaption className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
          <span>
            {mode === 'raw'
              ? 'Raw browser capture before framing, padding, or cursor refinement.'
              : 'Framely output exported from the exact same recording timestamp.'}
          </span>
          <span className="text-[var(--text-secondary)]">
            {mode === 'raw' ? 'Source frame · 1280×720' : 'Processed frame · Sonoma frame + cursor pass'}
          </span>
        </figcaption>
      </figure>
    </div>
  );
}
