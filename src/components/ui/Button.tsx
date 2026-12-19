import React, { forwardRef } from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'subtle' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  selected?: boolean;
  iconLeft?: React.ReactNode;
  iconRight?: React.ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] active:bg-[var(--action-primary-pressed)] text-[var(--text-on-brand)] border border-transparent',
  secondary:
    'bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-active)] text-[var(--text-primary)] border border-[var(--border-default)]',
  subtle:
    'bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)] active:bg-[var(--bg-interactive)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)]',
  ghost:
    'bg-transparent hover:bg-[var(--bg-interactive)] active:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent',
  danger:
    'bg-[var(--status-recording)] hover:bg-[#9F1239] active:bg-[#881337] text-[var(--brand-white)] border border-transparent',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-7 px-2.5 text-xs gap-1.5 rounded-[var(--radius-sm)]',
  md: 'h-8 px-3 text-[13px] gap-2 rounded-[var(--radius-sm)]',
  lg: 'h-10 px-4 text-sm gap-2 rounded-[var(--radius-md)]',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    loading = false,
    selected = false,
    iconLeft,
    iconRight,
    disabled,
    className = '',
    children,
    type = 'button',
    ...rest
  },
  ref
) {
  const isDisabled = disabled || loading;
  const selectedClasses = selected
    ? 'ring-1 ring-[var(--border-focus)] bg-[var(--bg-selected)] text-[var(--text-primary)] border-[var(--brand-periwinkle)]'
    : '';

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      aria-pressed={selected || undefined}
      className={`inline-flex items-center justify-center font-medium select-none whitespace-nowrap transition-[background-color,border-color,color,transform] duration-[var(--dur-hover)] ease-[var(--ease-standard)] active:scale-[0.985] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:active:scale-100 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${selectedClasses} ${className}`}
      {...rest}
    >
      {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : iconLeft}
      {children}
      {!loading && iconRight}
    </button>
  );
});

export interface IconButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  'aria-label': string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  selected?: boolean;
}

const ICON_SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'w-7 h-7 rounded-[var(--radius-sm)]',
  md: 'w-8 h-8 rounded-[var(--radius-sm)]',
  lg: 'w-10 h-10 rounded-[var(--radius-md)]',
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  {
    variant = 'ghost',
    size = 'md',
    loading = false,
    selected = false,
    disabled,
    className = '',
    title,
    children,
    type = 'button',
    ...rest
  },
  ref
) {
  const isDisabled = disabled || loading;
  const selectedClasses = selected
    ? 'bg-[var(--bg-selected)] text-[var(--text-primary)] border-[var(--brand-periwinkle)]'
    : '';

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      title={title ?? rest['aria-label']}
      aria-busy={loading || undefined}
      aria-pressed={selected || undefined}
      className={`inline-flex items-center justify-center shrink-0 transition-[background-color,border-color,color] duration-[var(--dur-hover)] ease-[var(--ease-standard)] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${ICON_SIZE_CLASSES[size]} ${selectedClasses} ${className}`}
      {...rest}
    >
      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : children}
    </button>
  );
});

export interface ToolbarButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: React.ReactNode;
  shortcut?: string;
  active?: boolean;
  tone?: 'default' | 'accent' | 'danger';
  loading?: boolean;
}

export const ToolbarButton = forwardRef<HTMLButtonElement, ToolbarButtonProps>(function ToolbarButton(
  {
    icon,
    shortcut,
    active = false,
    tone = 'default',
    loading = false,
    disabled,
    className = '',
    children,
    type = 'button',
    ...rest
  },
  ref
) {
  const isDisabled = disabled || loading;
  const toneClass = active
    ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
    : tone === 'accent'
      ? 'bg-[var(--action-primary)]/14 hover:bg-[var(--action-primary)]/24 border-transparent hover:border-[var(--action-primary)]/35 text-[var(--text-accent)] hover:text-[var(--text-primary)]'
      : tone === 'danger'
        ? 'bg-transparent hover:bg-[var(--status-error)]/16 border-transparent hover:border-[var(--status-error)]/35 text-[var(--status-error-text)]'
        : 'bg-transparent hover:bg-[var(--bg-elevated)] border-transparent hover:border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]';

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-pressed={active || undefined}
      aria-busy={loading || undefined}
      aria-keyshortcuts={shortcut}
      className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[var(--radius-sm)] border text-xs font-medium whitespace-nowrap select-none transition-colors duration-[var(--dur-hover)] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${toneClass} ${className}`}
      {...rest}
    >
      {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : icon}
      {children !== undefined && children !== null && <span>{children}</span>}
      {shortcut && (
        <kbd aria-hidden="true" className="hidden xl:inline-block ml-0.5 px-1 py-px rounded-[3px] bg-[var(--bg-canvas)]/70 border border-[var(--border-subtle)] text-[10px] font-mono leading-tight text-[var(--text-muted)]">
          {shortcut}
        </kbd>
      )}
    </button>
  );
});
