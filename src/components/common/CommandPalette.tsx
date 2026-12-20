import { useFramelyTheme } from '../../hooks/useFramelyTheme';
import { useDialogFocus } from '../ui/Overlay';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Wand2,
  Scissors,
  ZoomIn,
  BookmarkPlus,
  Shield,
  Crop,
  Download,
  Archive,
  Undo2,
  Redo2,
  Keyboard,
  Palette,
  Sparkles,
  SlidersHorizontal,
  CornerDownLeft,
  Monitor,
  Snowflake,
  Image as ImageIcon,
  Heart,
} from 'lucide-react';
import { computeMagicPolish } from '../../engine/automation/magicPolish';
import { LOOK_RECIPES } from '../../engine/presets/lookRecipes';
import {
  exportFramelyArchive,
  projectHasPrivacyOverlays,
} from '../../engine/storage/projectArchive';
import { ArchiveDisclosureDialog } from './ArchiveDisclosureDialog';
import { getEditedDurationMs, useProjectStore } from '../../store/useProjectStore';
import type { InspectorTab } from '../../types/project';

interface PaletteItem {
  id: string;
  category: 'Action' | 'Look Recipe' | 'Inspector';
  label: string;
  description: string;
  shortcut?: string;
  keywords: string;
  icon: typeof Wand2;
  run: () => void | Promise<void>;
}

const INSPECTOR_TAB_LIST: { id: InspectorTab; label: string; desc: string }[] = [
  { id: 'background', label: 'Background & Look', desc: 'Look recipes, gradients, padding & motion blur' },
  { id: 'frame', label: 'Frame & Source Crop', desc: 'Aspect ratio, device mockup, 3D tilt & crop' },
  { id: 'zoom', label: 'Zoom & Springs', desc: 'Zoom scale, target focal point & spring physics' },
  { id: 'cursor', label: 'Cursor & Click SFX', desc: 'Synthetic cursor, spotlight, ripples & click audio' },
  { id: 'camera', label: 'Webcam & Layout', desc: 'PiP bubble, split layout & AI background removal' },
  { id: 'captions', label: 'Captions & Script', desc: 'Whisper transcription, SRT/VTT & style presets' },
  { id: 'overlays', label: 'Privacy Blur & Loupe', desc: 'Redact sensitive pixels & magnifier callouts' },
  { id: 'audio', label: 'Audio & Voice', desc: 'Voice studio EQ, de-esser, music bed & voiceover' },
  { id: 'brand', label: 'Brand, HUD & Progress', desc: 'Keystroke HUD, watermark, lower-third & progress bar' },
];

function scoreMatch(item: PaletteItem, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const hay = `${item.label} ${item.category} ${item.description} ${item.keywords}`.toLowerCase();
  const terms = q.split(/\s+/).filter(Boolean);
  let score = 0;
  for (const term of terms) {
    const labelLower = item.label.toLowerCase();
    if (labelLower.startsWith(term)) {
      score += 100;
    } else if (labelLower.includes(term)) {
      score += 60;
    } else if (hay.includes(term)) {
      score += 25;
    } else {
      return 0;
    }
  }
  return score;
}

