import { useEffect, useState } from 'react';
import {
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
import { Dialog } from '../ui';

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
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      title="Cursor Tracking Companions"
      description="Optional local companions for cross-tab and desktop cursor telemetry"
      closeLabel="Close cursor companions"
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4 text-xs text-[var(--text-secondary)] leading-relaxed">
        {/* Two-Tab Companion Switcher */}
        <div
          role="group"
          aria-label="Companion type"
          className="grid grid-cols-2 gap-1.5 p-1 rounded-[var(--radius-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
        >
          <button
            type="button"
            aria-pressed={tab === 'extension'}
            onClick={() => setTab('extension')}
            className={`py-2 px-2 rounded-[var(--radius-sm)] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              tab === 'extension'
                ? 'bg-[var(--action-primary)] text-white'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Puzzle className="w-3.5 h-3.5" />
            <span>Chrome Extension</span>
          </button>
          <button
            type="button"
            aria-pressed={tab === 'desktop'}
            onClick={() => setTab('desktop')}
            className={`py-2 px-2 rounded-[var(--radius-sm)] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              tab === 'desktop'
                ? 'bg-[var(--action-primary)] text-white'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <MonitorSmartphone className="w-3.5 h-3.5" />
            <span>Desktop Cursor Bridge</span>
          </button>
        </div>

        {tab === 'extension' ? (
          <>
            <p>
              Optional companion for supported desktop browsers when recording{' '}
              <strong className="text-[var(--text-primary)]">browser tabs and SaaS web apps</strong>.
              Captures 60Hz cursor moves, clicks, shortcuts, plus{' '}
              <code className="text-[var(--text-primary)]">Alt+D</code> draw and{' '}
              <code className="text-[var(--text-primary)]">Alt+L</code> laser pointer. Operating-system
              capture outside the browser remains desktop-companion dependent.
            </p>

            <a
              href="/downloads/cursor-companion-extension.zip"
              download="cursor-companion-extension.zip"
              className="w-full py-2.5 px-4 rounded-[var(--radius-sm)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Download className="w-4 h-4" />
              Download Companion Extension (.zip)
            </a>

            <div className="space-y-2.5">
              <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-start gap-3">
                <ToggleRight className="w-4 h-4 text-[var(--text-accent)] shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-[var(--text-primary)]">
                    1. Unzip &amp; Open Chrome Extensions
                  </p>
                  <p className="text-[var(--text-secondary)]">
                    Extract the ZIP, navigate to{' '}
                    <code className="px-1.5 py-0.5 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                      chrome://extensions
                    </code>{' '}
                    and enable <strong className="text-[var(--text-primary)]">Developer mode</strong>.
                  </p>
                </div>
              </div>

              <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-start gap-3">
                <FolderOpen className="w-4 h-4 text-[var(--text-accent)] shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-[var(--text-primary)]">2. Load Unpacked Folder</p>
                  <p className="text-[var(--text-secondary)]">
                    Click <strong className="text-[var(--text-primary)]">Load unpacked</strong> and pick
                    the extracted{' '}
                    <code className="px-1.5 py-0.5 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                      /extension
                    </code>{' '}
                    directory.
                  </p>
                </div>
              </div>

              <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-start gap-3">
                <Sparkles className="w-4 h-4 text-[var(--status-success-text)] shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-[var(--text-primary)]">3. Auto-Sync Across Tabs</p>
                  <p className="text-[var(--text-secondary)]">
                    Start recording in Framely — cursor and shortcut telemetry streams back locally
                    with zero remote uploads.
                  </p>
                </div>
              </div>
            </div>
          </>
        ) : (
          <>
            <p>
              Best for recording{' '}
              <strong className="text-[var(--text-primary)]">
                VS Code, Terminal, Blender, Figma Desktop, or PowerPoint
              </strong>{' '}
              (Windows / macOS / Linux). Captures OS-wide 60Hz cursor moves, clicks, and{' '}
              <strong className="text-[var(--text-primary)]">modifier shortcuts only</strong>.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <a
                href="/downloads/framely-desktop-bridge.zip"
                download="framely-desktop-bridge.zip"
                className="py-2.5 px-3 rounded-[var(--radius-sm)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <Download className="w-4 h-4" />
                Download Desktop Bridge (.zip)
              </a>

              <button
                type="button"
                onClick={() => void handleTestBridge()}
                disabled={bridgeSnap.status === 'connecting'}
                className="py-2.5 px-3 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 transition-colors"
              >
                {bridgeSnap.status === 'connecting' ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--text-accent)]" />
                ) : (
                  <PlugZap className="w-4 h-4 text-[var(--status-success-text)]" />
                )}
                {bridgeSnap.status === 'connected'
                  ? `Connected · ${bridgeSnap.info?.screenWidth ?? 1920}x${bridgeSnap.info?.screenHeight ?? 1080}`
                  : 'Connect / Test Bridge'}
              </button>
            </div>

            <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1.5">
              <div className="flex items-center gap-1.5 text-[var(--text-primary)] font-medium">
                <Terminal className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                <span>2-Command Local Start</span>
              </div>
              <pre className="text-[11px] font-mono text-[var(--text-primary)] overflow-x-auto leading-relaxed">
{`pip install -r requirements.txt
python framely_bridge.py`}
              </pre>
            </div>

            <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--status-success)]/10 border border-[var(--status-success)]/30 flex items-start gap-2.5 text-[11px] text-[var(--status-success-text)]">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-[var(--text-primary)]">
                  Localhost-Only &amp; Shortcut-Only Privacy
                </p>
                <p className="text-[var(--text-secondary)]">
                  Binds strictly to <code className="text-[var(--text-primary)]">ws://127.0.0.1:48123</code>{' '}
                  and ignores plain unmodified keystrokes — only{' '}
                  <code className="text-[var(--text-primary)]">Ctrl/Cmd/Alt</code> chords are captured.
                </p>
              </div>
            </div>

            {bridgeSnap.lastError && bridgeSnap.status === 'disconnected' && (
              <p className="text-[11px] text-[var(--status-warning-text)]">{bridgeSnap.lastError}</p>
            )}
          </>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-[var(--divider-subtle)]">
          <span className="inline-flex items-center gap-1.5 text-[var(--status-success-text)]">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Localhost / extension messaging only
          </span>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="px-4 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-medium cursor-pointer transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </Dialog>
  );
}
