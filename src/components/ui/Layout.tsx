import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

export function Panel({
  title,
  action,
  className = '',
  children,
}: {
  title?: string;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      className={`rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] ${className}`}
    >
      {(title || action) && (
        <header className="px-4 py-3 border-b border-[var(--divider-subtle)] flex items-center justify-between gap-2">
          {title && (
            <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">{title}</h3>
          )}
          {action}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Toolbar({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      role="toolbar"
      className={`flex items-center gap-1.5 px-3 py-1.5 bg-[var(--bg-chrome)] border-b border-[var(--divider-subtle)] ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * Hairline-separated inspector section combining Direction B's clean architectural
 * separation with optional progressive disclosure.
 */
export function InspectorSection({
  title,
  action,
  collapsible = false,
  defaultOpen = true,
  noBorder = false,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  collapsible?: boolean;
  defaultOpen?: boolean;
  noBorder?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section
      className={`${noBorder ? '' : 'pt-4 border-t border-[var(--divider-subtle)]'} space-y-3`}
    >
      <div className="flex items-center justify-between gap-2">
        {collapsible ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text-primary)] hover:text-[var(--text-accent)] rounded-[var(--radius-xs)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] transition-colors cursor-pointer"
          >
            {open ? (
              <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            )}
            <span>{title}</span>
          </button>
        ) : (
          <h4 className="text-[13px] font-semibold text-[var(--text-primary)] tracking-[-0.005em]">
            {title}
          </h4>
        )}
        {action}
      </div>
      {(!collapsible || open) && <div className="space-y-3">{children}</div>}
    </section>
  );
}

/**
 * Compact horizontal property alignment row (Direction C precision).
 */
export function PropertyRow({
  label,
  children,
  className = '',
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex items-center justify-between gap-3 min-h-[28px] ${className}`}>
      <span className="text-xs font-medium text-[var(--text-secondary)] shrink-0">{label}</span>
      <div className="flex items-center gap-2 min-w-0">{children}</div>
    </div>
  );
}

export function Accordion({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border border-[var(--border-subtle)] rounded-[var(--radius-md)] bg-[var(--bg-panel)]">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-2 flex items-center justify-between gap-2 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors duration-[var(--dur-hover)] cursor-pointer"
      >
        <span>{title}</span>
        <ChevronRight
          className={`w-4 h-4 text-[var(--text-muted)] transition-transform duration-[var(--dur-menu)] ${
            open ? 'rotate-90' : ''
          }`}
        />
      </button>
      {open && (
        <div className="px-3 pb-3 pt-1 border-t border-[var(--divider-subtle)] text-xs text-[var(--text-secondary)]">
          {children}
        </div>
      )}
    </div>
  );
}

export function Separator({
  orientation = 'horizontal',
  className = '',
}: {
  orientation?: 'horizontal' | 'vertical';
  className?: string;
}) {
  return orientation === 'vertical' ? (
    <div
      role="separator"
      aria-orientation="vertical"
      className={`w-px self-stretch bg-[var(--divider-subtle)] ${className}`}
    />
  ) : (
    <div
      role="separator"
      aria-orientation="horizontal"
      className={`h-px w-full bg-[var(--divider-subtle)] ${className}`}
    />
  );
}

export function SectionHeading({
  eyebrow,
  title,
  description,
  className = '',
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  className?: string;
}) {
  return (
    <div className={`space-y-2 ${className}`}>
      {eyebrow && (
        <p className="text-xs font-medium text-[var(--text-accent)] tracking-wide">{eyebrow}</p>
      )}
      <h2 className="text-2xl sm:text-3xl font-medium tracking-[-0.02em] text-[var(--text-primary)]">
        {title}
      </h2>
      {description && (
        <p className="text-sm sm:text-base text-[var(--text-secondary)] max-w-2xl leading-relaxed">
          {description}
        </p>
      )}
    </div>
  );
}
