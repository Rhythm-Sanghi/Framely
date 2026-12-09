import { useEffect, useRef, useState } from 'react';
import { MoveHorizontal } from 'lucide-react';
import { BrandSymbol } from '../brand';

export function BeforeAfterSlider() {
  const [splitPct, setSplitPct] = useState(52);
  const [introDeltaPct, setIntroDeltaPct] = useState(0);
  const hasInteractedRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    let rafId = 0;
    const startWall = performance.now();
    const durationMs = 1500;

    const tick = (now: number) => {
      if (hasInteractedRef.current) {
        setIntroDeltaPct(0);
        return;
      }
      const p = Math.min(1, (now - startWall) / durationMs);
      // Smooth sine sweep (+11% -> -9% -> 0%) without altering underlying aria-valuenow
      const delta = Math.sin(p * Math.PI * 2) * (1 - p) * 12;
      setIntroDeltaPct(delta);
      if (p < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setIntroDeltaPct(0);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const updateFromClientX = (clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPct(Math.max(8, Math.min(92, Math.round(pct))));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    hasInteractedRef.current = true;
    setIntroDeltaPct(0);
    updateFromClientX(e.clientX);

    const onMove = (ev: PointerEvent) => updateFromClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      hasInteractedRef.current = true;
      setIntroDeltaPct(0);
      setSplitPct((v) => Math.max(8, v - 5));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      hasInteractedRef.current = true;
      setIntroDeltaPct(0);
      setSplitPct((v) => Math.min(92, v + 5));
    }
  };

  const displayPct = Math.max(8, Math.min(92, splitPct + introDeltaPct));

  return (
    <div className="space-y-2">
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onKeyDown={handleKeyDown}
        tabIndex={0}
        role="slider"
        aria-label="Before and after Framely polish comparison"
        aria-valuemin={8}
        aria-valuemax={92}
        aria-valuenow={splitPct}
        data-testid="before-after-slider"
        className="relative aspect-[16/10] w-full rounded-xl overflow-hidden border border-[#27272A] bg-[#09090b] select-none cursor-ew-resize shadow-2xl focus:outline-none focus:ring-2 focus:ring-indigo-500/60"
      >
        {/* RIGHT / BASE LAYER: Framely Studio Output */}
        <div
          className="absolute inset-0 p-4 flex items-center justify-center"
          style={{
            background:
              'radial-gradient(at 20% 20%, rgba(79, 70, 229, 0.45) 0%, transparent 55%), radial-gradient(at 80% 80%, rgba(168, 85, 247, 0.38) 0%, transparent 55%), linear-gradient(135deg, #09090b 0%, #1e1b4b 100%)',
          }}
        >
          {/* Styled macOS Sonoma Frame + Dual Shadow */}
          <div className="w-[88%] h-[82%] rounded-xl bg-zinc-900 border border-white/20 shadow-[0_22px_50px_rgba(12,16,42,0.75),0_6px_14px_rgba(0,0,0,0.65)] overflow-hidden flex flex-col">
            <div className="h-5 bg-zinc-900/95 border-b border-white/10 px-2.5 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#ff5f57]" />
              <span className="w-2 h-2 rounded-full bg-[#febc2e]" />
              <span className="w-2 h-2 rounded-full bg-[#28c840]" />
              <span className="ml-auto mr-auto text-[9px] text-zinc-400 font-medium">
                Acme Analytics · Launch Demo
              </span>
            </div>
            {/* Zoomed UI Card Inside */}
            <div className="flex-1 bg-slate-950 p-3 relative flex flex-col justify-between">
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2 rounded-lg bg-zinc-900/90 border border-[#596FC9]/40 p-2.5 shadow-lg">
                  <div className="text-[9px] text-[#8FA2F2] font-semibold">CONVERSION LIFT</div>
                  <div className="text-lg font-bold text-white leading-tight mt-0.5">+142%</div>
                  <div className="mt-1.5 h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
                    <div className="h-full w-4/5 bg-[#596FC9] rounded-full" />
                  </div>
                </div>
                <div className="rounded-lg bg-[#596FC9]/20 border border-[#596FC9]/45 p-2 flex flex-col justify-center items-center relative">
                  <span className="text-[9px] font-semibold text-[#DCE3FC]">Deploy</span>
                  {/* Ripple + Smooth Cursor */}
                  <span className="absolute -bottom-1.5 -right-1 w-6 h-6 rounded-full border-2 border-[#8FA2F2]/80 animate-ping" />
                  <svg
                    viewBox="0 0 18 24"
                    className="w-3.5 h-4.5 absolute -bottom-2.5 right-0 drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]"
                  >
                    <path
                      d="M1 1 L1 17 L5 13 L8.5 20 L11 19 L7.5 12 L13 11.5 Z"
                      fill="#09090b"
                      stroke="#ffffff"
                      strokeWidth="1.6"
                    />
                  </svg>
                </div>
              </div>

              {/* Creator Pop Caption Overlay */}
              <div className="self-center px-2.5 py-0.5 rounded-full bg-zinc-950/85 border border-white/15 text-[10px] font-bold tracking-tight text-white shadow-lg">
                Ship <span className="text-[#8FA2F2]">60fps</span> demos in seconds
              </div>
            </div>
          </div>

          <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#0C0C0E]/85 border border-[#596FC9]/45 text-[10px] font-semibold text-[#DCE3FC] backdrop-blur-sm">
            <BrandSymbol size={10} variant="periwinkle" optical="favicon" />
            Framely Output
          </span>
        </div>

        {/* LEFT / CLIPPED LAYER: Raw Unstyled Recording */}
        <div
          className="absolute inset-0 bg-slate-200 text-slate-800 p-2 flex flex-col justify-between"
          style={{ clipPath: `inset(0 ${100 - displayPct}% 0 0)` }}
        >
          <div className="h-4 bg-slate-300 px-2 flex items-center justify-between text-[8px] font-mono text-slate-600 border-b border-slate-400/50">
            <span>screen-capture-raw.webm</span>
            <span>600x400 • uncropped</span>
          </div>
          <div className="flex-1 bg-white border border-slate-300 p-2.5 relative flex flex-col justify-between">
            <div className="flex items-center justify-between text-[9px] text-slate-500 border-b border-slate-200 pb-1">
              <span>Dashboard</span>
              <span>Settings · Help · Billing</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 opacity-80">
              <div className="h-12 bg-slate-100 border border-slate-200 p-1 text-[8px] text-slate-500">
                Metric A: 14
              </div>
              <div className="h-12 bg-slate-100 border border-slate-200 p-1 text-[8px] text-slate-500">
                Tiny text...
              </div>
              <div className="h-12 bg-slate-200 border border-slate-300 p-1 text-[8px] text-slate-700">
                Button
              </div>
            </div>
            <div className="text-[8px] text-slate-400 flex justify-between">
              <span>No zoom, raw cursor, flat crop</span>
              <span>Static frame</span>
            </div>
          </div>
          <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-full bg-zinc-900/80 text-[10px] font-medium text-zinc-200">
            Raw Recording
          </span>
        </div>

        {/* Draggable Divider Line & Handle */}
        <div
          style={{ left: `${displayPct}%` }}
          className="absolute top-0 bottom-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_12px_rgba(0,0,0,0.85)] pointer-events-none"
        >
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white text-zinc-950 shadow-xl flex items-center justify-center border border-zinc-300">
            <MoveHorizontal className="w-3.5 h-3.5" />
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between text-[10px] text-zinc-500 px-0.5">
        <span>Drag slider or press ← / → to compare</span>
        <span className="font-mono text-zinc-400">{splitPct}% Raw</span>
      </div>
    </div>
  );
}
