import { useEffect } from 'react';
import { X, Keyboard } from 'lucide-react';
import { useProjectStore } from '../../store/useProjectStore';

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

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setOpen]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={() => setOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-modal-title"
        style={{ boxShadow: 'var(--shadow-dialog)' }}
        className="w-full max-w-md max-h-[90vh] rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--divider-subtle)] shrink-0">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-[var(--text-accent)]" />
            <h2 id="shortcuts-modal-title" className="text-sm font-medium text-[var(--text-primary)]">
              Keyboard Shortcuts
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close keyboard shortcuts"
            className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-2.5 overflow-y-auto">
          {SHORTCUTS.map((item) => (
            <div key={item.desc} className="flex items-center justify-between text-sm">
              <span className="text-zinc-300">{item.desc}</span>
              <div className="flex items-center gap-1">
                {item.keys.map((k) => (
                  <kbd
                    key={k}
                    className="px-2 py-0.5 text-xs font-mono rounded-md bg-zinc-900 border border-zinc-700 text-zinc-200"
                  >
                    {k}
                  </kbd>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
