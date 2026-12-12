import {
  Bookmark,
  Camera,
  Captions,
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
    const targetBtn = e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
      'button[data-tool-btn]'
    )[targetIdx];
    targetBtn?.focus();
  };

  return (
    <nav
      aria-label="Editor tools"
      data-testid="editor-tool-rail"
      className="w-full md:w-[68px] md:h-full border-b md:border-b-0 md:border-r border-[var(--divider-subtle)] bg-[var(--bg-chrome)] flex md:flex-col items-center justify-start md:py-2 px-2 md:px-1.5 gap-1 md:gap-[2px] overflow-x-auto md:overflow-x-hidden md:overflow-y-auto shrink-0 select-none"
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
            onClick={() => {
              setActiveTab(tool.id);
              if (!inspectorOpen) onOpenInspector();
            }}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={`relative shrink-0 min-h-11 md:min-h-0 md:w-full px-2.5 md:px-0.5 py-1.5 md:py-[5px] rounded-[var(--radius-sm)] border flex md:flex-col items-center justify-center gap-1.5 md:gap-[3px] text-xs md:text-[11px] font-medium transition-colors duration-[var(--dur-hover)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--border-focus)] ${
              active
                ? 'bg-[var(--bg-selected)] border-[var(--border-focus)]/35 text-[var(--text-primary)]'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
            }`}
          >
            {active && (
              <span
                aria-hidden="true"
                className="hidden md:block absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-[var(--brand-periwinkle)]"
              />
            )}
            <Icon
              className={`size-4 shrink-0 ${
                active ? 'text-[var(--text-accent)]' : 'opacity-85'
              }`}
              strokeWidth={1.75}
            />
            <span className="leading-none truncate max-w-full">{tool.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
