import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  maxWidthClass?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  maxWidthClass = 'max-w-lg',
  footer,
  children,
}: DialogProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      prevFocus?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        style={{ boxShadow: 'var(--shadow-dialog)' }}
        className={`w-full ${maxWidthClass} rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] overflow-hidden transition-opacity duration-[var(--dur-dialog)]`}
      >
        <div className="px-5 py-4 border-b border-[var(--divider-subtle)] flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-medium text-[var(--text-primary)]">{title}</h2>
            {description && (
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">{description}</p>
            )}
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="p-1 rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-interactive)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5">{children}</div>
        {footer && (
          <div className="px-5 py-3 border-t border-[var(--divider-subtle)] bg-[var(--bg-elevated)] flex items-center justify-end gap-2">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function Tooltip({
  content,
  shortcut,
  children,
}: {
  content: string;
  shortcut?: string;
  children: React.ReactNode;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <span
      className="relative inline-flex"
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
      onFocus={() => setVisible(true)}
      onBlur={() => setVisible(false)}
    >
      {children}
      {visible && (
        <span
          role="tooltip"
          style={{ boxShadow: 'var(--shadow-menu)' }}
          className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 z-40 px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] whitespace-nowrap inline-flex items-center gap-2"
        >
          <span>{content}</span>
          {shortcut && (
            <kbd className="px-1 py-0.5 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] font-mono text-[11px] text-[var(--text-secondary)]">
              {shortcut}
            </kbd>
          )}
        </span>
      )}
    </span>
  );
}

export interface MenuItem {
  id: string;
  label: string;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

function MenuSurface({
  items,
  onClose,
}: {
  items: readonly MenuItem[];
  onClose: () => void;
}) {
  return (
    <div
      role="menu"
      style={{ boxShadow: 'var(--shadow-menu)' }}
      className="min-w-44 py-1 rounded-[var(--radius-md)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="menuitem"
          disabled={item.disabled}
          onClick={() => {
            item.onSelect();
            onClose();
          }}
          className={`w-full px-3 py-1.5 text-left text-[13px] flex items-center justify-between gap-4 transition-colors duration-[var(--dur-menu)] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
            item.danger
              ? 'text-[var(--status-error-text)] hover:bg-[var(--status-error)]/15'
              : 'text-[var(--text-primary)] hover:bg-[var(--bg-interactive)]'
          }`}
        >
          <span>{item.label}</span>
          {item.shortcut && (
            <kbd className="font-mono text-xs text-[var(--text-muted)]">{item.shortcut}</kbd>
          )}
        </button>
      ))}
    </div>
  );
}

export function DropdownMenu({
  trigger,
  items,
}: {
  trigger: (props: { open: boolean; toggle: () => void }) => React.ReactNode;
  items: readonly MenuItem[];
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative inline-block">
      {trigger({ open, toggle: () => setOpen((v) => !v) })}
      {open && (
        <div className="absolute right-0 mt-1.5 z-40">
          <MenuSurface items={items} onClose={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}

export function ContextMenu({
  items,
  children,
}: {
  items: readonly MenuItem[];
  children: React.ReactNode;
}) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    window.addEventListener('click', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', close);
    };
  }, [pos]);

  return (
    <div
      onContextMenu={(e) => {
        e.preventDefault();
        setPos({ x: e.clientX, y: e.clientY });
      }}
    >
      {children}
      {pos && (
        <div className="fixed z-50" style={{ left: pos.x, top: pos.y }}>
          <MenuSurface items={items} onClose={() => setPos(null)} />
        </div>
      )}
    </div>
  );
}

export function Popover({
  trigger,
  content,
}: {
  trigger: (props: { open: boolean; toggle: () => void }) => React.ReactNode;
  content: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative inline-block">
      {trigger({ open, toggle: () => setOpen((v) => !v) })}
      {open && (
        <div
          style={{ boxShadow: 'var(--shadow-menu)' }}
          className="absolute left-0 mt-1.5 z-40 p-3 rounded-[var(--radius-lg)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] min-w-60"
        >
          {content}
        </div>
      )}
    </div>
  );
}
