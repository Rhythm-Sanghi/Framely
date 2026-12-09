import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  closeLabel?: string;
  maxWidthClass?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

let openDialogCount = 0;
let savedBodyOverflow: string | null = null;

export function Dialog({
  open,
  onClose,
  title,
  description,
  closeLabel,
  maxWidthClass = 'max-w-lg',
  footer,
  children,
}: DialogProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    if (!open) return;
    if (openDialogCount === 0) {
      savedBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    openDialogCount += 1;

    const prevFocus = document.activeElement as HTMLElement | null;
    const autoFocusTarget = dialogRef.current?.querySelector<HTMLElement>('[data-autofocus]');
    (autoFocusTarget ?? closeRef.current)?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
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
        if (focusable.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!dialogRef.current.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
          return;
        }
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      openDialogCount = Math.max(0, openDialogCount - 1);
      if (openDialogCount === 0) {
        document.body.style.overflow = savedBodyOverflow ?? '';
        savedBodyOverflow = null;
      }
      if (prevFocus && typeof prevFocus.focus === 'function' && prevFocus.isConnected) {
        prevFocus.focus();
      }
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
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        onClick={(e) => e.stopPropagation()}
        style={{ boxShadow: 'var(--shadow-dialog)' }}
        className={`w-full ${maxWidthClass} max-h-[calc(100vh-2rem)] flex flex-col rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] overflow-hidden transition-opacity duration-[var(--dur-dialog)]`}
      >
        <div className="px-5 py-4 border-b border-[var(--divider-subtle)] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 id={titleId} className="text-sm font-medium text-[var(--text-primary)]">
              {title}
            </h2>
            {description && (
              <p id={descId} className="text-xs text-[var(--text-secondary)] mt-0.5">
                {description}
              </p>
            )}
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={closeLabel ?? `Close ${title}`}
            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-interactive)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto min-h-0 flex-1">{children}</div>
        {footer && (
          <div className="px-5 py-3 border-t border-[var(--divider-subtle)] bg-[var(--bg-elevated)] flex items-center justify-end gap-2 shrink-0">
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
  const [placeBelow, setPlaceBelow] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const tooltipId = useId();

  useLayoutEffect(() => {
    if (!visible || !wrapRef.current) return;
    const rect = wrapRef.current.getBoundingClientRect();
    setPlaceBelow(rect.top < 48);
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setVisible(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible]);

  return (
    <span
      ref={wrapRef}
      className="relative inline-flex"
      aria-describedby={visible ? tooltipId : undefined}
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
      onFocus={() => setVisible(true)}
      onBlur={() => setVisible(false)}
    >
      {children}
      {visible && (
        <span
          id={tooltipId}
          role="tooltip"
          style={{ boxShadow: 'var(--shadow-menu)' }}
          className={`pointer-events-none absolute left-1/2 -translate-x-1/2 z-40 px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] whitespace-nowrap inline-flex items-center gap-2 ${
            placeBelow ? 'top-full mt-1.5' : 'bottom-full mb-1.5'
          }`}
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
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const enabled = menuRef.current?.querySelectorAll<HTMLButtonElement>(
      '[role="menuitem"]:not([disabled])'
    );
    enabled?.[0]?.focus();
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const menu = menuRef.current;
    if (!menu) return;
    const enabled = Array.from(
      menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])')
    );
    if (enabled.length === 0) return;
    const idx = enabled.indexOf(document.activeElement as HTMLButtonElement);

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      enabled[(idx + 1 + enabled.length) % enabled.length].focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      enabled[(idx - 1 + enabled.length) % enabled.length].focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      enabled[0].focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      enabled[enabled.length - 1].focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === 'Tab') {
      onClose();
    }
  };

  return (
    <div
      ref={menuRef}
      role="menu"
      onKeyDown={handleKeyDown}
      style={{ boxShadow: 'var(--shadow-menu)' }}
      className="min-w-44 max-h-[calc(100vh-2rem)] overflow-y-auto py-1 rounded-[var(--radius-md)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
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
          className={`w-full px-3 py-1.5 text-left text-[13px] flex items-center justify-between gap-4 transition-colors duration-[var(--dur-menu)] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus:outline-none focus-visible:bg-[var(--bg-interactive)] ${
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
  const [alignLeft, setAlignLeft] = useState(false);
  const [openAbove, setOpenAbove] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const closeAndRestoreFocus = () => {
    setOpen(false);
    const target =
      returnFocusRef.current ??
      rootRef.current?.querySelector<HTMLElement>('button, [tabindex]:not([tabindex="-1"])') ??
      null;
    if (target && target.isConnected) {
      requestAnimationFrame(() => target.focus());
    }
  };

  useLayoutEffect(() => {
    if (!open || !rootRef.current) return;
    const rect = rootRef.current.getBoundingClientRect();
    setAlignLeft(rect.right < 190);
    setOpenAbove(window.innerHeight - rect.bottom < 220 && rect.top > 220);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeAndRestoreFocus();
      }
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
      {trigger({
        open,
        toggle: () => {
          if (!open) {
            returnFocusRef.current = document.activeElement as HTMLElement | null;
          }
          setOpen((v) => !v);
        },
      })}
      {open && (
        <div
          className={`absolute z-40 ${alignLeft ? 'left-0' : 'right-0'} ${
            openAbove ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
          }`}
        >
          <MenuSurface items={items} onClose={closeAndRestoreFocus} />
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
  const [clampedPos, setClampedPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const floatingRef = useRef<HTMLDivElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);

  const closeMenu = () => {
    setPos(null);
    const prev = prevFocusRef.current;
    if (prev && prev.isConnected) {
      requestAnimationFrame(() => prev.focus());
    }
  };

  useLayoutEffect(() => {
    if (!pos) return;
    const rect = floatingRef.current?.getBoundingClientRect();
    const w = rect?.width ?? 196;
    const h = rect?.height ?? Math.min(320, items.length * 34 + 12);
    setClampedPos({
      x: Math.max(8, Math.min(pos.x, window.innerWidth - w - 8)),
      y: Math.max(8, Math.min(pos.y, window.innerHeight - h - 8)),
    });
  }, [pos, items.length]);

  useEffect(() => {
    if (!pos) return;
    const onDown = (e: MouseEvent) => {
      if (!floatingRef.current?.contains(e.target as Node)) setPos(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeMenu();
      }
    };
    const onScroll = () => setPos(null);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [pos]);

  return (
    <div
      onContextMenu={(e) => {
        e.preventDefault();
        prevFocusRef.current = document.activeElement as HTMLElement | null;
        setPos({ x: e.clientX, y: e.clientY });
      }}
    >
      {children}
      {pos && (
        <div
          ref={floatingRef}
          className="fixed z-50"
          style={{ left: clampedPos.x, top: clampedPos.y }}
        >
          <MenuSurface items={items} onClose={closeMenu} />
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
  const [alignRight, setAlignRight] = useState(false);
  const [openAbove, setOpenAbove] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerElRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (!open || !rootRef.current) return;
    const rect = rootRef.current.getBoundingClientRect();
    setAlignRight(window.innerWidth - rect.left < 260 && rect.right > 260);
    setOpenAbove(window.innerHeight - rect.bottom < 220 && rect.top > 220);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        const target = triggerElRef.current;
        if (target && target.isConnected) requestAnimationFrame(() => target.focus());
      }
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
      {trigger({
        open,
        toggle: () => {
          if (!open) triggerElRef.current = document.activeElement as HTMLElement | null;
          setOpen((v) => !v);
        },
      })}
      {open && (
        <div
          style={{ boxShadow: 'var(--shadow-menu)' }}
          className={`absolute z-40 p-3 rounded-[var(--radius-lg)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] min-w-60 max-h-[calc(100vh-2rem)] overflow-y-auto ${
            alignRight ? 'right-0' : 'left-0'
          } ${openAbove ? 'bottom-full mb-1.5' : 'top-full mt-1.5'}`}
        >
          {content}
        </div>
      )}
    </div>
  );
}
