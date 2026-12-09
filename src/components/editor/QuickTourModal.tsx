import { useState } from 'react';
import { ArrowRight, Captions, Download, Palette, ZoomIn } from 'lucide-react';
import { useProjectStore } from '../../store/useProjectStore';
import type { InspectorTab } from '../../types/project';
import { Button, Dialog } from '../ui';

interface TourStep {
  title: string;
  summary: string;
  tip: string;
  actionLabel: string;
  tab?: InspectorTab;
  openExport?: boolean;
  icon: typeof Palette;
}

const TOUR_STEPS: TourStep[] = [
  {
    title: '1. Frame & Look Recipes',
    summary:
      'Pick an aspect ratio (16:9, 9:16, 1:1) in the top bar, or apply a two-column Studio Look Recipe with padding, window frame, and smooth corner radii.',
    tip: 'Drag Source Crop edges right on the stage to hide taskbars or browser chrome non-destructively.',
    actionLabel: 'Open Background & Look',
    tab: 'background',
    icon: Palette,
  },
  {
    title: '2. Target Spring Zooms & Privacy',
    summary:
      'Press Z at the playhead to add a zoom keyframe, then drag the focal crosshair anywhere on the preview stage. Need to hide secrets? Drop an opaque Privacy Blur box.',
    tip: 'Click Magic Polish or Auto-Zoom Clicks on the timeline to focus key interactions automatically.',
    actionLabel: 'Open Zoom Controls',
    tab: 'zoom',
    icon: ZoomIn,
  },
  {
    title: '3. Local Audio & On-Device Captions',
    summary:
      'Generate word-level captions locally with Whisper WebGPU/WASM (first use caches weights on your device) or import existing .SRT/.VTT files.',
    tip: 'Click words in the transcript to seek, fix typos inline, or trim filler pauses cleanly.',
    actionLabel: 'Open Captions & Script',
    tab: 'captions',
    icon: Captions,
  },
  {
    title: '4. Local Export & .framely Backups',
    summary:
      'Export hardware-accelerated H.264 MP4, Animated GIF, or PNG stills directly from your browser with zero uploads and zero watermarks.',
    tip: 'Save a portable .framely archive from the toolbar to keep a durable backup outside browser storage.',
    actionLabel: 'Open Export Dialog',
    openExport: true,
    icon: Download,
  },
];

export function QuickTourModal() {
  const open = useProjectStore((s) => s.isWalkthroughOpen);
  const setOpen = useProjectStore((s) => s.setWalkthroughOpen);
  const setActiveInspectorTab = useProjectStore((s) => s.setActiveInspectorTab);
  const setExportModalOpen = useProjectStore((s) => s.setExportModalOpen);
  const [stepIdx, setStepIdx] = useState(0);

  const step = TOUR_STEPS[stepIdx] ?? TOUR_STEPS[0];
  const Icon = step.icon;

  const handleClose = () => {
    setOpen(false);
    setStepIdx(0);
  };

  const handleJump = () => {
    if (step.tab) {
      setActiveInspectorTab(step.tab);
      setOpen(false);
    } else if (step.openExport) {
      setOpen(false);
      setExportModalOpen(true);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      title="Quick Studio Tour"
      description="Optional 4-step guide using real editor controls."
      maxWidthClass="max-w-lg"
      footer={
        <>
          <button
            type="button"
            onClick={handleClose}
            className="px-3 py-1.5 rounded-[var(--radius-sm)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            Close
          </button>
          {stepIdx > 0 && (
            <Button variant="secondary" size="sm" onClick={() => setStepIdx((i) => i - 1)}>
              Back
            </Button>
          )}
          {stepIdx < TOUR_STEPS.length - 1 ? (
            <Button variant="primary" size="sm" onClick={() => setStepIdx((i) => i + 1)}>
              Next step
            </Button>
          ) : (
            <Button variant="primary" size="sm" onClick={handleClose}>
              Done
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4" data-testid="quick-tour-content">
        <div className="flex items-center gap-1.5">
          {TOUR_STEPS.map((s, idx) => (
            <button
              key={s.title}
              type="button"
              onClick={() => setStepIdx(idx)}
              aria-label={`Jump to ${s.title}`}
              className={`h-1.5 flex-1 rounded-full transition-colors cursor-pointer ${
                idx === stepIdx
                  ? 'bg-[var(--action-primary)]'
                  : idx < stepIdx
                  ? 'bg-[var(--text-accent)]/50'
                  : 'bg-[var(--bg-interactive)]'
              }`}
            />
          ))}
        </div>

        <div className="p-4 rounded-[var(--radius-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
            <Icon className="w-4 h-4 text-[var(--text-accent)] shrink-0" />
            <span>{step.title}</span>
          </div>
          <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">{step.summary}</p>
          <p className="text-xs text-[var(--text-muted)] pt-1">{step.tip}</p>
        </div>

        <button
          type="button"
          onClick={handleJump}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-accent)] hover:underline cursor-pointer"
        >
          <span>{step.actionLabel}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </Dialog>
  );
}
