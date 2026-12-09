import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useProjectStore } from '../../store/useProjectStore';

export function SliderField({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: string;
  onChange: (v: number) => void;
}) {
  const dragRef = useRef<{ active: boolean; initial: number; latest: number }>({
    active: false,
    initial: value,
    latest: value,
  });
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const commitDrag = () => {
    if (!dragRef.current.active) return;
    const { initial, latest } = dragRef.current;
    dragRef.current.active = false;
    if (latest !== initial) {
      onChangeRef.current(initial);
      useProjectStore.temporal.getState().resume();
      onChangeRef.current(latest);
    } else {
      useProjectStore.temporal.getState().resume();
    }
  };

  useEffect(() => {
    return () => {
      if (dragRef.current.active) {
        dragRef.current.active = false;
        useProjectStore.temporal.getState().resume();
      }
    };
  }, []);

  const handlePointerDown = () => {
    if (dragRef.current.active) return;
    dragRef.current = { active: true, initial: value, latest: value };
    useProjectStore.temporal.getState().pause();

    const onWinUp = () => {
      window.removeEventListener('pointerup', onWinUp);
      window.removeEventListener('pointercancel', onWinUp);
      commitDrag();
    };
    window.addEventListener('pointerup', onWinUp);
    window.addEventListener('pointercancel', onWinUp);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
        <span>{label}</span>
        <span className="font-mono tabular-nums text-[var(--text-primary)]">
          {Number.isInteger(step) ? value : value.toFixed(1)}
          {unit}
        </span>
      </div>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onPointerDown={handlePointerDown}
        onChange={(e) => {
          const next = parseFloat(e.target.value);
          if (dragRef.current.active) {
            dragRef.current.latest = next;
          }
          onChange(next);
        }}
        className="w-full studio-slider"
      />
    </div>
  );
}

export function ToggleField({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between py-1 cursor-pointer">
      <span className="text-xs text-[var(--text-secondary)]">{label}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="accent-[#596FC9] w-4 h-4 cursor-pointer rounded-[var(--radius-xs)]"
      />
    </label>
  );
}

export function AdvancedSection({
  title = 'Advanced',
  defaultOpen = false,
  children,
}: {
  title?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="pt-2 border-t border-zinc-800/80">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full py-1.5 flex items-center justify-between text-[11px] font-medium text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
      >
        <span>{title}</span>
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 text-zinc-500" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-zinc-500" />
        )}
      </button>
      {open && <div className="pt-2.5 space-y-3">{children}</div>}
    </div>
  );
}
