import '../../styles/slider.css';
import { useEffect, useRef, type ReactNode } from 'react';
import { useProjectStore } from '../../store/useProjectStore';
import { InspectorSection, ScrubNumberField, Switch } from '../ui';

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
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-[var(--text-secondary)]">{label}</span>
        <ScrubNumberField
          ariaLabel={`${label} numeric value`}
          value={value}
          min={min}
          max={max}
          step={step}
          unit={unit}
          onChange={onChange}
        />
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
  description,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  description?: string;
}) {
  return <Switch label={label} checked={checked} onChange={onChange} description={description} />;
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
  return (
    <InspectorSection title={title} collapsible defaultOpen={defaultOpen}>
      {children}
    </InspectorSection>
  );
}
