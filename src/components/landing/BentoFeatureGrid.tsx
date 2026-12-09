/**
 * BentoFeatureGrid — Asymmetric dark-mode feature showcase for framely.works.
 * Built purely with lightweight CSS + inline SVG micro-illustrations (zero heavy media assets).
 */

export function BentoFeatureGrid() {
  return (
    <section
      data-testid="bento-feature-grid"
      aria-labelledby="bento-heading"
      className="space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-indigo-400">
            Built For Craft &amp; Privacy
          </p>
          <h2
            id="bento-heading"
            className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-100"
          >
            Native studio power. Zero cloud tax.
          </h2>
        </div>
        <p className="text-xs sm:text-sm text-zinc-400 max-w-md">
          Every frame, zoom curve, waveform, and AI caption is processed locally in your browser—pixel-identical between live preview and export.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-4">
        {/* Card 1 (Wide — 4 cols on lg): Local WebCodecs 4K60 & Zero Uploads */}
        <article className="lg:col-span-4 group relative overflow-hidden rounded-2xl bg-[#111114] border border-white/10 p-5 sm:p-6 hover:border-indigo-500/40 transition-colors duration-200 motion-reduce:transition-none">
          <div className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full bg-indigo-500/10 blur-3xl opacity-60 group-hover:opacity-100 transition-opacity duration-300 motion-reduce:transition-none" />
          <div className="relative flex flex-col justify-between h-full gap-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-[11px] font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                Zero Server Uploads
              </span>
              <span className="text-[11px] font-mono text-zinc-400">
                WebCodecs · H.264 + AAC
              </span>
            </div>

            {/* Micro-illustration: Export Pipeline */}
            <div className="rounded-xl bg-[#09090B] border border-white/10 p-3.5 sm:p-4">
              <div className="grid grid-cols-3 items-center gap-2 sm:gap-3 text-center">
                <div className="rounded-lg bg-zinc-900/90 border border-white/10 px-2.5 py-2">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">Input</div>
                  <div className="text-xs font-semibold text-zinc-200 mt-0.5">4K60 Canvas</div>
                </div>
                <div className="flex flex-col items-center gap-1">
                  <svg
                    viewBox="0 0 80 20"
                    className="w-full max-w-[84px] h-4 text-indigo-400"
                    aria-hidden="true"
                  >
                    <line
                      x1="4"
                      y1="10"
                      x2="68"
                      y2="10"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeDasharray="3 3"
                    />
                    <polyline
                      points="63,5 70,10 63,15"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span className="text-[10px] font-mono text-indigo-300">GPU Stream</span>
                </div>
                <div className="rounded-lg bg-indigo-500/10 border border-indigo-500/30 px-2.5 py-2">
                  <div className="text-[10px] uppercase tracking-wider text-indigo-300">Direct Disk</div>
                  <div className="text-xs font-semibold text-white mt-0.5">MP4 · GIF · PNG</div>
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between text-[11px] text-zinc-400">
                <span>Memory-safe streaming for 15+ min recordings</span>
                <span className="font-mono text-emerald-400">₹0 Cloud Cost</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-base sm:text-lg font-semibold text-zinc-100">
                Local WebCodecs MP4 Export (up to 4K60)
              </h3>
              <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
                Hardware-accelerated encoding in supported Chromium browsers with local disk streaming—your media stays on your device, even in the offline core studio.
              </p>
            </div>
          </div>
        </article>

        {/* Card 2 (Medium — 2 cols on lg): Spring Auto-Zoom & OS-Wide Cursor Bridge */}
        <article className="lg:col-span-2 group relative overflow-hidden rounded-2xl bg-[#111114] border border-white/10 p-5 sm:p-6 hover:border-violet-500/40 transition-colors duration-200 motion-reduce:transition-none">
          <div className="relative flex flex-col justify-between h-full gap-4">
            <div className="flex items-center justify-between gap-2">
              <span className="px-2.5 py-1 rounded-full bg-violet-500/10 border border-violet-500/25 text-violet-300 text-[11px] font-medium">
                Auto-Zoom + Bridge
              </span>
              <span className="text-[11px] font-mono text-zinc-500">Spring Curve</span>
            </div>

            {/* Micro-illustration: Spring zoom curve + cursor */}
            <div className="relative rounded-xl bg-[#09090B] border border-white/10 p-3 h-28 flex items-center justify-center overflow-hidden">
              <svg viewBox="0 0 220 90" className="w-full h-full" aria-hidden="true">
                <defs>
                  <linearGradient id="bento-spring" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#6366f1" />
                    <stop offset="100%" stopColor="#a855f7" />
                  </linearGradient>
                </defs>
                <rect
                  x="14"
                  y="14"
                  width="192"
                  height="62"
                  rx="8"
                  fill="none"
                  stroke="rgba(255,255,255,0.08)"
                />
                <path
                  d="M 22 62 C 62 62, 74 24, 110 24 C 146 24, 158 62, 198 62"
                  fill="none"
                  stroke="url(#bento-spring)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <circle cx="110" cy="24" r="14" fill="rgba(168,85,247,0.18)" />
                <circle cx="110" cy="24" r="4" fill="#c084fc" />
                <polygon
                  points="116,28 116,44 121,40 126,48 128,46 123,38 129,37"
                  fill="#ffffff"
                  stroke="#09090B"
                  strokeWidth="1"
                />
              </svg>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-base font-semibold text-zinc-100">
                Spring Auto-Zoom &amp; Cursor Bridge
              </h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Click-triggered spring keyframes follow your cursor effortlessly, boosted by our Chrome companion extension across browser tabs.
              </p>
            </div>
          </div>
        </article>

        {/* Card 3 (Medium — 2 cols on lg): Local Whisper AI & Text-Based Editing */}
        <article className="lg:col-span-2 group relative overflow-hidden rounded-2xl bg-[#111114] border border-white/10 p-5 sm:p-6 hover:border-sky-500/40 transition-colors duration-200 motion-reduce:transition-none">
          <div className="relative flex flex-col justify-between h-full gap-4">
            <div className="flex items-center justify-between gap-2">
              <span className="px-2.5 py-1 rounded-full bg-sky-500/10 border border-sky-500/25 text-sky-300 text-[11px] font-medium">
                On-Device AI
              </span>
              <span className="text-[11px] font-mono text-zinc-500">Whisper Base</span>
            </div>

            {/* Micro-illustration: Transcript word-delete pill */}
            <div className="rounded-xl bg-[#09090B] border border-white/10 p-3 space-y-2 text-[11px] leading-relaxed">
              <div className="flex flex-wrap gap-1.5 items-center">
                <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-200">Ship</span>
                <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-rose-300 line-through">
                  um
                </span>
                <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 border border-indigo-400/40 text-indigo-200">
                  demos
                </span>
                <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-200">in</span>
                <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-200">seconds</span>
              </div>
              <div className="flex items-center justify-between text-[10px] text-zinc-500 pt-1 border-t border-white/5">
                <span>Word-level captions + cuts</span>
                <span className="text-sky-400 font-mono">Caches locally</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-base font-semibold text-zinc-100">
                Whisper AI &amp; Text-Based Cuts
              </h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Generate timestamped captions locally and trim filler words like editing a document—zero server inference fees.
              </p>
            </div>
          </div>
        </article>

        {/* Card 4 (Standard — 2 cols on lg): 6 Studio Look Recipes + Cmd+K */}
        <article className="lg:col-span-2 group relative overflow-hidden rounded-2xl bg-[#111114] border border-white/10 p-5 sm:p-6 hover:border-amber-500/40 transition-colors duration-200 motion-reduce:transition-none">
          <div className="relative flex flex-col justify-between h-full gap-4">
            <div className="flex items-center justify-between gap-2">
              <span className="px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/25 text-amber-300 text-[11px] font-medium">
                1-Click Taste
              </span>
              <kbd className="px-1.5 py-0.5 rounded bg-zinc-900 border border-white/10 text-[10px] font-mono text-zinc-400">
                Cmd+K
              </kbd>
            </div>

            {/* Micro-illustration: Look swatch chips */}
            <div className="rounded-xl bg-[#09090B] border border-white/10 p-3 space-y-2">
              <div className="grid grid-cols-6 gap-1.5">
                <div className="h-7 rounded-md bg-gradient-to-br from-indigo-500 via-violet-600 to-fuchsia-600 ring-1 ring-white/30" title="Studio Indigo" />
                <div className="h-7 rounded-md bg-gradient-to-br from-zinc-700 to-zinc-950 border border-white/10" title="Obsidian Dark" />
                <div className="h-7 rounded-md bg-gradient-to-br from-amber-400 to-rose-500" title="Warm Editorial" />
                <div className="h-7 rounded-md bg-gradient-to-br from-cyan-400 to-blue-600" title="Ocean Crisp" />
                <div className="h-7 rounded-md bg-gradient-to-br from-emerald-400 to-teal-700" title="Mint Dev" />
                <div className="h-7 rounded-md bg-gradient-to-br from-slate-200 to-zinc-400" title="Clean Light" />
              </div>
              <div className="flex items-center justify-between text-[10px] text-zinc-400">
                <span>6 curated recipes + Mesh gradients</span>
                <span className="font-mono text-amber-300">Instant</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-base font-semibold text-zinc-100">
                Studio Look Recipes &amp; Cmd+K
              </h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Apply animated mesh backdrops, rounded shadows, and macOS chrome in one click—or drive every action from the command palette.
              </p>
            </div>
          </div>
        </article>

        {/* Card 5 (Standard — 2 cols on lg): Broadcast Audio & Smart Framing */}
        <article className="lg:col-span-2 group relative overflow-hidden rounded-2xl bg-[#111114] border border-white/10 p-5 sm:p-6 hover:border-emerald-500/40 transition-colors duration-200 motion-reduce:transition-none">
          <div className="relative flex flex-col justify-between h-full gap-4">
            <div className="flex items-center justify-between gap-2">
              <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-[11px] font-medium">
                Broadcast Polish
              </span>
              <span className="text-[11px] font-mono text-zinc-500">De-Esser · Auto-Crop</span>
            </div>

            {/* Micro-illustration: Waveform & zero-click splice */}
            <div className="rounded-xl bg-[#09090B] border border-white/10 p-3 space-y-2">
              <svg viewBox="0 0 220 44" className="w-full h-11" aria-hidden="true">
                {[12, 26, 18, 34, 28, 16, 8, 22, 36, 30, 14, 24, 32, 20, 12, 28, 34, 18, 26, 14].map(
                  (h, idx) => (
                    <rect
                      key={idx}
                      x={6 + idx * 10.5}
                      y={(44 - h) / 2}
                      width="5"
                      height={h}
                      rx="2.5"
                      fill={idx === 6 ? '#f43f5e' : idx > 13 ? '#34d399' : '#6366f1'}
                      opacity={idx === 6 ? 0.5 : 0.9}
                    />
                  )
                )}
              </svg>
              <div className="flex items-center justify-between text-[10px] text-zinc-400">
                <span>Zero-click micro-fades &amp; silence removal</span>
                <span className="font-mono text-emerald-400">1.5x Clear</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-base font-semibold text-zinc-100">
                Broadcast Audio &amp; Smart Framing
              </h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Silence cuts with zero pops, pitch-preserved playback speed, de-esser clarity, and crisp source cropping for vertical or landscape output.
              </p>
            </div>
          </div>
        </article>

        {/* Card 6 (Wide — 6 cols on lg): Complete Creator Toolkit */}
        <article className="lg:col-span-6 group relative overflow-hidden rounded-2xl bg-[#111114] border border-white/10 p-5 sm:p-6 hover:border-indigo-500/40 transition-colors duration-200 motion-reduce:transition-none">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="space-y-1.5 max-w-2xl">
              <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
                <span className="w-2 h-2 rounded-full bg-indigo-400" />
                Complete Creator Toolkit — Ready Out Of The Box
              </div>
              <h3 className="text-base sm:text-lg font-semibold text-zinc-100">
                Built for launch trailers, bug reports, tutorials &amp; social clips
              </h3>
              <p className="text-xs sm:text-sm text-zinc-400">
                Switch aspect ratios (<code className="text-zinc-200">16:9</code>, <code className="text-zinc-200">9:16</code>, <code className="text-zinc-200">1:1</code>), blur sensitive screens automatically, freeze frames for emphasis, and share reusable studio styles via URL links.
              </p>
            </div>

            <div className="flex flex-wrap gap-2 lg:justify-end lg:max-w-md shrink-0">
              {[
                'Webcam Bi-Layer',
                'Privacy Blur & OCR',
                'Chapter Markers',
                'Freeze Frames',
                'Click SFX',
                'Shareable Style URLs',
                'IndexedDB Auto-Recovery',
                'Installable PWA',
              ].map((badge) => (
                <span
                  key={badge}
                  className="px-2.5 py-1 rounded-lg bg-[#09090B] border border-white/10 text-[11px] font-medium text-zinc-300"
                >
                  {badge}
                </span>
              ))}
            </div>
          </div>
        </article>
      </div>
    </section>
  );
}