export function CommandPalette() {
  const isOpen = useProjectStore((s) => s.isCommandPaletteOpen);
  const setOpen = useProjectStore((s) => s.setCommandPaletteOpen);
  const project = useProjectStore((s) => s.project);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [pendingArchiveConfirm, setPendingArchiveConfirm] = useState(false);
  const [isExportingArchive, setIsExportingArchive] = useState(false);
  const { theme } = useFramelyTheme();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const keyboardNavigation = useRef(true);
  useDialogFocus(isOpen, () => setOpen(false), dialogRef, closeRef);

  const items = useMemo<PaletteItem[]>(() => {
    if (!project) return [];

    const actions: PaletteItem[] = [
      {
        id: 'act-magic-polish',
        category: 'Action',
        label: 'Magic Polish Recording',
        description: 'Auto-trim silences, detect smart zooms & apply studio styling',
        keywords: 'auto polish ai style silence zoom',
        icon: Wand2,
        run: async () => {
          const st = useProjectStore.getState();
          if (!st.project) return;
          const { nextProject, summary } = await computeMagicPolish(st.project);
          st.replaceProjectAtomic(nextProject);
          st.addToast(`Magic Polish: ${summary}`, 'success');
        },
      },
      {
        id: 'act-manage-local-ai',
        category: 'Action',
        label: 'On-Device Intelligence & AI Models',
        description: 'Download, manage, or remove offline caption, background, and privacy models',
        keywords: 'ai models whisper mediapipe tesseract webgpu cache offline',
        icon: Wand2,
        run: () => {
          useProjectStore.getState().setAiModelsModalOpen(true);
        },
      },
      {
        id: 'act-split-clip',
        category: 'Action',
        label: 'Split Clip at Playhead',
        description: 'Cut the current clip cleanly into two segments at playhead time',
        shortcut: 'S',
        keywords: 'cut trim blade split',
        icon: Scissors,
        run: () => {
          const st = useProjectStore.getState();
          st.splitClipAt(st.currentTimeMs);
        },
      },
      {
        id: 'act-add-zoom',
        category: 'Action',
        label: 'Add Smart Zoom Keyframe',
        description: 'Insert a smooth spring zoom at the current playhead timestamp',
        shortcut: 'Z',
        keywords: 'zoom focus keyframe scale',
        icon: ZoomIn,
        run: () => {
          const st = useProjectStore.getState();
          st.addZoomSegment({
            startTimeMs: st.currentTimeMs,
            endTimeMs: st.currentTimeMs + 2200,
            scale: 1.8,
            targetX: 0.5,
            targetY: 0.5,
            preset: 'snappy',
          });
        },
      },
      {
        id: 'act-freeze-frame',
        category: 'Action',
        label: 'Insert 2s Freeze Frame',
        description: 'Hold the current video frame for 2.0 seconds while keeping voiceover smooth',
        shortcut: 'F',
        keywords: 'freeze frame pause hold still image',
        icon: Snowflake,
        run: () => {
          const st = useProjectStore.getState();
          st.insertFreezeFrameAt(st.currentTimeMs, 2000);
          st.addToast('Inserted 2s Freeze Frame at playhead', 'success');
        },
      },
      {
        id: 'act-add-chapter',
        category: 'Action',
        label: 'Add Chapter Marker',
        description: 'Place a named chapter pill badge at the playhead',
        shortcut: 'M',
        keywords: 'chapter badge section marker',
        icon: BookmarkPlus,
        run: () => {
          const st = useProjectStore.getState();
          st.addChapter(st.currentTimeMs);
          st.addToast('Added chapter marker at playhead', 'success');
        },
      },
      {
        id: 'act-add-blur',
        category: 'Action',
        label: 'Add Privacy Blur Mask',
        description: 'Redact emails, API keys, or sensitive UI areas at playhead',
        keywords: 'blur redact privacy hide pii',
        icon: Shield,
        run: () => {
          const st = useProjectStore.getState();
          if (!st.project) return;
          const dur = getEditedDurationMs(st.project.clips);
          const id = st.addAnnotation({
            type: 'privacy-blur',
            startTimeMs: st.currentTimeMs,
            endTimeMs: Math.min(dur, st.currentTimeMs + 3500),
            x: 0.35,
            y: 0.35,
            width: 0.3,
            height: 0.14,
            color: '#596FC9',
            blurStrength: 18,
          });
          st.setSelectedAnnotationId(id);
          st.setActiveInspectorTab('overlays');
          st.addToast('Added Privacy Blur Mask at playhead', 'success');
        },
      },
      {
        id: 'act-add-loupe',
        category: 'Action',
        label: 'Add Glass Magnifier Loupe',
        description: 'Insert a crystal 2x magnifier callout lens on screen',
        keywords: 'loupe magnifier lens glass zoom overlay',
        icon: Search,
        run: () => {
          const st = useProjectStore.getState();
          if (!st.project) return;
          const dur = getEditedDurationMs(st.project.clips);
          const id = st.addAnnotation({
            type: 'loupe',
            startTimeMs: st.currentTimeMs,
            endTimeMs: Math.min(dur, st.currentTimeMs + 3500),
            x: 0.38,
            y: 0.35,
            width: 0.22,
            height: 0.22,
            color: '#596FC9',
            magnification: 2.0,
          });
          st.setSelectedAnnotationId(id);
          st.setActiveInspectorTab('overlays');
          st.addToast('Added Glass Loupe at playhead', 'success');
        },
      },
      {
        id: 'act-crop-source',
        category: 'Action',
        label: 'Toggle Source Crop Mode',
        description: 'Trim Windows taskbar, browser bars, or window edges non-destructively',
        keywords: 'crop taskbar trim screen edges frame',
        icon: Crop,
        run: () => {
          const st = useProjectStore.getState();
          st.setActiveInspectorTab('frame');
          st.setIsCroppingSource(!st.isCroppingSource);
        },
      },
      {
        id: 'act-export-video',
        category: 'Action',
        label: 'Export Video / GIF / Frames',
        description: 'Open WebCodecs H.264 MP4, OPFS Disk Stream, GIF & Thumbnail exporter',
        shortcut: 'Ctrl+E',
        keywords: 'render download mp4 gif png 4k stream opfs',
        icon: Download,
        run: () => {
          useProjectStore.getState().setExportModalOpen(true);
        },
      },
      {
        id: 'act-duplicate-clip',
        category: 'Action',
        label: 'Duplicate Selected Clip(s)',
        description: 'Insert copies of selected clip(s) immediately after selection',
        shortcut: 'Ctrl+D',
        keywords: 'clone copy duplicate clip timeline',
        icon: Scissors,
        run: () => {
          useProjectStore.getState().duplicateSelectedClips();
        },
      },
      {
        id: 'act-copy-style',
        category: 'Action',
        label: 'Copy Stage Style & Audio Properties',
        description: 'Copy transform, frame styling, crop, clip speed & audio settings',
        shortcut: 'Ctrl+C',
        keywords: 'copy style transform crop audio paste',
        icon: Palette,
        run: () => {
          useProjectStore.getState().copyProperties('all-style');
        },
      },
      {
        id: 'act-paste-style',
        category: 'Action',
        label: 'Paste Compatible Style Properties',
        description: 'Apply previously copied transform, style, crop, or audio properties',
        shortcut: 'Ctrl+V',
        keywords: 'paste apply style transform crop audio',
        icon: SlidersHorizontal,
        run: () => {
          useProjectStore.getState().pasteProperties();
        },
      },
      {
        id: 'act-fit-timeline',
        category: 'Action',
        label: 'Fit Timeline to Window',
        description: 'Zoom out horizontally to fit the full project duration',
        shortcut: '\\',
        keywords: 'fit timeline zoom overview',
        icon: Monitor,
        run: () => {
          window.dispatchEvent(new CustomEvent('framely:fit-timeline'));
        },
      },
      {
        id: 'act-thumbnail-studio',
        category: 'Action',
        label: 'Design Cover Thumbnail',
        description: 'Open 1280x720 / 1080x1920 cover canvas studio with headline & camera cutout',
        keywords: 'thumbnail cover youtube png webp designer banner',
        icon: ImageIcon,
        run: () => {
          useProjectStore.getState().setThumbnailModalOpen(true);
        },
      },
      {
        id: 'act-save-framely',
        category: 'Action',
        label: 'Save Portable Project (.framely)',
        description: 'Bundle project JSON + recorded blobs into an offline .framely file',
        keywords: 'archive backup save file zip',
        icon: Archive,
        run: async () => {
          const st = useProjectStore.getState();
          if (!st.project) return;
          if (projectHasPrivacyOverlays(st.project)) {
            setPendingArchiveConfirm(true);
            return;
          }
          const { blob, filename } = await exportFramelyArchive(st.project);
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 4000);
          st.addToast(`Exported portable archive ${filename}`, 'success');
        },
      },
      {
        id: 'act-undo',
        category: 'Action',
        label: 'Undo Last Edit',
        description: 'Revert the previous timeline or inspector edit',
        shortcut: 'Ctrl+Z',
        keywords: 'revert back history',
        icon: Undo2,
        run: () => {
          useProjectStore.temporal.getState().undo();
        },
      },
      {
        id: 'act-redo',
        category: 'Action',
        label: 'Redo Edit',
        description: 'Re-apply the last undone edit',
        shortcut: 'Ctrl+Shift+Z',
        keywords: 'forward history redo',
        icon: Redo2,
        run: () => {
          useProjectStore.temporal.getState().redo();
        },
      },
      {
        id: 'act-shortcuts',
        category: 'Action',
        label: 'Keyboard Shortcuts Reference',
        description: 'View all editor timeline & playback shortcuts',
        shortcut: '?',
        keywords: 'keys help hotkeys',
        icon: Keyboard,
        run: () => {
          useProjectStore.getState().setShortcutsModalOpen(true);
        },
      },
      {
        id: 'act-bridge',
        category: 'Action',
        label: 'Cursor Companion & OS Desktop Bridge',
        description: 'Configure Chrome Extension & OS-wide native mouse/keystroke telemetry',
        keywords: 'extension companion python bridge mouse track',
        icon: Monitor,
        run: () => {
          useProjectStore.getState().setExtensionModalOpen(true);
        },
      },
      {
        id: 'act-support',
        category: 'Action',
        label: 'Support Framely',
        description: 'Voluntary contribution via Buy Me a Coffee or UPI QR',
        keywords: 'donate support buy me a coffee upi qr sponsor',
        icon: Heart,
        run: () => {
          useProjectStore.getState().setSupportModalOpen(true);
        },
      },
      {
        id: 'act-walkthrough',
        category: 'Action',
        label: 'Quick Studio Tour',
        description: 'Open optional 4-step interactive editor walkthrough',
        keywords: 'tour help guide onboarding walkthrough',
        icon: Keyboard,
        run: () => {
          useProjectStore.getState().setWalkthroughOpen(true);
        },
      },
    ];

    const recipes: PaletteItem[] = [
      ...LOOK_RECIPES.map((r) => ({
        id: `look-${r.id}`,
        category: 'Look Recipe' as const,
        label: `Apply Look: ${r.name}`,
        description: r.tagline,
        keywords: `recipe preset look theme ${r.shortName} ${r.tagline}`,
        icon: Sparkles,
        run: () => {
          const st = useProjectStore.getState();
          if (!st.project) return;
          st.applyLook(r.id);
          st.addToast(`Applied "${r.name}" look`, 'success');
        },
      })),
      {
        id: 'look-remove',
        category: 'Look Recipe' as const,
        label: 'Remove Applied Studio Look',
        description: 'Return to clean Original framing while preserving media, timeline, and camera',
        keywords: 'remove reset look clear styling',
        icon: Sparkles,
        run: () => {
          const st = useProjectStore.getState();
          if (!st.project) return;
          st.removeLook();
          st.addToast('Removed Studio Look styling', 'info');
        },
      },
    ];

    const tabs: PaletteItem[] = INSPECTOR_TAB_LIST.map((t) => ({
      id: `tab-${t.id}`,
      category: 'Inspector',
      label: `Inspector: ${t.label}`,
      description: t.desc,
      keywords: `tab panel inspector ${t.id} ${t.label}`,
      icon: t.id === 'background' ? Palette : SlidersHorizontal,
      run: () => {
        useProjectStore.getState().setActiveInspectorTab(t.id);
      },
    }));

    return [...actions, ...recipes, ...tabs];
  }, [project]);

  const filtered = useMemo(() => {
    const scored = items
      .map((item) => ({ item, score: scoreMatch(item, query) }))
      .filter((entry) => entry.score > 0);
    if (query.trim()) {
      scored.sort((a, b) => b.score - a.score);
    }
    return scored.map((entry) => entry.item);
  }, [items, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  // Scroll only the results. Pointer hover must never pull a row away from the user.
  useLayoutEffect(() => {
    const list = listRef.current;
    const option = list?.children[activeIndex];
    if (!keyboardNavigation.current || !list || !option) return;
    const row = option.getBoundingClientRect();
    const bounds = list.getBoundingClientRect();
    if (row.top < bounds.top) list.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom;
  }, [activeIndex, filtered]);

  const executeArchiveConfirm = async () => {
    const st = useProjectStore.getState();
    if (!st.project) return;
    setIsExportingArchive(true);
    try {
      const { blob, filename } = await exportFramelyArchive(st.project);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      st.addToast(`Exported portable archive ${filename}`, 'success');
    } finally {
      setIsExportingArchive(false);
      setPendingArchiveConfirm(false);
    }
  };

  if ((!isOpen && !pendingArchiveConfirm) || !project) return null;

  if (!isOpen && pendingArchiveConfirm) {
    return (
      <ArchiveDisclosureDialog
        open
        projectTitle={project.title}
        loading={isExportingArchive}
        onCancel={() => setPendingArchiveConfirm(false)}
        onConfirm={() => void executeArchiveConfirm()}
      />
    );
  }

  const executeItem = (item: PaletteItem) => {
    setOpen(false);
    Promise.resolve(item.run()).catch((err) => {
      useProjectStore
        .getState()
        .addToast(err instanceof Error ? err.message : 'Command failed', 'error');
    });
  };

  return (
    <div
      data-testid="command-palette-overlay"
      data-theme={theme}
      className="framely-surface fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-start justify-center pt-[min(14dvh,6rem)] pb-3 px-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette"
        style={{ boxShadow: 'var(--shadow-dialog)' }}
        className="max-h-full w-full max-w-xl rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] overflow-hidden flex flex-col"
      >
        <div className="flex items-center shrink-0 gap-2 pl-4 pr-2 py-1.5 border-b border-[var(--divider-subtle)]">
          <Search className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
          <input
            data-autofocus
            aria-label="Search commands"
            data-testid="command-palette-input"
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-list"
            aria-activedescendant={filtered[activeIndex] ? `command-opt-${filtered[activeIndex].id}` : undefined}
            value={query}
            onChange={(e) => { keyboardNavigation.current = true; setQuery(e.target.value); }}
            onKeyDown={(e) => {
              keyboardNavigation.current = true;
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((prev) =>
                  filtered.length === 0 ? 0 : (prev + 1) % filtered.length
                );
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((prev) =>
                  filtered.length === 0 ? 0 : (prev - 1 + filtered.length) % filtered.length
                );
              } else if (e.key === 'Home') {
                e.preventDefault();
                setActiveIndex(0);
              } else if (e.key === 'End') {
                e.preventDefault();
                setActiveIndex(Math.max(0, filtered.length - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const chosen = filtered[activeIndex];
                if (chosen) executeItem(chosen);
              }
            }}
            placeholder="Search commands"
            className="min-w-0 flex-1 rounded-[var(--radius-xs)] bg-transparent px-1 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <button
            type="button"
            ref={closeRef}
            aria-label="Close command palette"
            onClick={() => setOpen(false)}
            className="size-11 grid place-items-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <span className="text-xs font-medium">Esc</span>
          </button>
        </div>

        <div
          tabIndex={-1}
          ref={listRef}
          id="command-palette-list"
          role="listbox"
          aria-label="Commands"
          className="max-h-80 overflow-y-auto py-1.5 divide-y divide-[var(--divider-subtle)]"
        >
          {filtered.map((item, idx) => {
            const Icon = item.icon;
            const isSelected = idx === activeIndex;
            return (
              <div
                key={item.id}
                id={`command-opt-${item.id}`}
                role="option"
                  tabIndex={-1}
                aria-selected={isSelected}
                data-testid={`command-item-${item.id}`}
                onMouseMove={() => { keyboardNavigation.current = false; setActiveIndex(idx); }}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => executeItem(item)}
                className={`w-full px-4 py-2.5 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                  isSelected ? 'bg-[var(--action-primary)]/18' : 'hover:bg-[var(--bg-interactive)]'
                }`}
              >
                <div
                  className={`w-7 h-7 rounded-[var(--radius-sm)] flex items-center justify-center shrink-0 border ${
                    isSelected
                      ? 'bg-[var(--action-primary)]/20 border-[var(--action-primary)]/60 text-[var(--text-accent)]'
                      : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-[var(--text-primary)] min-w-0 [overflow-wrap:anywhere]">
                      {item.label}
                    </span>
                    <span className="hidden sm:inline text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-[var(--radius-xs)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-secondary)] shrink-0">
                      {item.category}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5">{item.description}</p>
                </div>
                {item.shortcut ? (
                  <kbd className="px-1.5 py-0.5 rounded-[var(--radius-xs)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[10px] font-mono text-[var(--text-primary)] shrink-0">
                    {item.shortcut}
                  </kbd>
                ) : (
                  isSelected && <CornerDownLeft className="w-3.5 h-3.5 text-[var(--text-accent)] shrink-0" />
                )}
              </div>
            );
          })}
        </div>
        <div role="status" className="text-center text-sm text-[var(--text-secondary)]">
          {filtered.length === 0 && <p className="px-4 pb-5">No matching commands. Try another search.</p>}
        </div>
      </div>
    </div>
  );
}
