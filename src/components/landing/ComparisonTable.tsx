/**
 * ComparisonTable — Factual, honest comparison between Framely (framely.works),
 * Screen Studio, and Loom (Free Starter). Uses horizontal table scrolling inside
 * a bounded container so narrow mobile viewports (390px) never overflow the page.
 */

const COMPARISON_ROWS = [
  {
    feature: 'Price',
    framely: 'Free forever (₹0 / $0)',
    screenStudio: 'Paid license / subscription',
    loom: 'Free tier capped; paid Pro',
    framelyHighlight: true,
  },
  {
    feature: 'Account / Sign-up',
    framely: 'None required',
    screenStudio: 'License activation',
    loom: 'Account required',
    framelyHighlight: true,
  },
  {
    feature: 'Video & Audio Privacy',
    framely: '100% local in browser (zero uploads)',
    screenStudio: 'Local Mac app',
    loom: 'Cloud upload & hosting',
    framelyHighlight: true,
  },
  {
    feature: 'Platform',
    framely: 'Windows, macOS, Linux, Chromebook',
    screenStudio: 'macOS only',
    loom: 'Cross-platform',
    framelyHighlight: true,
  },
  {
    feature: 'Export Limits',
    framely: 'No artificial duration cap; up to 4K60 MP4/GIF (hardware & disk dependent), no watermark',
    screenStudio: 'Unlimited on paid license',
    loom: '5-minute limit on Free tier',
    framelyHighlight: true,
  },
  {
    feature: 'Auto-Zoom + Captions + Blur',
    framely: 'Built-in (local Whisper AI + spring curves)',
    screenStudio: 'Built-in auto-zoom & captions',
    loom: 'AI features on paid plans',
    framelyHighlight: false,
  },
  {
    feature: 'OS-Wide Native Cursor Hook',
    framely: 'Chrome tabs via extension (browser sandbox limit outside Chrome)',
    screenStudio: 'Full macOS native cursor tracking',
    loom: 'Basic click highlight',
    framelyHighlight: false,
  },
] as const;

export function ComparisonTable() {
  return (
    <section
      data-testid="comparison-table"
      aria-labelledby="comparison-heading"
      className="space-y-5"
    >
      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-400">
          Transparent Breakdown
        </p>
        <h2
          id="comparison-heading"
          className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-100"
        >
          How Framely Compares
        </h2>
        <p className="text-xs sm:text-sm text-zinc-400 max-w-2xl">
          Designed to give every founder, developer, and educator desktop-grade screen polish on any OS—without lock-in or surprise paywalls.
        </p>
      </div>

      <div className="w-full overflow-x-auto rounded-2xl border border-white/10 bg-[#111114] shadow-xl">
        <table className="w-full min-w-[640px] text-left border-collapse text-xs sm:text-sm">
          <thead>
            <tr className="border-b border-white/10 bg-[#09090B]/80">
              <th scope="col" className="py-3.5 px-4 font-semibold text-zinc-400 w-[22%]">
                Capability
              </th>
              <th
                scope="col"
                className="py-3.5 px-4 font-semibold text-white bg-[#596FC9]/12 border-x border-[#596FC9]/30 w-[30%]"
              >
                <div className="flex items-center gap-2">
                  <span>Framely</span>
                  <span className="px-2 py-0.5 rounded-full bg-[#596FC9]/20 border border-[#596FC9]/35 text-[10px] font-mono text-[#DCE3FC]">
                    framely.works
                  </span>
                </div>
              </th>
              <th scope="col" className="py-3.5 px-4 font-semibold text-zinc-300 w-[24%]">
                Screen Studio
              </th>
              <th scope="col" className="py-3.5 px-4 font-semibold text-zinc-300 w-[24%]">
                Loom (Free Starter)
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {COMPARISON_ROWS.map((row) => (
              <tr key={row.feature} className="hover:bg-white/[0.02] transition-colors motion-reduce:transition-none">
                <th scope="row" className="py-3.5 px-4 font-medium text-zinc-200 align-top">
                  {row.feature}
                </th>
                <td className="py-3.5 px-4 bg-indigo-500/[0.06] border-x border-indigo-500/20 text-zinc-100 align-top">
                  <span className="inline-flex items-start gap-2">
                    <span
                      className={`mt-1 w-1.5 h-1.5 rounded-full shrink-0 ${
                        row.framelyHighlight ? 'bg-emerald-400' : 'bg-indigo-400'
                      }`}
                      aria-hidden="true"
                    />
                    <span>{row.framely}</span>
                  </span>
                </td>
                <td className="py-3.5 px-4 text-zinc-400 align-top">{row.screenStudio}</td>
                <td className="py-3.5 px-4 text-zinc-400 align-top">{row.loom}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-[11px] text-zinc-500">
        *Feature comparison reflects public free/starter capabilities as of Dec 2026. Screen Studio and Loom are trademarks of their respective owners.
      </p>
    </section>
  );
}
