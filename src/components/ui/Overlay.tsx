import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  closeLabel?: string;
  maxWidthClass?: string;
  mobileSheet?: boolean;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

let openDialogCount = 0;
let savedBodyOverflow: string | null = null;

export function useDialogFocus(
  open: boolean,
  onClose: () => void,
  dialogRef: React.RefObject<HTMLDivElement | null>,
  closeRef: React.RefObject<HTMLButtonElement | null>
) {
  const onCloseRef = useRef(onClose);
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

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
        onCloseRef.current();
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
  }, [open, dialogRef, closeRef]);

}

export function Dialog({
  open,
  onClose,
  title,
  description,
  closeLabel,
  maxWidthClass = 'max-w-lg',
  mobileSheet = false,
  footer,
  children,
}: DialogProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();

  useDialogFocus(open, onClose, dialogRef, closeRef);

  if (!open) return null;

  return (
    <div
      className={`fixed inset-0 z-50 flex justify-center bg-black/75 backdrop-blur-xs ${mobileSheet ? 'items-end sm:items-center sm:p-4' : 'items-center p-4'}`}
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
        className={`w-full ${maxWidthClass} flex flex-col bg-[var(--bg-panel)] border border-[var(--border-subtle)] overflow-hidden motion-safe:transition-opacity duration-[var(--dur-dialog)] ${mobileSheet ? 'max-h-[calc(100dvh-1rem)] rounded-t-[var(--radius-lg)] sm:max-h-[calc(100dvh-2rem)] sm:rounded-[var(--radius-lg)]' : 'max-h-[calc(100vh-2rem)] rounded-[var(--radius-lg)]'}`}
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
            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-interactive)] cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className={`p-5 overflow-y-auto min-h-0 flex-1 ${mobileSheet ? 'overscroll-contain max-sm:pb-[max(1.25rem,env(safe-area-inset-bottom))]' : ''}`}>{children}</div>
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
  icon?: React.ReactNode;
  description?: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

function MenuSurface({
  items,
  onClose,
  label,
  maxHeight,
}: {
  items: readonly MenuItem[];
  onClose: () => void;
  label?: string;
  maxHeight?: number;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const itemId = useId();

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
      aria-label={label}
      onKeyDown={handleKeyDown}
      style={{ boxShadow: 'var(--shadow-menu)', maxHeight }}
      className={`max-w-[calc(100vw-2rem)] max-h-[min(65dvh,26rem)] overflow-y-auto overscroll-contain rounded-[var(--radius-md)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] ${label ? 'w-80 p-1.5' : 'w-max min-w-44 p-1'}`}
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="menuitem"
          aria-labelledby={`${itemId}-${item.id}`}
          aria-describedby={item.description ? `${itemId}-${item.id}-description` : undefined}
          disabled={item.disabled}
          onClick={() => {
            onClose();
            item.onSelect();
          }}
          className={`w-full rounded-md px-2.5 text-left text-[13px] flex items-center justify-between gap-4 motion-safe:transition-colors duration-[var(--dur-menu)] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus:outline-none focus-visible:bg-[var(--bg-interactive)] focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--border-focus)] ${label ? 'min-h-11 py-2.5' : 'min-h-9 py-1.5'} ${
            item.danger
              ? 'text-[var(--status-error-text)] hover:bg-[var(--status-error)]/15'
              : 'text-[var(--text-primary)] hover:bg-[var(--bg-interactive)]'
          }`}
        >
          <span className="flex min-w-0 items-start gap-2.5">
            {item.icon && <span aria-hidden="true" className="mt-0.5 flex size-4 shrink-0 items-center justify-center text-[var(--text-secondary)]">{item.icon}</span>}
            <span className="min-w-0 break-words">
              <span id={`${itemId}-${item.id}`} className={label ? 'block font-medium' : undefined}>{item.label}</span>
              {item.description && (
                <span id={`${itemId}-${item.id}-description`} className="mt-0.5 block text-xs leading-snug text-[var(--text-secondary)]">{item.description}</span>
              )}
            </span>
          </span>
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
  label,
  placement = 'auto',
}: {
  trigger: (props: { open: boolean; toggle: () => void }) => React.ReactNode;
  items: readonly MenuItem[];
  label?: string;
  placement?: 'auto' | 'above';
}) {
  const [open, setOpen] = useState(false);
  const [alignLeft, setAlignLeft] = useState(false);
  const [openAbove, setOpenAbove] = useState(false);
  const [maxHeight, setMaxHeight] = useState<number>();
  const rootRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const closeAndRestoreFocus = () => {
    setOpen(false);
    const target =
      returnFocusRef.current ??
      rootRef.current?.querySelector<HTMLElement>('button, [tabindex]:not([tabindex="-1"])') ??
      null;
    if (target && target.isConnected) {
      target.focus({ preventScroll: true });
    }
  };

  useLayoutEffect(() => {
    if (!open || !rootRef.current) return;
    const position = () => {
      if (!rootRef.current) return;
      const rect = rootRef.current.getBoundingClientRect();
      setAlignLeft(rect.right < 220 && window.innerWidth - rect.left > rect.right);
      setOpenAbove(placement === 'above' || (window.innerHeight - rect.bottom < 220 && rect.top > 220));
      if (placement === 'above') {
        setMaxHeight(Math.min(Math.floor(window.innerHeight * 0.65), Math.max(0, rect.top - 12)));
      }
    };
    position();
    if (placement === 'above') {
      window.addEventListener('resize', position);
      return () => window.removeEventListener('resize', position);
    }
  }, [open, placement]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current?.contains(e.target as Node)) return;
      setOpen(false);
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) {
          returnFocusRef.current?.focus({ preventScroll: true });
        }
      });
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeAndRestoreFocus();
      }
    };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative inline-block">
      {trigger({
        open,
        toggle: () => {
          if (!open) {
            const focused = document.activeElement;
            returnFocusRef.current = focused instanceof HTMLElement && rootRef.current?.contains(focused)
              ? focused
              : rootRef.current?.querySelector('button') ?? null;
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
          <MenuSurface items={items} onClose={closeAndRestoreFocus} label={label} maxHeight={maxHeight} />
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
