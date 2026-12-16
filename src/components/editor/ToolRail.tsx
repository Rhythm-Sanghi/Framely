import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Camera,
  Captions,
  ChevronLeft,
  ChevronRight,
  Frame,
  Layers,
  MousePointer2,
  Palette,
  Volume2,
  ZoomIn,
} from 'lucide-react';
import { useProjectStore } from '../../store/useProjectStore';
import type { InspectorTab } from '../../types/project';

export interface ToolRailItem {
  id: InspectorTab;
  label: string;
  panelTitle: string;
  icon: typeof Palette;
}

export const EDITOR_TOOLS: readonly ToolRailItem[] = [
  { id: 'background', label: 'Style', panelTitle: 'Canvas & Style', icon: Palette },
  { id: 'frame', label: 'Frame', panelTitle: 'Framing & Crop', icon: Frame },
  { id: 'zoom', label: 'Zoom', panelTitle: 'Zoom Keyframes', icon: ZoomIn },
  { id: 'cursor', label: 'Cursor', panelTitle: 'Cursor & Telemetry', icon: MousePointer2 },
  { id: 'camera', label: 'Camera', panelTitle: 'Camera & Layout', icon: Camera },
  { id: 'captions', label: 'Captions', panelTitle: 'Captions & Script', icon: Captions },
  { id: 'overlays', label: 'Overlays', panelTitle: 'Privacy & Overlays', icon: Layers },
  { id: 'audio', label: 'Audio', panelTitle: 'Audio & Speed', icon: Volume2 },
  { id: 'brand', label: 'Brand', panelTitle: 'Brand & Presets', icon: Bookmark },
];

export function ToolRail({
  inspectorOpen,
  onOpenInspector,
}: {
  inspectorOpen: boolean;
  onOpenInspector: () => void;
}) {
  const activeTab = useProjectStore((s) => s.activeInspectorTab);
  const setActiveTab = useProjectStore((s) => s.setActiveInspectorTab);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollHints = () => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    updateScrollHints();
    const ro = new ResizeObserver(updateScrollHints);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const scrollByStep = (dir: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({
      left: dir * 160,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const isDesktop = window.innerWidth >= 768;
    const nextKey = isDesktop ? 'ArrowDown' : 'ArrowRight';
    const prevKey = isDesktop ? 'ArrowUp' : 'ArrowLeft';
    if (e.key !== nextKey && e.key !== prevKey && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    let targetIdx = idx;
    if (e.key === nextKey) targetIdx = (idx + 1) % EDITOR_TOOLS.length;
    else if (e.key === prevKey) targetIdx = (idx - 1 + EDITOR_TOOLS.length) % EDITOR_TOOLS.length;
    else if (e.key === 'Home') targetIdx = 0;
    else if (e.key === 'End') targetIdx = EDITOR_TOOLS.length - 1;
    const targetBtn = scrollRef.current?.querySelectorAll<HTMLButtonElement>(
      'button[data-tool-btn]'
    )[targetIdx];
    targetBtn?.focus();
    targetBtn?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  return (
    <nav
      aria-label="Editor tools"
      data-testid="editor-tool-rail"
      className="relative w-full md:w-[76px] md:h-full border-b md:border-b-0 md:border-r border-[var(--divider-subtle)] bg-[var(--bg-chrome)] flex md:flex-col items-center shrink-0 select-none"
    >
      {canScrollLeft && (
        <button
          type="button"
          aria-label="Scroll tools left"
          onClick={() => scrollByStep(-1)}
          className="md:hidden absolute left-0 top-0 bottom-0 z-10 w-10 bg-gradient-to-r from-[var(--bg-chrome)] via-[var(--bg-chrome)]/95 to-transparent flex items-center justify-start pl-1 text-[var(--text-primary)] cursor-pointer"
        >
          <span className="size-6 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-default)] shadow-sm flex items-center justify-center">
            <ChevronLeft className="size-3.5" strokeWidth={2.25} />
          </span>
        </button>
      )}

      <div
        ref={scrollRef}
        onScroll={updateScrollHints}
        className="w-full h-full flex md:flex-col items-center justify-start md:py-2 px-2 md:px-1.5 gap-1 md:gap-0.5 overflow-x-auto md:overflow-x-hidden md:overflow-y-auto overscroll-x-contain"
      >
        {EDITOR_TOOLS.map((tool, idx) => {
          const Icon = tool.icon;
          const active = inspectorOpen && activeTab === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              data-tool-btn
              data-testid={`inspector-tab-${tool.id}`}
              title={tool.panelTitle}
              aria-pressed={active}
              onClick={(e) => {
                setActiveTab(tool.id);
                if (!inspectorOpen) onOpenInspector();
                e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
              }}
              onKeyDown={(e) => handleKeyDown(e, idx)}
              className={`relative shrink-0 min-h-11 md:min-h-[46px] md:w-full px-3 md:px-1 py-1.5 md:py-1.5 rounded-[var(--radius-sm)] border flex md:flex-col items-center justify-center gap-1.5 md:gap-[3px] text-xs md:text-[11px] font-medium transition-colors duration-[var(--dur-hover)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--border-focus)] whitespace-nowrap ${
                active
                  ? 'bg-[var(--bg-selected)] border-[var(--border-focus)]/45 text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
              }`}
            >
              {active && (
                <>
                  <span
                    aria-hidden="true"
                    className="hidden md:block absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-[var(--brand-periwinkle)]"
                  />
                  <span
                    aria-hidden="true"
                    className="md:hidden absolute left-2 right-2 bottom-0 h-0.5 rounded-t bg-[var(--brand-periwinkle)]"
                  />
                </>
              )}
              <Icon
                className={`size-4 shrink-0 ${
                  active ? 'text-[var(--text-accent)]' : 'opacity-85'
                }`}
                strokeWidth={1.75}
              />
              <span className="leading-none">{tool.label}</span>
            </button>
          );
        })}
      </div>

      {canScrollRight && (
        <button
          type="button"
          aria-label="Scroll tools right"
          onClick={() => scrollByStep(1)}
          className="md:hidden absolute right-0 top-0 bottom-0 z-10 w-10 bg-gradient-to-l from-[var(--bg-chrome)] via-[var(--bg-chrome)]/95 to-transparent flex items-center justify-end pr-1 text-[var(--text-primary)] cursor-pointer"
        >
          <span className="size-6 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-default)] shadow-sm flex items-center justify-center">
            <ChevronRight className="size-3.5" strokeWidth={2.25} />
          </span>
        </button>
      )}
    </nav>
  );
}
