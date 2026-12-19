import '../../styles/slider.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  X,
  PictureInPicture2,
  GripHorizontal,
  FlipHorizontal2,
} from 'lucide-react';

interface TeleprompterProps {
  open: boolean;
  onClose: () => void;
}

const SCRIPT_STORAGE_KEY = 'framely_teleprompter_script';
const DEFAULT_SCRIPT = `Welcome to Framely!\n\n• Today I'll show you how we deploy to the edge in one click.\n• Watch the dashboard metrics update live.\n• Notice how smooth spring zooms keep focus on every button click.`;

function readSavedScript(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(SCRIPT_STORAGE_KEY);
      if (saved !== null) return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  return DEFAULT_SCRIPT;
}

export function TeleprompterWindow({ open, onClose }: TeleprompterProps) {
  const [script, setScriptState] = useState<string>(readSavedScript);
  const [wpm, setWpm] = useState(130);
  const [fontSize, setFontSize] = useState(20);
  const [opacity, setOpacity] = useState(0.92);
  const [mirrorHorizontal, setMirrorHorizontal] = useState(false);
  const [isScrolling, setIsScrolling] = useState(false);
  const [isPipActive, setIsPipActive] = useState(false);
  const [pos, setPos] = useState(() => ({
    x: typeof window !== 'undefined' && window.innerWidth < 460 ? 8 : 24,
    y: 64,
  }));

  const panelRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const pipWindowRef = useRef<Window | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  const setScript = (next: string) => {
    setScriptState(next);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(SCRIPT_STORAGE_KEY, next);
      }
    } catch {
      // Ignore quota errors
    }
  };

  const supportsDocPip =
    typeof window !== 'undefined' && 'documentPictureInPicture' in window;

  const clampPos = useCallback((candidate: { x: number; y: number }) => {
    if (typeof window === 'undefined') return candidate;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect = panelRef.current?.getBoundingClientRect();
    const width = rect?.width ?? Math.min(384, vw - 16);
    const height = rect?.height ?? Math.min(360, vh - 140);
    // Keep top >= 56px and bottom clear of essential recording controls / safe area
    const minY = 56;
    const maxY = Math.max(minY, vh - height - 76);
    const maxX = Math.max(8, vw - width - 8);
    return {
      x: Math.max(8, Math.min(candidate.x, maxX)),
      y: Math.max(minY, Math.min(candidate.y, maxY)),
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    setPos((prev) => clampPos(prev));
    const onResize = () => setPos((prev) => clampPos(prev));
    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
    };
  }, [open, clampPos]);

  // Escape dismissal when focus is outside textarea or anywhere in overlay
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (isPipActive) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) return;
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setWpm((prev) => Math.min(240, prev + 10));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setWpm((prev) => Math.max(60, prev - 10));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, isPipActive, onClose]);

  // Auto-scroll loop for in-app overlay
  useEffect(() => {
    if (!open || !isScrolling || isPipActive) return;
    let rafId = 0;
    let lastNow = performance.now();

    const step = (now: number) => {
      const dtSec = (now - lastNow) / 1000;
      lastNow = now;
      const el = scrollContainerRef.current;
      if (el) {
        const pxPerSec = (wpm / 60) * (fontSize * 0.85);
        el.scrollTop += pxPerSec * dtSec;
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [open, isScrolling, isPipActive, wpm, fontSize]);

  // Clean up drag listeners & Document PiP window on close/unmount
  useEffect(() => {
    if (!open && pipWindowRef.current) {
      pipWindowRef.current.close();
      pipWindowRef.current = null;
      setIsPipActive(false);
    }
    if (!open) {
      setIsScrolling(false);
    }
    return () => {
      dragCleanupRef.current?.();
    };
  }, [open]);

  const handleOpenDocPip = async () => {
    const docPip = (
      window as unknown as {
        documentPictureInPicture?: {
          requestWindow: (opts: { width: number; height: number }) => Promise<Window>;
        };
      }
    ).documentPictureInPicture;

    if (!docPip) return;

    try {
      const pipWin = await docPip.requestWindow({ width: 440, height: 260 });
      pipWindowRef.current = pipWin;
      setIsPipActive(true);

      const doc = pipWin.document;
      doc.body.style.margin = '0';
      doc.body.style.background = '#09090b';
      doc.body.style.color = '#f4f4f5';
      doc.body.style.fontFamily = '-apple-system, BlinkMacSystemFont, Inter, sans-serif';
      doc.body.style.display = 'flex';
      doc.body.style.flexDirection = 'column';
      doc.body.style.height = '100vh';

      const bar = doc.createElement('div');
      bar.style.cssText =
        'display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#18181b;border-bottom:1px solid #27272a;font-size:12px;';

      const toggleBtn = doc.createElement('button');
      let scrolling = true;
      toggleBtn.textContent = 'Pause (Space)';
      toggleBtn.style.cssText =
        'background:#596fc9;color:#fff;border:0;border-radius:6px;padding:4px 10px;font-weight:600;cursor:pointer;';
      const speedLabel = doc.createElement('span');
      speedLabel.textContent = `${wpm} WPM`;
      speedLabel.style.color = '#a1a1aa';

      bar.appendChild(toggleBtn);
      bar.appendChild(speedLabel);
      doc.body.appendChild(bar);

      const content = doc.createElement('div');
      content.style.cssText = `flex:1;overflow-y:auto;padding:18px 20px;font-size:${fontSize}px;line-height:1.55;white-space:pre-wrap;${mirrorHorizontal ? 'transform:scaleX(-1);' : ''}`;
      content.textContent = script;
      doc.body.appendChild(content);

      const updateBtn = () => {
        toggleBtn.textContent = scrolling ? 'Pause (Space)' : 'Play (Space)';
      };
      toggleBtn.onclick = () => {
        scrolling = !scrolling;
        updateBtn();
      };
      pipWin.addEventListener('keydown', (e) => {
        if (e.code === 'Space') {
          e.preventDefault();
          scrolling = !scrolling;
          updateBtn();
        }
      });

      let last = performance.now();
      let raf = 0;
      const tick = (now: number) => {
        const dt = (now - last) / 1000;
        last = now;
        if (scrolling) {
          content.scrollTop += (wpm / 60) * (fontSize * 0.85) * dt;
        }
        if (!pipWin.closed) raf = pipWin.requestAnimationFrame(tick);
      };
      raf = pipWin.requestAnimationFrame(tick);

      pipWin.addEventListener('pagehide', () => {
        pipWin.cancelAnimationFrame(raf);
        pipWindowRef.current = null;
        setIsPipActive(false);
      });
    } catch {
      setIsPipActive(false);
    }
  };

  if (!open) return null;

  const startDrag = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement)?.closest('button')) return;
    dragCleanupRef.current?.();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { ...pos };
    const onMove = (ev: PointerEvent) => {
      setPos(
        clampPos({
          x: orig.x + (ev.clientX - startX),
          y: orig.y + (ev.clientY - startY),
        })
      );
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      dragCleanupRef.current = null;
    };
    dragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  };

  return (
    <div
      ref={panelRef}
      role="region"
      aria-label="Teleprompter"
      data-testid="teleprompter-window"
      style={{ left: `${pos.x}px`, top: `${pos.y}px`, opacity }}
      className="fixed z-40 w-[min(24rem,calc(100vw-16px))] max-h-[calc(100dvh-140px)] flex flex-col rounded-[var(--radius-lg)] bg-[#18181B]/95 border border-[var(--border-subtle)] shadow-[var(--shadow-dialog)] overflow-hidden pb-[env(safe-area-inset-bottom)]"
    >
      {/* Drag Header */}
      <div
        onPointerDown={startDrag}
        className="px-3 py-2 border-b border-[var(--divider-subtle)] bg-[var(--bg-chrome)]/85 flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing touch-none shrink-0"
      >
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)] min-w-0">
          <GripHorizontal className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
          <span className="truncate">Teleprompter</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            aria-label="Mirror teleprompter horizontally"
            aria-pressed={mirrorHorizontal}
            onClick={() => setMirrorHorizontal((v) => !v)}
            className={`min-h-8 px-2 py-1 rounded-[var(--radius-xs)] border text-[11px] inline-flex items-center gap-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
              mirrorHorizontal
                ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
            title="Mirror text horizontally for beam-splitter glass teleprompters"
          >
            <FlipHorizontal2 className="w-3 h-3" />
            <span className="hidden min-[380px]:inline">Mirror</span>
          </button>
          {supportsDocPip && (
            <button
              type="button"
              onClick={() => void handleOpenDocPip()}
              className="min-h-8 px-2 py-1 rounded-[var(--radius-xs)] bg-[var(--action-primary)]/20 hover:bg-[var(--action-primary)]/30 border border-[var(--action-primary)]/35 text-[11px] text-[var(--text-accent)] inline-flex items-center gap-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
              title="Pop out separate always-on-top mini window (hidden when sharing another app window; visible if recording your entire display)"
            >
              <PictureInPicture2 className="w-3 h-3" />
              <span className="hidden min-[380px]:inline">PiP</span>
            </button>
          )}
          <button
            type="button"
            data-testid="close-teleprompter-btn"
            aria-label="Close teleprompter"
            title="Close teleprompter (Esc)"
            onClick={onClose}
            className="min-h-8 min-w-8 inline-flex items-center justify-center rounded-[var(--radius-xs)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scroll Preview + Controls */}
      <div className="p-3 space-y-2.5 text-xs overflow-y-auto min-h-0">
        <div
          ref={scrollContainerRef}
          style={{ fontSize: `${fontSize}px` }}
          className={`h-28 overflow-y-auto rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] p-2.5 text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap ${
            mirrorHorizontal ? 'scale-x-[-1]' : ''
          }`}
        >
          {script}
        </div>

        <textarea
          aria-label="Teleprompter script"
          value={script}
          onChange={(e) => setScript(e.target.value)}
          rows={3}
          placeholder="Paste your bullet points or script here..."
          className="w-full rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] p-2 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-focus)]"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsScrolling((s) => !s)}
              className="min-h-9 px-3 rounded-[var(--radius-sm)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white font-medium inline-flex items-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
            >
              {isScrolling ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {isScrolling ? 'Pause' : 'Scroll'}
            </button>
            <button
              type="button"
              aria-label="Scroll teleprompter to top"
              onClick={() => {
                setIsScrolling(false);
                if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
              }}
              className="min-h-9 px-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
            >
              <RotateCcw className="w-3 h-3" />
              Top
            </button>
          </div>
          <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
            <span className="tabular-nums whitespace-nowrap">{wpm} WPM</span>
            <input
              type="range"
              aria-label="Reading speed (WPM)"
              min={60}
              max={240}
              value={wpm}
              onChange={(e) => setWpm(Number(e.target.value))}
              className="w-16 studio-slider"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3 text-[11px] text-[var(--text-secondary)]">
          <label className="flex items-center justify-between gap-2">
            <span className="tabular-nums">Size {fontSize}px</span>
            <input
              type="range"
              aria-label="Teleprompter font size"
              min={14}
              max={34}
              value={fontSize}
              onChange={(e) => setFontSize(Number(e.target.value))}
              className="w-16 studio-slider"
            />
          </label>
          <label className="flex items-center justify-between gap-2">
            <span>Opacity</span>
            <input
              type="range"
              aria-label="Teleprompter opacity"
              min={45}
              max={100}
              value={Math.round(opacity * 100)}
              onChange={(e) => setOpacity(Number(e.target.value) / 100)}
              className="w-16 studio-slider"
            />
          </label>
        </div>

        <p className="text-[11px] leading-snug text-[var(--text-muted)]">
          Visibility during recording depends on the captured window/tab. Use a separate PiP window or share an app window to keep this script off-camera.
        </p>
      </div>
    </div>
  );
}
