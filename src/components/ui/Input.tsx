import React, { forwardRef, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';

interface FieldFrameProps {
  label?: string;
  hint?: string;
  error?: string;
  htmlFor?: string;
  children: React.ReactNode;
  className?: string;
}

function FieldFrame({ label, hint, error, htmlFor, children, className = '' }: FieldFrameProps) {
  if (!label && !hint && !error) return <>{children}</>;
  return (
    <div className={`space-y-1.5 ${className}`}>
      {label && (
        <label
          htmlFor={htmlFor}
          className="block text-xs font-medium text-[var(--text-secondary)]"
        >
          {label}
        </label>
      )}
      {children}
      {error ? (
        <p role="alert" className="text-xs text-[var(--status-error-text)]">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-[var(--text-muted)]">{hint}</p>
      ) : null}
    </div>
  );
}

const INPUT_BASE =
  'w-full h-8 px-2.5 text-[13px] rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] border transition-colors duration-[var(--dur-hover)] focus:outline-none disabled:opacity-45 disabled:cursor-not-allowed';

function borderForState(error?: string) {
  return error
    ? 'border-[var(--status-error)] focus:border-[var(--status-error)]'
    : 'border-[var(--border-subtle)] hover:border-[var(--border-default)] focus:border-[var(--border-focus)]';
}

export interface TextInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
}

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(function TextInput(
  { label, hint, error, id, className = '', ...rest },
  ref
) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  return (
    <FieldFrame label={label} hint={hint} error={error} htmlFor={inputId}>
      <input
        ref={ref}
        id={inputId}
        aria-invalid={Boolean(error) || undefined}
        className={`${INPUT_BASE} ${borderForState(error)} ${className}`}
        {...rest}
      />
    </FieldFrame>
  );
});

export interface NumberInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: string;
  hint?: string;
  error?: string;
  unit?: string;
}

export const NumberInput = forwardRef<HTMLInputElement, NumberInputProps>(function NumberInput(
  { label, hint, error, unit, id, className = '', ...rest },
  ref
) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  return (
    <FieldFrame label={label} hint={hint} error={error} htmlFor={inputId}>
      <div className="relative flex items-center">
        <input
          ref={ref}
          id={inputId}
          type="number"
          aria-invalid={Boolean(error) || undefined}
          className={`${INPUT_BASE} font-mono tabular-nums ${unit ? 'pr-8' : ''} ${borderForState(error)} ${className}`}
          {...rest}
        />
        {unit && (
          <span className="pointer-events-none absolute right-2.5 text-xs text-[var(--text-muted)]">
            {unit}
          </span>
        )}
      </div>
    </FieldFrame>
  );
});

export interface ScrubNumberFieldProps {
  label?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  precision?: number;
  disabled?: boolean;
  onChange: (next: number) => void;
  ariaLabel?: string;
  className?: string;
}

/**
 * Precision scrubbable numeric readout inspired by NLE instrument fields.
 * Supports horizontal pointer dragging to scrub and direct keyboard editing.
 */
