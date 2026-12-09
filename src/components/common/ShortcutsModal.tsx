import { useProjectStore } from '../../store/useProjectStore';
import { Dialog } from '../ui';

const SHORTCUTS = [
  { keys: ['Space'], desc: 'Play / Pause preview' },
  { keys: ['←', '→'], desc: 'Step backward / forward 1 frame' },
  { keys: ['Ctrl/Cmd', 'S'], desc: 'Save project locally' },
  { keys: ['Ctrl/Cmd', 'K'], desc: 'Open Command Palette' },
  { keys: ['S'], desc: 'Split clip at playhead' },
  { keys: ['Z'], desc: 'Add zoom keyframe at playhead' },
  { keys: ['F'], desc: 'Insert 2s Freeze Frame at playhead' },
  { keys: ['M'], desc: 'Mark chapter at playhead' },
  { keys: ['Backspace', 'Del'], desc: 'Delete selected item or clip' },
  { keys: ['Ctrl/Cmd', 'Z'], desc: 'Undo last timeline edit' },
  { keys: ['Ctrl/Cmd', 'Shift', 'Z'], desc: 'Redo timeline edit' },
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
      maxWidthClass="max-w-md"
    >
      <div className="space-y-2.5">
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
