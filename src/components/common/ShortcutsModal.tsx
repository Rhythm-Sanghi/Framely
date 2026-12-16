import { useProjectStore } from '../../store/useProjectStore';
import { Dialog } from '../ui';

const SHORTCUTS = [
  { keys: ['Space', 'K'], desc: 'Play / Pause preview' },
  { keys: ['J', 'L'], desc: 'Shuttle reverse (-1×/-2×) / forward (1×/2×/4×)' },
  { keys: ['←', '→'], desc: 'Step backward / forward 1 output frame (Shift: 10 frames)' },
  { keys: ['[', ']'], desc: 'Jump to previous / next edit boundary' },
  { keys: ['Home', 'End'], desc: 'Jump to project start / end' },
  { keys: ['\\'], desc: 'Fit timeline to window' },
  { keys: ['S'], desc: 'Split clip at playhead' },
  { keys: ['Ctrl/Cmd', 'D'], desc: 'Duplicate selected clip(s)' },
  { keys: ['Z'], desc: 'Add zoom keyframe at playhead' },
  { keys: ['F'], desc: 'Insert 2s Freeze Frame at playhead' },
  { keys: ['M'], desc: 'Mark chapter at playhead' },
  { keys: ['Del'], desc: 'Delete selected item or clip (keep overlays)' },
  { keys: ['Shift', 'Del'], desc: 'Ripple Delete selected clip(s) & shift overlays' },
  { keys: ['Ctrl/Cmd', 'C / V'], desc: 'Copy / Paste compatible properties' },
  { keys: ['Ctrl/Cmd', 'S'], desc: 'Save project locally' },
  { keys: ['Ctrl/Cmd', 'E'], desc: 'Open Export modal (also Shift+E)' },
  { keys: ['Ctrl/Cmd', 'K'], desc: 'Open Command Palette' },
  { keys: ['Ctrl/Cmd', 'Z'], desc: 'Undo last edit (Ctrl/Cmd+Shift+Z Redo)' },
  { keys: ['?'], desc: 'Toggle keyboard shortcuts' },
];

export function ShortcutsModal() {
  const open = useProjectStore((s) => s.isShortcutsModalOpen);
  const setOpen = useProjectStore((s) => s.setShortcutsModalOpen);

  return (
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      title="Keyboard Shortcuts"
      description="Editor navigation, timeline actions, and quick commands"
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-2.5 max-h-[68vh] overflow-y-auto pr-1">
        {SHORTCUTS.map((item) => (
          <div key={item.desc} className="flex items-center justify-between gap-4 text-sm">
            <span className="text-[var(--text-secondary)]">{item.desc}</span>
            <div className="flex items-center gap-1 shrink-0">
              {item.keys.map((k) => (
                <kbd
                  key={k}
                  className="px-2 py-0.5 text-xs font-mono rounded-[var(--radius-xs)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                >
                  {k}
                </kbd>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Dialog>
  );
}