export function ScrubNumberField({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  precision,
  disabled = false,
  onChange,
  ariaLabel,
  className = '',
}: ScrubNumberFieldProps) {
  const decimals = precision ?? (Number.isInteger(step) ? 0 : 1);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value.toFixed(decimals));
  const buttonRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const dragRef = useRef<{ startX: number; startVal: number; moved: boolean } | null>(null);

  useEffect(() => {
    if (!editing) setDraft(value.toFixed(decimals));
  }, [value, decimals, editing]);

  useLayoutEffect(() => {
    if (!editing && returnFocus.current) {
      buttonRef.current?.focus();
      returnFocus.current = false;
    }
  }, [editing]);

  const clampAndSnap = (n: number) => {
    const clamped = Math.max(min, Math.min(max, n));
    const snapped = Math.round(clamped / step) * step;
    return Math.max(min, Math.min(max, Number(snapped.toFixed(decimals))));
  };

  const commitDraft = () => {
    setEditing(false);
    const parsed = Number.parseFloat(draft);
    if (!Number.isNaN(parsed)) {
      onChange(clampAndSnap(parsed));
    } else {
      setDraft(value.toFixed(decimals));
    }
  };

  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled || editing) return;
    e.preventDefault();
    dragRef.current = { startX: e.clientX, startVal: value, moved: false };
    const onMove = (ev: PointerEvent) => {
      if (!dragRef.current) return;
      const dx = ev.clientX - dragRef.current.startX;
      if (Math.abs(dx) > 3) dragRef.current.moved = true;
      if (dragRef.current.moved) {
        const sensitivity = (max - min) / 160;
        const next = clampAndSnap(dragRef.current.startVal + dx * Math.max(step, sensitivity));
        onChange(next);
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const wasClick = dragRef.current && !dragRef.current.moved;
      dragRef.current = null;
      if (wasClick) setEditing(true);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div className={`inline-flex items-center gap-1.5 ${className}`}>
      {label && <span className="text-xs text-[var(--text-muted)]">{label}</span>}
      {editing ? (
        <input
          autoFocus
          type="number"
          min={min}
          max={max}
          step={step}
          aria-label={ariaLabel ?? label ?? 'Numeric value'}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitDraft}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'Escape') {
              e.preventDefault();
              returnFocus.current = true;
            }
            if (e.key === 'Enter') commitDraft();
            if (e.key === 'Escape') {
              setEditing(false);
              setDraft(value.toFixed(decimals));
            }
          }}
          className="h-7 w-[72px] px-2 rounded-[var(--radius-xs)] bg-[var(--bg-canvas)] border border-[var(--border-focus)] font-mono text-xs tabular-nums text-right text-[var(--text-primary)] focus:outline-none"
        />
      ) : (
        <button
          type="button"
          ref={buttonRef}
          disabled={disabled}
          onPointerDown={onPointerDown}
          onClick={(event) => {
            if (event.detail === 0) setEditing(true);
          }}
          aria-label={ariaLabel ?? label ?? 'Scrub or edit numeric value'}
          title="Drag horizontally to scrub, or click to type an exact value"
          className="h-7 min-w-[64px] px-2 rounded-[var(--radius-xs)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:border-[var(--border-default)] font-mono text-xs tabular-nums text-right text-[var(--text-accent)] cursor-ew-resize disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] transition-colors"
        >
          {value.toFixed(decimals)}
          {unit}
        </button>
      )}
    </div>
  );
}

export interface SearchInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  onClear?: () => void;
  error?: string;
}

export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(function SearchInput(
  { value, onClear, error, className = '', ...rest },
  ref
) {
  const hasValue = typeof value === 'string' ? value.length > 0 : Boolean(value);
  return (
    <div className="relative flex items-center">
      <Search className="pointer-events-none absolute left-2.5 w-3.5 h-3.5 text-[var(--text-muted)]" />
      <input
        ref={ref}
        type="search"
        value={value}
        aria-invalid={Boolean(error) || undefined}
        className={`${INPUT_BASE} pl-8 ${hasValue && onClear ? 'pr-7' : ''} ${borderForState(error)} ${className}`}
        {...rest}
      />
      {hasValue && onClear && (
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear search"
          className="absolute right-1.5 p-1 rounded-[var(--radius-xs)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
});

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  hint?: string;
  error?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, hint, error, id, className = '', children, ...rest },
  ref
) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  return (
    <FieldFrame label={label} hint={hint} error={error} htmlFor={selectId}>
      <div className="relative">
        <select
          ref={ref}
          id={selectId}
          aria-invalid={Boolean(error) || undefined}
          className={`${INPUT_BASE} appearance-none pr-8 cursor-pointer ${borderForState(error)} ${className}`}
          {...rest}
        >
          {children}
        </select>
        <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--text-muted)]" />
      </div>
    </FieldFrame>
  );
});
