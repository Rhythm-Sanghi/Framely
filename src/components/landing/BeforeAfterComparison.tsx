import { useId, useRef, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { Button } from '../ui';

type ComparisonMode = 'raw' | 'framely';

export function BeforeAfterComparison({
  onLaunchDemo,
  demoLoading,
}: {
  onLaunchDemo: () => void;
  demoLoading: boolean;
}) {
  const [mode, setMode] = useState<ComparisonMode>('framely');
  const rawTab = useRef<HTMLButtonElement>(null);
  const outputTab = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft' || e.key === 'Home') {
      e.preventDefault();
      setMode('raw');
      rawTab.current?.focus();
    } else if (e.key === 'ArrowRight' || e.key === 'End') {
      e.preventDefault();
      setMode('framely');
      outputTab.current?.focus();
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
            Same recording. Finished in Studio.
          </h2>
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
            ref={rawTab}
            id={panelId + '-raw'}
            aria-controls={panelId}
            tabIndex={mode === 'raw' ? 0 : -1}
            aria-selected={mode === 'raw'}
            onClick={() => setMode('raw')}
            className={`px-3.5 min-h-10 rounded-[var(--radius-xs)] text-[13px] font-medium cursor-pointer transition-colors duration-[var(--dur-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
              mode === 'raw'
                ? 'bg-[var(--bg-selected)] text-[var(--text-accent)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Raw recording
          </button>
          <button
            type="button"
            role="tab"
            ref={outputTab}
            id={panelId + '-framely'}
            aria-controls={panelId}
            tabIndex={mode === 'framely' ? 0 : -1}
            aria-selected={mode === 'framely'}
            onClick={() => setMode('framely')}
            className={`px-3.5 min-h-10 rounded-[var(--radius-xs)] text-[13px] font-medium cursor-pointer transition-colors duration-[var(--dur-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
              mode === 'framely'
                ? 'bg-[var(--bg-selected)] text-[var(--text-accent)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Framely output
          </button>
        </div>
      </div>

      <div id={panelId} role="tabpanel" aria-labelledby={panelId + '-' + mode}
        className="relative aspect-video w-full rounded-[var(--radius-media)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
          <img
            src={mode === 'raw' ? '/media/demo-before-frame.png' : '/media/demo-after-frame.png'}
            alt={
              mode === 'raw'
                ? 'Unframed capture of the Framely recording setup'
                : 'The same frame with Periwinkle styling and a caption'
            }
            width={1280}
            height={720}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover block"
          />
      </div>
      <Button variant="secondary" size="lg" onClick={onLaunchDemo} loading={demoLoading}
        iconRight={<ArrowUpRight className="size-4" />}>
        {demoLoading ? 'Preparing demo...' : 'Open the interactive demo'}
      </Button>
    </div>
  );
}
