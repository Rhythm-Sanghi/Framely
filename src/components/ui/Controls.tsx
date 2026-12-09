import { useId } from 'react';
import { Check } from 'lucide-react';

export interface CheckboxProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  error?: string;
  description?: string;
}

export function Checkbox({
  label,
  checked,
  onChange,
  disabled = false,
  error,
  description,
}: CheckboxProps) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label
        htmlFor={id}
        className={`inline-flex items-start gap-2.5 select-none ${
          disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
        }`}
      >
        <button
          id={id}
          type="button"
          role="checkbox"
          aria-checked={checked}
          disabled={disabled}
          onClick={() => onChange(!checked)}
          className={`mt-0.5 w-4 h-4 rounded-[var(--radius-xs)] border flex items-center justify-center shrink-0 transition-colors duration-[var(--dur-press)] ${
            checked
              ? 'bg-[var(--action-primary)] border-[var(--action-primary)] text-[var(--brand-white)]'
              : error
                ? 'bg-[var(--bg-panel)] border-[var(--status-error)]'
                : 'bg-[var(--bg-panel)] border-[var(--border-control)] hover:border-[var(--text-secondary)]'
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
  return (
    <div className="flex items-center justify-between gap-3">
      <label
        htmlFor={id}
        className={`text-[13px] text-[var(--text-primary)] ${
          disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
        }`}
      >
        <span>{label}</span>
        {description && (
          <span className="block text-xs text-[var(--text-muted)]">{description}</span>
        )}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border transition-colors duration-[var(--dur-hover)] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
          checked
            ? 'bg-[var(--action-primary)] border-[var(--action-primary)]'
            : 'bg-[var(--bg-interactive)] border-[var(--border-control)]'
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-[var(--brand-white)] shadow transition-transform duration-[var(--dur-hover)] ${
            checked ? 'translate-x-4' : 'translate-x-0.5'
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
    <div role="radiogroup" aria-label={name} className="space-y-2">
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
            className={`w-full text-left flex items-start gap-2.5 p-2.5 rounded-[var(--radius-md)] border transition-colors duration-[var(--dur-hover)] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
              selected
                ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] hover:border-[var(--border-default)] text-[var(--text-secondary)]'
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
  disabled?: boolean;
  onChange: (val: number) => void;
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  disabled = false,
  onChange,
}: SliderProps) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <label htmlFor={id} className="font-medium text-[var(--text-secondary)]">
          {label}
        </label>
        <span className="font-mono tabular-nums text-[var(--text-primary)]">
          {value}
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
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="studio-slider w-full"
      />
    </div>
  );
}
