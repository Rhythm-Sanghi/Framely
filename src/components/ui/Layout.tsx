import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';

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
      className={`rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--divider-subtle)] ${className}`}
    >
      {(title || action) && (
        <header className="px-4 py-3 border-b border-[var(--divider-subtle)] flex items-center justify-between gap-2">
          {title && (
            <h3 className="text-[13px] font-medium text-[var(--text-primary)]">{title}</h3>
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
      className={`flex items-center gap-1.5 px-3 py-1.5 bg-[var(--bg-panel)] border-b border-[var(--divider-subtle)] ${className}`}
    >
      {children}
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
    <div className="border border-[var(--divider-subtle)] rounded-[var(--radius-md)] bg-[var(--bg-panel)]">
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

export function Separator({ orientation = 'horizontal', className = '' }: { orientation?: 'horizontal' | 'vertical'; className?: string }) {
  return orientation === 'vertical' ? (
    <div role="separator" aria-orientation="vertical" className={`w-px self-stretch bg-[var(--divider-subtle)] ${className}`} />
  ) : (
    <div role="separator" aria-orientation="horizontal" className={`h-px w-full bg-[var(--divider-subtle)] ${className}`} />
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
