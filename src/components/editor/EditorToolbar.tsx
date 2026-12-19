import { useEffect, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Check,
  Download,
  HelpCircle,
  Keyboard,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  Search,
  Undo2,
  Wand2,
} from 'lucide-react';
import { useStore } from 'zustand';
import { APP_LABEL } from '../../config/appVersion';
import { useProjectStore } from '../../store/useProjectStore';
import type { AspectRatio } from '../../types/project';
import { BrandIcon } from '../brand';
import { Button, DropdownMenu, IconButton, ToolbarButton } from '../ui';

const ASPECT_RATIOS: { value: AspectRatio; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: '16:9', label: '16:9' },
  { value: '9:16', label: '9:16' },
  { value: '4:5', label: '4:5' },
  { value: '1:1', label: '1:1' },
  { value: '4:3', label: '4:3' },
  { value: 'custom', label: 'Custom' },
];

export interface EditorToolbarProps {
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  onBack: () => void;
  isReturning: boolean;
  onFlushSave: () => void;
  onMagicPolish: () => void;
  isPolishing: boolean;
  onExportArchive: () => void;
  isArchiving: boolean;
}

export function EditorToolbar({
  inspectorOpen,
  onToggleInspector,
  onBack,
  isReturning,
  onFlushSave,
  onMagicPolish,
  isPolishing,
  onExportArchive,
  isArchiving,
}: EditorToolbarProps) {
  const project = useProjectStore((s) => s.project);
  const updateTitle = useProjectStore((s) => s.updateTitle);
  const updateCanvasStyle = useProjectStore((s) => s.updateCanvasStyle);
  const setExportModalOpen = useProjectStore((s) => s.setExportModalOpen);
  const setShortcutsModalOpen = useProjectStore((s) => s.setShortcutsModalOpen);
  const setCommandPaletteOpen = useProjectStore((s) => s.setCommandPaletteOpen);
  const setSupportModalOpen = useProjectStore((s) => s.setSupportModalOpen);
  const setWalkthroughOpen = useProjectStore((s) => s.setWalkthroughOpen);
  const addToast = useProjectStore((s) => s.addToast);
  const saveStatus = useProjectStore((s) => s.saveStatus);
  const setSyncConflictModalOpen = useProjectStore((s) => s.setSyncConflictModalOpen);
  const isDemo = useProjectStore((s) => s.isDemo);

  const pastStates = useStore(useProjectStore.temporal, (s) => s.pastStates);
  const futureStates = useStore(useProjectStore.temporal, (s) => s.futureStates);
  const { undo, redo } = useProjectStore.temporal.getState();

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [compactToolbar, setCompactToolbar] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches
  );
  useEffect(() => {
    const query = window.matchMedia('(max-width: 639px)');
    const update = (event: MediaQueryListEvent) => setCompactToolbar(event.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  if (!project) return null;

  const helpItems = [
    {
      id: 'help-walkthrough',
      label: 'Quick Studio Tour',
      onSelect: () => setWalkthroughOpen(true),
    },
    {
      id: 'help-shortcuts',
      label: 'Keyboard Shortcuts (?)',
      onSelect: () => setShortcutsModalOpen(true),
    },
    {
      id: 'help-commands',
      label: 'Command Palette (Ctrl+K)',
      onSelect: () => setCommandPaletteOpen(true),
    },
    {
      id: 'help-support',
      label: 'Support Framely (Buy Me a Coffee / UPI)',
      onSelect: () => setSupportModalOpen(true),
    },
    {
      id: 'help-about',
      label: `About ${APP_LABEL} (MIT · Local-First)`,
      onSelect: () =>
        addToast(
          `${APP_LABEL} — Local-first browser studio. No subscriptions or watermarks.`,
          'info'
        ),
    },
  ];

  const overflowItems = [
    ...(!isDemo ? [{
      id: 'ov-save',
      label: saveStatus === 'error' ? 'Retry local save' : 'Save locally',
      onSelect: onFlushSave,
    }] : []),
    ...(compactToolbar ? [
      {
        id: 'ov-undo',
        label: 'Undo',
        disabled: !pastStates.length,
        onSelect: () => undo(),
      },
      {
        id: 'ov-redo',
        label: 'Redo',
        disabled: !futureStates.length,
        onSelect: () => redo(),
      },
      {
        id: 'ov-polish',
        label: isPolishing ? 'Polishing...' : 'Magic Polish',
        disabled: isPolishing,
        onSelect: onMagicPolish,
      },
    ] : []),
    {
      id: 'ov-commands',
      label: 'Command Palette',
      shortcut: 'Ctrl+K',
      onSelect: () => setCommandPaletteOpen(true),
    },
    {
      id: 'ov-archive',
      label: isArchiving ? 'Packing .framely...' : 'Export .framely Archive',
      onSelect: onExportArchive,
    },
    ...helpItems.filter((i) => i.id !== 'help-commands'),
  ];

  return (
    <header
      data-testid="editor-toolbar"
      className="h-12 border-b border-[var(--divider-subtle)] bg-[var(--bg-chrome)] px-2.5 sm:px-3.5 flex items-center justify-between gap-2 shrink-0 z-20"
    >
      {/* Left: Back Navigation, Brand, Project Title, Single-line Save State, Undo/Redo */}
      <div className="flex items-center gap-1.5 min-w-0 flex-1">
        <IconButton
          variant="ghost"
          size="sm"
          disabled={isReturning}
          className="shrink-0"
          onClick={onBack}
          aria-label="Back to Projects"
          title="Back to Projects"
        >
          <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
        </IconButton>

        <div className="flex items-center gap-1.5 min-w-0 flex-1 sm:flex-initial">
          <span className="hidden sm:flex shrink-0 items-center">
            <BrandIcon size={20} tone="obsidian" />
          </span>
          {isEditingTitle ? (
            <input
              autoFocus
              aria-label="Project title"
              value={project.title}
              onChange={(e) => updateTitle(e.target.value)}
              onBlur={() => setIsEditingTitle(false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Escape') setIsEditingTitle(false);
              }}
              className="h-7 px-2 rounded-[var(--radius-xs)] bg-[var(--bg-canvas)] border border-[var(--action-primary)] text-[13px] font-semibold text-[var(--text-primary)] focus:outline-none min-w-0 w-full sm:w-56"
            />
          ) : (
            <button
              type="button"
              onClick={() => setIsEditingTitle(true)}
              data-testid="editor-project-title"
              className="text-[13px] font-semibold text-[var(--text-primary)] hover:text-[var(--text-accent)] truncate min-w-0 max-w-[130px] lg:max-w-[160px] xl:max-w-[190px] 2xl:max-w-[280px] cursor-text rounded-[var(--radius-xs)] px-1.5 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
              title={`${project.title} — Click to rename`}
            >
              {project.title}
            </button>
          )}
        </div>

        {!isDemo && <button
          type="button"
          onClick={() => {
            if (saveStatus === 'conflict') {
              setSyncConflictModalOpen(true);
            } else {
              onFlushSave();
            }
          }}
          data-testid="save-status-indicator"
          className={`hidden sm:inline-flex items-center gap-1.5 h-6 px-2 rounded-[var(--radius-xs)] text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
            saveStatus === 'error'
              ? 'bg-[var(--status-error)]/15 text-[var(--status-error-text)]'
              : saveStatus === 'conflict'
              ? 'bg-[var(--status-warning)]/15 text-[var(--status-warning)]'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
          }`}
          title={
            saveStatus === 'conflict'
              ? 'Sync conflict detected — click to resolve without overwriting newer edits'
              : 'Click to save locally to IndexedDB now (Ctrl/Cmd+S)'
          }
        >
          {saveStatus === 'saving' ? (
            <>
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--status-warning)] animate-pulse shrink-0" />
              <span>Saving...</span>
            </>
          ) : saveStatus === 'conflict' ? (
            <span>Sync conflict</span>
          ) : saveStatus === 'error' ? (
            <span>Save failed</span>
          ) : (
            <>
              <Check className="w-3.5 h-3.5 text-[var(--status-success-text)] shrink-0" strokeWidth={1.75} />
              <span className="hidden xl:inline">Saved locally</span>
            </>
          )}
        </button>}

        <div className="h-4 w-px bg-[var(--divider-subtle)] mx-0.5 hidden sm:block shrink-0" />

        <div className="hidden sm:flex items-center gap-0.5 shrink-0">
          <IconButton
            variant="ghost"
            size="sm"
            onClick={() => undo()}
            disabled={pastStates.length === 0}
            aria-label="Undo"
            title="Undo (Ctrl/Cmd+Z)"
          >
            <Undo2 className="w-3.5 h-3.5" strokeWidth={1.75} />
          </IconButton>
          <IconButton
            variant="ghost"
            size="sm"
            onClick={() => redo()}
            disabled={futureStates.length === 0}
            aria-label="Redo"
            title="Redo (Ctrl/Cmd+Shift+Z)"
          >
            <Redo2 className="w-3.5 h-3.5" strokeWidth={1.75} />
          </IconButton>
        </div>
      </div>

      {/* Center: Canvas Aspect Ratio */}
      <div className="flex items-center justify-center gap-1.5 shrink-0">
        <span className="hidden 2xl:inline text-xs text-[var(--text-secondary)]">Output format</span>
        <div
          role="group"
          aria-label="Output aspect ratio"
          className="hidden lg:inline-flex items-center p-0.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] gap-0.5"
        >
          {ASPECT_RATIOS.map((ar) => {
            const active = project.canvasStyle.aspectRatio === ar.value;
            return (
              <button
                key={ar.value}
                type="button"
                aria-pressed={active}
                onClick={() => updateCanvasStyle({ aspectRatio: ar.value })}
                className={`px-2 h-6 rounded-[var(--radius-xs)] text-xs font-medium tabular-nums whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
                  active
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-default)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                }`}
              >
                {ar.label}
              </button>
            );
          })}
        </div>

        <div className="lg:hidden">
          <DropdownMenu
            items={ASPECT_RATIOS.map((ar) => ({
              id: `ar-${ar.value}`,
              label: `${ar.label}${project.canvasStyle.aspectRatio === ar.value ? ' (current)' : ''}`,
              onSelect: () => updateCanvasStyle({ aspectRatio: ar.value }),
            }))}
            trigger={({ open, toggle }) => (
              <ToolbarButton
                active={open}
                onClick={toggle}
                aria-label="Output aspect ratio"
                title="Output format"
                className="h-7 px-2 text-xs tabular-nums border border-[var(--border-subtle)] bg-[var(--bg-canvas)] whitespace-nowrap"
              >
                <span className="hidden sm:inline">Format </span>{project.canvasStyle.aspectRatio.toUpperCase()}
              </ToolbarButton>
            )}
          />
        </div>
      </div>

      {/* Right: Commands, Secondary Utilities, Overflow & Primary Export */}
      <div className="flex items-center justify-end gap-1 sm:gap-1.5 shrink-0">
        <button
          type="button"
          data-testid="command-palette-trigger"
          onClick={() => setCommandPaletteOpen(true)}
          className="hidden md:inline-flex items-center gap-1.5 h-7 px-2 rounded-[var(--radius-sm)] bg-transparent hover:bg-[var(--bg-elevated)] border border-transparent hover:border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] whitespace-nowrap"
          title="Open Command Palette (Ctrl/Cmd+K)"
          aria-label="Open Command Palette"
        >
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" strokeWidth={1.75} />
          <span className="hidden 2xl:inline">Commands</span>
          <kbd className="hidden 2xl:inline px-1 rounded-[3px] bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[10px] font-mono text-[var(--text-muted)]">
            Ctrl+K
          </kbd>
        </button>

        {!compactToolbar && <Button
          variant="subtle"
          size="sm"
          loading={isPolishing}
          onClick={onMagicPolish}
          aria-label={isPolishing ? 'Polishing' : 'Magic Polish'}
          iconLeft={!isPolishing ? <Wand2 className="w-3.5 h-3.5 text-[var(--text-accent)]" strokeWidth={1.75} /> : undefined}
          className="whitespace-nowrap border-transparent"
          title="Auto-trim silences, add smart zooms & apply studio styling (Ctrl+Z to undo)"
        >
          {isPolishing ? 'Polishing...' : 'Magic Polish'}
        </Button>}

        <div className="hidden xl:flex shrink-0">
          <Button
            variant="ghost"
            size="sm"
            loading={isArchiving}
            onClick={onExportArchive}
            iconLeft={<Archive className="w-3.5 h-3.5" strokeWidth={1.75} />}
            className="whitespace-nowrap"
            title="Save portable .framely project archive (project JSON + local media)"
          >
            {isArchiving ? 'Packing...' : '.framely'}
          </Button>
        </div>

        <div className="hidden xl:block h-4 w-px bg-[var(--divider-subtle)] mx-0.5 shrink-0" />

        <IconButton
          variant="ghost"
          size="sm"
          onClick={onToggleInspector}
          aria-label={inspectorOpen ? 'Collapse Inspector Panel' : 'Expand Inspector Panel'}
          title={inspectorOpen ? 'Collapse Inspector Panel' : 'Expand Inspector Panel'}
        >
          {inspectorOpen ? (
            <PanelRightClose className="w-4 h-4" strokeWidth={1.75} />
          ) : (
            <PanelRightOpen className="w-4 h-4" strokeWidth={1.75} />
          )}
        </IconButton>

        <div className="hidden 2xl:flex shrink-0">
          <IconButton
            variant="ghost"
            size="sm"
            onClick={() => setShortcutsModalOpen(true)}
            aria-label="Keyboard Shortcuts"
            title="Keyboard Shortcuts (?)"
          >
            <Keyboard className="w-4 h-4" strokeWidth={1.75} />
          </IconButton>
        </div>

        <div className="hidden xl:block">
          <DropdownMenu
            items={helpItems}
            trigger={({ open, toggle }) => (
              <IconButton
                variant="ghost"
                size="sm"
                data-testid="editor-help-menu-trigger"
                onClick={toggle}
                aria-label="Help and About"
                aria-expanded={open}
                aria-haspopup="menu"
                title="Help, Quick Tour & Support Framely"
              >
                <HelpCircle className="w-4 h-4" strokeWidth={1.75} />
              </IconButton>
            )}
          />
        </div>

        <div className="xl:hidden">
          <DropdownMenu
            items={overflowItems}
            trigger={({ open, toggle }) => (
              <IconButton
                variant="ghost"
                size="sm"
                data-testid="editor-toolbar-overflow"
                onClick={toggle}
                aria-label="More workspace actions"
                aria-expanded={open}
                aria-haspopup="menu"
                title="More actions (.framely archive, shortcuts, help, support)"
              >
                <MoreHorizontal className="w-4 h-4" strokeWidth={1.75} />
              </IconButton>
            )}
          />
        </div>

        <Button
          variant="primary"
          size="sm"
          aria-label="Export Video"
          className="h-9 px-2.5 lg:px-3.5 whitespace-nowrap shrink-0"
          onClick={() => setExportModalOpen(true)}
          iconLeft={<Download className="w-3.5 h-3.5" strokeWidth={1.75} />}
        >
          <span>Export</span>
          <span className="hidden lg:inline"> Video</span>
        </Button>
      </div>
    </header>
  );
}
