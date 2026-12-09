import React, { forwardRef } from 'react';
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
  'w-full h-8 px-2.5 text-[13px] rounded-[var(--radius-md)] bg-[var(--bg-panel)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] border transition-colors duration-[var(--dur-hover)] focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed';

function borderForState(error?: string) {
  return error
    ? 'border-[var(--status-error)] focus:border-[var(--status-error)]'
    : 'border-[var(--border-control)] hover:border-[var(--border-default)] focus:border-[var(--border-focus)]';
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
  return (
    <FieldFrame label={label} hint={hint} error={error} htmlFor={id}>
      <input
        ref={ref}
        id={id}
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
  return (
    <FieldFrame label={label} hint={hint} error={error} htmlFor={id}>
      <div className="relative flex items-center">
        <input
          ref={ref}
          id={id}
          type="number"
          aria-invalid={Boolean(error) || undefined}
          className={`${INPUT_BASE} tabular-nums ${unit ? 'pr-8' : ''} ${borderForState(error)} ${className}`}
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
      <Search className="pointer-events-none absolute left-2.5 w-4 h-4 text-[var(--text-muted)]" />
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
  return (
    <FieldFrame label={label} hint={hint} error={error} htmlFor={id}>
      <div className="relative">
        <select
          ref={ref}
          id={id}
          aria-invalid={Boolean(error) || undefined}
          className={`${INPUT_BASE} appearance-none pr-8 cursor-pointer ${borderForState(error)} ${className}`}
          {...rest}
        >
          {children}
        </select>
        <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)]" />
      </div>
    </FieldFrame>
  );
});
