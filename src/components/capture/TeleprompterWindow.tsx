import { useEffect, useRef, useState } from 'react';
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

export function TeleprompterWindow({ open, onClose }: TeleprompterProps) {
  const [script, setScript] = useState(
    `Welcome to Framely!\n\n• Today I'll show you how we deploy to the edge in one click.\n• Watch the dashboard metrics update live.\n• Notice how smooth spring zooms keep focus on every button click.`
  );
  const [wpm, setWpm] = useState(130);
  const [fontSize, setFontSize] = useState(22);
  const [opacity, setOpacity] = useState(0.92);
  const [mirrorHorizontal, setMirrorHorizontal] = useState(false);
  const [isScrolling, setIsScrolling] = useState(false);
  const [isPipActive, setIsPipActive] = useState(false);
  const [pos, setPos] = useState({ x: 32, y: 80 });

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const pipWindowRef = useRef<Window | null>(null);

  const supportsDocPip =
    typeof window !== 'undefined' && 'documentPictureInPicture' in window;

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
        // Approximate pixels per second from WPM & fontSize
        const pxPerSec = (wpm / 60) * (fontSize * 0.85);
        el.scrollTop += pxPerSec * dtSec;
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [open, isScrolling, isPipActive, wpm, fontSize]);

  // ArrowUp / ArrowDown WPM speed hotkeys when teleprompter is active
  useEffect(() => {
    if (!open || isPipActive) return;
    const onKey = (e: KeyboardEvent) => {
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
  }, [open, isPipActive]);

  // Close PiP window cleanly if teleprompter closes
  useEffect(() => {
    if (!open && pipWindowRef.current) {
      pipWindowRef.current.close();
      pipWindowRef.current = null;
      setIsPipActive(false);
    }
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
        'background:#6366f1;color:#fff;border:0;border-radius:6px;padding:4px 10px;font-weight:600;cursor:pointer;';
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
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { ...pos };
    const onMove = (ev: PointerEvent) => {
      setPos({
        x: Math.max(8, orig.x + (ev.clientX - startX)),
        y: Math.max(8, orig.y + (ev.clientY - startY)),
      });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div
      style={{ left: `${pos.x}px`, top: `${pos.y}px`, opacity }}
      className="fixed z-40 w-96 rounded-2xl bg-[#18181B]/95 border border-[#27272A] shadow-2xl backdrop-blur-md overflow-hidden"
    >
      {/* Header */}
      <div
        onPointerDown={startDrag}
        className="px-3.5 py-2.5 border-b border-[#27272A] bg-zinc-950/70 flex items-center justify-between cursor-grab active:cursor-grabbing"
      >
        <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
          <GripHorizontal className="w-3.5 h-3.5 text-zinc-500" />
          <span>Teleprompter</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMirrorHorizontal((v) => !v)}
            className={`px-2 py-1 rounded-[var(--radius-xs)] border text-[11px] inline-flex items-center gap-1 cursor-pointer ${
              mirrorHorizontal
                ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
            title="Mirror text horizontally for beam-splitter glass teleprompters"
          >
            <FlipHorizontal2 className="w-3 h-3" />
            Mirror
          </button>
          {supportsDocPip && (
            <button
              onClick={() => void handleOpenDocPip()}
              className="px-2 py-1 rounded-[var(--radius-xs)] bg-[var(--action-primary)]/20 hover:bg-[var(--action-primary)]/30 border border-[var(--action-primary)]/35 text-[11px] text-[var(--text-accent)] inline-flex items-center gap-1 cursor-pointer"
              title="Pop out always-on-top Document PiP window"
            >
              <PictureInPicture2 className="w-3 h-3" />
              Always-on-Top
            </button>
          )}
          <button
            onClick={onClose}
            className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scroll Preview + Controls */}
      <div className="p-3 space-y-2.5 text-xs">
        <div
          ref={scrollContainerRef}
          style={{ fontSize: `${fontSize}px` }}
          className={`h-32 overflow-y-auto rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] p-3 text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap ${
            mirrorHorizontal ? 'scale-x-[-1]' : ''
          }`}
        >
          {script}
        </div>

        <textarea
          value={script}
          onChange={(e) => setScript(e.target.value)}
          rows={3}
          placeholder="Paste your bullet points or script here..."
          className="w-full rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] p-2 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-focus)]"
        />

        <div className="flex items-center justify-between gap-2">
          <button
            onClick={() => setIsScrolling((s) => !s)}
            className="px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            {isScrolling ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isScrolling ? 'Pause' : 'Scroll'}
          </button>
          <button
            onClick={() => {
              setIsScrolling(false);
              if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
            }}
            className="px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-secondary)] inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Top
          </button>
          <div className="flex items-center gap-2 text-[11px] text-zinc-400">
            <span>{wpm} WPM</span>
            <input
              type="range"
              min={60}
              max={240}
              value={wpm}
              onChange={(e) => setWpm(Number(e.target.value))}
              className="w-16 studio-slider"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 text-[11px] text-zinc-400">
          <label className="flex items-center justify-between gap-2">
            <span>Size {fontSize}px</span>
            <input
              type="range"
              min={14}
              max={34}
              value={fontSize}
              onChange={(e) => setFontSize(Number(e.target.value))}
              className="w-20 studio-slider"
            />
          </label>
          <label className="flex items-center justify-between gap-2">
            <span>Opacity</span>
            <input
              type="range"
              min={45}
              max={100}
              value={Math.round(opacity * 100)}
              onChange={(e) => setOpacity(Number(e.target.value) / 100)}
              className="w-20 studio-slider"
            />
          </label>
        </div>
      </div>
    </div>
  );
}
