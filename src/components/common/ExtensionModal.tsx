import { useEffect, useState } from 'react';
import {
  X,
  Puzzle,
  CheckCircle2,
  FolderOpen,
  ToggleRight,
  Sparkles,
  Download,
  MonitorSmartphone,
  Terminal,
  ShieldCheck,
  Loader2,
  PlugZap,
} from 'lucide-react';
import {
  desktopBridgeClient,
  type DesktopBridgeSnapshot,
} from '../../engine/capture/desktopBridgeClient';
import { useProjectStore } from '../../store/useProjectStore';

export function ExtensionModal() {
  const open = useProjectStore((s) => s.isExtensionModalOpen);
  const setOpen = useProjectStore((s) => s.setExtensionModalOpen);
  const addToast = useProjectStore((s) => s.addToast);

  const [tab, setTab] = useState<'extension' | 'desktop'>('extension');
  const [bridgeSnap, setBridgeSnap] = useState<DesktopBridgeSnapshot>(() =>
    desktopBridgeClient.getSnapshot()
  );

  useEffect(() => {
    return desktopBridgeClient.subscribe(setBridgeSnap);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setOpen]);

  if (!open) return null;

  const handleTestBridge = async () => {
    const ok = await desktopBridgeClient.connect();
    if (ok) {
      const snap = desktopBridgeClient.getSnapshot();
      addToast(
        `Desktop Bridge connected (${snap.info?.screenWidth ?? 1920}x${snap.info?.screenHeight ?? 1080})`,
        'success'
      );
    } else {
      addToast(
        desktopBridgeClient.getSnapshot().lastError ||
          'Start framely_bridge.py locally first',
        'info'
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={() => setOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="extension-modal-title"
        className="w-full max-w-lg max-h-[90vh] rounded-2xl bg-[#18181B] border border-[#27272A] shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#27272A] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Puzzle className="w-4 h-4 text-[#8FA2F2]" />
            <h2 id="extension-modal-title" className="text-sm font-semibold text-zinc-100">
              Cursor tracking extension
            </h2>
          </div>
          <button
            onClick={() => setOpen(false)}
            aria-label="Close cursor companions"
            className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Two-Tab Companion Switcher */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-900 border border-[#27272A] text-xs">
            <button
              onClick={() => setTab('extension')}
              className={`py-2 px-2 rounded-lg font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                tab === 'extension'
                  ? 'bg-[#596FC9] text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Puzzle className="w-3.5 h-3.5" />
              <span>Chrome Extension</span>
            </button>
            <button
              onClick={() => setTab('desktop')}
              className={`py-2 px-2 rounded-lg font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                tab === 'desktop'
                  ? 'bg-[#596FC9] text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <MonitorSmartphone className="w-3.5 h-3.5" />
              <span>Desktop Cursor Bridge</span>
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4 text-xs text-zinc-300 leading-relaxed overflow-y-auto">
          {tab === 'extension' ? (
            <>
              <p className="text-zinc-400">
                Optional companion for supported desktop browsers when recording{' '}
                <strong>browser tabs &amp; SaaS web apps</strong>. Captures 60Hz cursor moves,
                clicks, shortcuts, plus <code className="text-zinc-200">Alt+D</code> draw &amp;{' '}
                <code className="text-zinc-200">Alt+L</code> laser pointer. Operating-system capture
                outside the browser remains desktop-companion dependent.
              </p>

              <a
                href="/downloads/cursor-companion-extension.zip"
                download="cursor-companion-extension.zip"
                className="w-full py-2.5 px-4 rounded-xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white font-semibold flex items-center justify-center gap-2 shadow-lg shadow-[#596FC9]/20 transition-colors"
              >
                <Download className="w-4 h-4" />
                Download Companion Extension (.zip)
              </a>

              <div className="space-y-2.5">
                <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 flex items-start gap-3">
                  <ToggleRight className="w-4 h-4 text-[#8FA2F2] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-zinc-100">
                      1. Unzip &amp; Open Chrome Extensions
                    </p>
                    <p className="text-zinc-400">
                      Extract the ZIP, navigate to{' '}
                      <code className="px-1.5 py-0.5 rounded bg-zinc-950 text-[#C5D0FA]">
                        chrome://extensions
                      </code>{' '}
                      and enable <strong>Developer mode</strong>.
                    </p>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 flex items-start gap-3">
                  <FolderOpen className="w-4 h-4 text-[#8FA2F2] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-zinc-100">2. Load Unpacked Folder</p>
                    <p className="text-zinc-400">
                      Click <strong>Load unpacked</strong> and pick the extracted{' '}
                      <code className="px-1.5 py-0.5 rounded bg-zinc-950 text-[#C5D0FA]">
                        /extension
                      </code>{' '}
                      directory.
                    </p>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 flex items-start gap-3">
                  <Sparkles className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-zinc-100">3. Auto-Sync Across Tabs</p>
                    <p className="text-zinc-400">
                      Start recording in Framely — cursor &amp; shortcut telemetry streams back
                      locally with zero uploads.
                    </p>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <>
              <p className="text-zinc-400">
                Best for recording <strong>VS Code, Terminal, Blender, Figma Desktop, or PowerPoint</strong>{' '}
                (Windows / macOS / Linux). Captures OS-wide 60Hz cursor moves, clicks, and{' '}
                <strong>modifier shortcuts only</strong>.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <a
                  href="/downloads/framely-desktop-bridge.zip"
                  download="framely-desktop-bridge.zip"
                  className="py-2.5 px-3 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white font-semibold flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/25 transition-colors"
                >
                  <Download className="w-4 h-4" />
                  Download Desktop Bridge (.zip)
                </a>

                <button
                  onClick={() => void handleTestBridge()}
                  disabled={bridgeSnap.status === 'connecting'}
                  className="py-2.5 px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-[#27272A] text-zinc-100 font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {bridgeSnap.status === 'connecting' ? (
                    <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
                  ) : (
                    <PlugZap className="w-4 h-4 text-emerald-400" />
                  )}
                  {bridgeSnap.status === 'connected'
                    ? `Connected · ${bridgeSnap.info?.screenWidth ?? 1920}x${bridgeSnap.info?.screenHeight ?? 1080}`
                    : 'Connect / Test Bridge'}
                </button>
              </div>

              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 space-y-1.5">
                <div className="flex items-center gap-1.5 text-zinc-300 font-medium">
                  <Terminal className="w-3.5 h-3.5 text-indigo-400" />
                  <span>2-Command Local Start</span>
                </div>
                <pre className="text-[11px] font-mono text-indigo-200 overflow-x-auto leading-relaxed">
{`pip install -r requirements.txt
python framely_bridge.py`}
                </pre>
              </div>

              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-2.5 text-[11px] text-emerald-200/90">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-emerald-100">
                    Localhost-Only &amp; Shortcut-Only Privacy
                  </p>
                  <p>
                    Binds strictly to <code className="text-white">ws://127.0.0.1:48123</code> and
                    ignores plain unmodified keystrokes—only <code className="text-white">Ctrl/Cmd/Alt</code>{' '}
                    chords are captured.
                  </p>
                </div>
              </div>

              {bridgeSnap.lastError && bridgeSnap.status === 'disconnected' && (
                <p className="text-[11px] text-amber-300/90">{bridgeSnap.lastError}</p>
              )}
            </>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-zinc-800/70">
            <span className="inline-flex items-center gap-1.5 text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Zero network calls • 100% local
            </span>
            <button
              onClick={() => setOpen(false)}
              className="px-4 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
