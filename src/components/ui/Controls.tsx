import '../../styles/slider.css';
import { useId } from 'react';
import { Check } from 'lucide-react';

export interface CheckboxProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  error?: string;
  description?: string;
  'data-testid'?: string;
}

export function Checkbox({
  label,
  checked,
  onChange,
  disabled = false,
  error,
  description,
  'data-testid': testId,
}: CheckboxProps) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label
        htmlFor={id}
        className={`inline-flex items-start gap-2.5 select-none ${
          disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
        }`}
      >
        <button
          id={id}
          type="button"
          role="checkbox"
          data-testid={testId}
          aria-checked={checked}
          disabled={disabled}
          onClick={() => onChange(!checked)}
          className={`mt-0.5 w-4 h-4 rounded-[var(--radius-xs)] border flex items-center justify-center shrink-0 transition-colors duration-[var(--dur-press)] ${
            checked
              ? 'bg-[var(--action-primary)] border-[var(--action-primary)] text-[var(--brand-white)]'
              : error
                ? 'bg-[var(--bg-canvas)] border-[var(--status-error)]'
                : 'bg-[var(--bg-canvas)] border-[var(--border-control)] hover:border-[var(--text-secondary)]'
          }`}
        >
          {checked && <Check className="w-3 h-3 stroke-[2.5]" />}
        </button>
        <span className="text-[13px] leading-snug text-[var(--text-primary)]">
          {label}
          {description && (
            <span className="block text-xs text-[var(--text-muted)] mt-0.5">{description}</span>
          )}
        </span>
      </label>
      {error && (
        <p role="alert" className="text-xs text-[var(--status-error-text)] pl-6">
          {error}
        </p>
      )}
    </div>
  );
}

export interface SwitchProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  description?: string;
}

export function Switch({
  label,
  checked,
  onChange,
  disabled = false,
  description,
}: SwitchProps) {
  const id = useId();
  const labelId = `${id}-label`;
  return (
    <div className="flex items-center justify-between gap-3 py-0.5">
      <label
        id={labelId}
        htmlFor={id}
        className={`text-[13px] text-[var(--text-primary)] ${
          disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
        }`}
      >
        <span>{label}</span>
        {description && (
          <span className="block text-xs text-[var(--text-muted)] mt-0.5">{description}</span>
        )}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex items-center h-5 w-9 shrink-0 rounded-full border transition-colors duration-[var(--dur-hover)] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
          checked
            ? 'bg-[var(--action-primary)] border-[var(--action-primary)]'
            : 'bg-[var(--bg-interactive)] border-[var(--border-control)]'
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-3.5 w-3.5 rounded-full bg-[var(--brand-white)] shadow transition-transform duration-[var(--dur-hover)] ${
            checked ? 'translate-x-[18px]' : 'translate-x-[2px]'
          }`}
        />
      </button>
    </div>
  );
}

export interface RadioOption<T extends string> {
  value: T;
  label: string;
  description?: string;
  disabled?: boolean;
}

export function RadioGroup<T extends string>({
  name,
  value,
  options,
  onChange,
}: {
  name: string;
  value: T;
  options: readonly RadioOption<T>[];
  onChange: (val: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={name} className="space-y-1.5">
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={opt.disabled}
            onClick={() => onChange(opt.value)}
            className={`w-full text-left flex items-start gap-2.5 p-2.5 rounded-[var(--radius-sm)] border transition-colors duration-[var(--dur-hover)] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
              selected
                ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                : 'bg-[var(--bg-canvas)]/60 border-[var(--border-subtle)] hover:border-[var(--border-default)] text-[var(--text-secondary)]'
            }`}
          >
            <span
              className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                selected ? 'border-[var(--brand-periwinkle)]' : 'border-[var(--border-control)]'
              }`}
            >
              {selected && <span className="w-2 h-2 rounded-full bg-[var(--brand-periwinkle)]" />}
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-medium text-[var(--text-primary)]">
                {opt.label}
              </span>
              {opt.description && (
                <span className="block text-xs text-[var(--text-muted)]">{opt.description}</span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  precision?: number;
  disabled?: boolean;
  onChange: (val: number) => void;
  onPointerDown?: () => void;
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  precision,
  disabled = false,
  onChange,
  onPointerDown,
}: SliderProps) {
  const id = useId();
  const dec = precision ?? (Number.isInteger(step) ? 0 : 1);
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <label htmlFor={id} className="font-medium text-[var(--text-secondary)]">
          {label}
        </label>
        <span className="font-mono tabular-nums text-[var(--text-primary)]">
          {value.toFixed(dec)}
          {unit}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onPointerDown={onPointerDown}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="studio-slider w-full"
      />
    </div>
  );
}
