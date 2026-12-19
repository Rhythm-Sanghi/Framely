import { useProjectStore } from '../../store/useProjectStore';
import { Dialog } from '../ui';

interface ShortcutGroup {
  title: string;
  items: { keys: string[]; desc: string }[];
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Playback',
    items: [
      { keys: ['Space', 'K'], desc: 'Play / Pause preview' },
      { keys: ['J', 'L'], desc: 'Shuttle reverse (-1×/-2×) / forward (1×/2×/4×)' },
    ],
  },
  {
    title: 'Navigation',
    items: [
      { keys: ['←', '→'], desc: 'Step backward / forward 1 output frame (Shift: 10 frames)' },
      { keys: ['[', ']'], desc: 'Jump to previous / next edit boundary' },
      { keys: ['Home', 'End'], desc: 'Jump to project start / end' },
      { keys: ['\\'], desc: 'Fit timeline to window' },
    ],
  },
  {
    title: 'Timeline Editing',
    items: [
      { keys: ['S'], desc: 'Split clip at playhead' },
      { keys: ['Ctrl/Cmd', 'D'], desc: 'Duplicate selected clip(s) (or toolbar Duplicate button)' },
      { keys: ['Z'], desc: 'Add zoom keyframe at playhead' },
      { keys: ['F'], desc: 'Insert 2s Freeze Frame at playhead' },
      { keys: ['M'], desc: 'Mark chapter at playhead' },
      { keys: ['Del'], desc: 'Delete selected item or clip (keep companion tracks stationary)' },
      { keys: ['Shift', 'Del'], desc: 'Ripple Delete selected clip(s) & shift unlocked overlays' },
    ],
  },
  {
    title: 'Project Actions',
    items: [
      { keys: ['Ctrl/Cmd', 'C / V'], desc: 'Copy / Paste compatible editing properties' },
      { keys: ['Ctrl/Cmd', 'Z'], desc: 'Undo last edit (Ctrl/Cmd+Shift+Z or Ctrl+Y Redo)' },
      { keys: ['Ctrl/Cmd', 'S'], desc: 'Save project locally' },
      { keys: ['Ctrl/Cmd', 'E'], desc: 'Open Export modal (alternative: Shift+E)' },
    ],
  },
  {
    title: 'General Commands',
    items: [
      { keys: ['Ctrl/Cmd', 'K'], desc: 'Open Command Palette' },
      { keys: ['?'], desc: 'Toggle keyboard shortcuts' },
    ],
  },
];

export function ShortcutsModal() {
  const open = useProjectStore((s) => s.isShortcutsModalOpen);
  const setOpen = useProjectStore((s) => s.setShortcutsModalOpen);

  return (
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      title="Keyboard Shortcuts"
      description="Playback, navigation, timeline editing, project actions, and quick commands"
      maxWidthClass="max-w-lg"
    >
      <div
        data-testid="shortcuts-modal-content"
        className="space-y-4 max-h-[65vh] overflow-y-auto pr-1"
      >
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.title} aria-label={group.title} className="space-y-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] border-b border-[var(--divider-subtle)] pb-1">
              {group.title}
            </h3>
            <div className="space-y-2">
              {group.items.map((item) => (
                <div key={item.desc} className="flex items-center justify-between gap-4 text-sm">
                  <span className="text-[var(--text-secondary)] leading-snug">{item.desc}</span>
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
          </section>
        ))}
        <p className="text-[11px] text-[var(--text-muted)] leading-relaxed pt-1 border-t border-[var(--divider-subtle)]">
          Browser-reserved bindings vary by OS. Use <kbd className="font-mono">Shift+E</kbd>, the timeline Duplicate button, or <kbd className="font-mono">Ctrl/Cmd+K</kbd> as reliable alternatives. Shortcuts are suspended inside text fields, text selections, and IME/AltGr input.
        </p>
      </div>
    </Dialog>
  );
}
