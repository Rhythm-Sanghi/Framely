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
  KeyRound,
  AlertCircle,
} from 'lucide-react';
import {
  desktopBridgeClient,
  type DesktopBridgeSnapshot,
} from '../../engine/capture/desktopBridgeClient';
import { useProjectStoreBase as useProjectStore } from '../../store/useProjectStoreBase';
import { Dialog } from '../ui';

export function ExtensionModal() {
  const open = useProjectStore((s) => s.isExtensionModalOpen);
  const setOpen = useProjectStore((s) => s.setExtensionModalOpen);
  const addToast = useProjectStore((s) => s.addToast);

  const [tab, setTab] = useState<'extension' | 'desktop'>('extension');
  const [pairingCode, setPairingCode] = useState('');
  const [bridgeSnap, setBridgeSnap] = useState<DesktopBridgeSnapshot>(() =>
    desktopBridgeClient.getSnapshot()
  );

  useEffect(() => {
    return desktopBridgeClient.subscribe(setBridgeSnap);
  }, []);

  if (!open) return null;

  const handlePairAndConnect = async () => {
    const clean = pairingCode.trim().toUpperCase();
    if (!clean) {
      addToast('Enter the pairing code shown in your framely_bridge.py terminal.', 'info');
      return;
    }
    const ok = await desktopBridgeClient.connect(clean, bridgeSnap.keyboardOptIn);
    if (ok) {
      const snap = desktopBridgeClient.getSnapshot();
      setPairingCode('');
      addToast(
        `Desktop Bridge paired (${snap.info?.screenWidth ?? 1920}x${snap.info?.screenHeight ?? 1080})`,
        'success'
      );
    } else {
      addToast(
        desktopBridgeClient.getSnapshot().lastError ||
          'Start framely_bridge.py locally and enter its current pairing code.',
        'info'
      );
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      title="Cursor Tracking Companions"
      description="Optional local companions for recording-scoped cursor and opt-in shortcut telemetry"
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
            className={`min-h-9 py-2 px-2 rounded-[var(--radius-sm)] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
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
            className={`min-h-9 py-2 px-2 rounded-[var(--radius-sm)] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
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
              Optional companion for supported browsers when recording{' '}
              <strong className="text-[var(--text-primary)]">browser tabs and SaaS apps</strong>.
              Uses <strong className="text-[var(--text-primary)]">activeTab</strong> by default
              (cursor-only until you opt into shortcuts in the extension popup). Idle pages receive
              zero injected scripts.
            </p>

            <a
              href="/downloads/cursor-companion-extension.zip"
              download="cursor-companion-extension.zip"
              className="w-full min-h-10 py-2.5 px-4 rounded-[var(--radius-sm)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Download className="w-4 h-4" />
              Download Companion Extension v2.1.1 (.zip)
            </a>

            <div className="space-y-2.5">
              <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-start gap-3">
                <ToggleRight className="w-4 h-4 text-[var(--text-accent)] shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-[var(--text-primary)]">
                    1. Replace Older Copies &amp; Unzip
                  </p>
                  <p className="text-[var(--text-secondary)]">
                    Previously installed v2.1.0 extensions do not auto-update — remove the older copy,
                    extract the v2.1.1 ZIP, and open{' '}
                    <code className="px-1.5 py-0.5 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                      chrome://extensions
                    </code>{' '}
                    with <strong className="text-[var(--text-primary)]">Developer mode</strong> enabled.
                  </p>
                </div>
              </div>

              <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-start gap-3">
                <FolderOpen className="w-4 h-4 text-[var(--text-accent)] shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-[var(--text-primary)]">
                    2. Authorize Active Tab or Cross-Tab Recording
                  </p>
                  <p className="text-[var(--text-secondary)]">
                    <strong className="text-[var(--text-primary)]">activeTab</strong> tracks only the tab
                    you click Start from. To follow tab switches mid-recording, click{' '}
                    <strong className="text-[var(--text-primary)]">Enable Cross-Tab Tracking Permission</strong>{' '}
                    inside the extension popup.
                  </p>
                </div>
              </div>

              <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-start gap-3">
                <Sparkles className="w-4 h-4 text-[var(--status-success-text)] shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-[var(--text-primary)]">
                    3. Strict Typing &amp; AltGr Privacy
                  </p>
                  <p className="text-[var(--text-secondary)]">
                    Inputs, textareas, password fields, Shadow DOM editables, and{' '}
                    <code className="text-[var(--text-primary)]">AltGr</code> typing are suppressed.
                    Listeners tear down immediately when recording stops.
                  </p>
                </div>
              </div>
            </div>
          </>
        ) : (
          <>
            <p>
              Optional local bridge for{' '}
              <strong className="text-[var(--text-primary)]">
                VS Code, Terminal, Blender, Figma Desktop, or PowerPoint
              </strong>
              . Connects strictly over loopback{' '}
              <code className="text-[var(--text-primary)]">127.0.0.1:48123</code> and requires a
              one-time terminal Pairing Code before any capture starts.
            </p>

            <a
              href="/downloads/framely-desktop-bridge.zip"
              download="framely-desktop-bridge.zip"
              className="w-full min-h-10 py-2.5 px-3 rounded-[var(--radius-sm)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Download className="w-4 h-4" />
              Download Desktop Bridge v2.1.1 (.zip)
            </a>

            <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1.5">
              <div className="flex items-center gap-1.5 text-[var(--text-primary)] font-medium">
                <Terminal className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                <span>Local Launch (Cursor-Only by Default)</span>
              </div>
              <pre className="text-[11px] font-mono text-[var(--text-primary)] overflow-x-auto leading-relaxed">
{`pip install -r requirements.txt
python framely_bridge.py`}
              </pre>
              <p className="text-[11px] text-[var(--text-muted)]">
                Pass <code className="text-[var(--text-primary)]">--enable-shortcuts</code> to also allow
                opt-in shortcut keycaps. Replace any older v1.0.0 / v2.1.0 copy manually.
              </p>
            </div>

            <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2.5">
              <div className="flex flex-col sm:flex-row gap-2">
                <label className="sr-only" htmlFor="bridge-pairing-code">
                  Desktop Bridge Pairing Code
                </label>
                <div className="relative flex-1">
                  <KeyRound className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="bridge-pairing-code"
                    type="text"
                    value={pairingCode}
                    onChange={(e) => setPairingCode(e.target.value.toUpperCase())}
                    placeholder="Pairing code (e.g. ABCD-EF23)"
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full min-h-9 pl-8 pr-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-panel)] border border-[var(--border-default)] text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handlePairAndConnect()}
                  disabled={bridgeSnap.status === 'connecting'}
                  className="min-h-9 px-3.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-default)] text-[var(--text-primary)] font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors shrink-0"
                >
                  {bridgeSnap.status === 'connecting' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--text-accent)]" />
                  ) : (
                    <PlugZap className="w-3.5 h-3.5 text-[var(--status-success-text)]" />
                  )}
                  {bridgeSnap.status === 'paired'
                    ? `Paired · ${bridgeSnap.info?.screenWidth ?? 1920}x${bridgeSnap.info?.screenHeight ?? 1080}`
                    : 'Pair & Connect'}
                </button>
              </div>

              <label className="flex items-start gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={bridgeSnap.keyboardOptIn}
                  onChange={(e) => desktopBridgeClient.setKeyboardOptIn(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Enable allowlisted shortcut overlays (off by default — requires{' '}
                  <code className="text-[var(--text-primary)]">--enable-shortcuts</code>; suppresses{' '}
                  <code className="text-[var(--text-primary)]">AltGr</code> &amp; raw typing)
                </span>
              </label>
            </div>

            <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--status-success)]/10 border border-[var(--status-success)]/30 flex items-start gap-2.5 text-[11px] text-[var(--status-success-text)]">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-[var(--text-primary)]">
                  Verified Origin, Lease Expiry &amp; Auto-Revocation
                </p>
                <p className="text-[var(--text-secondary)]">
                  Stopping recording or closing the tab revokes capture authorization and rotates the
                  pairing code. Tokens are never logged or saved in URLs or project files.
                </p>
              </div>
            </div>

            {bridgeSnap.lastError && bridgeSnap.status !== 'paired' && (
              <p className="text-[11px] text-[var(--status-warning-text)] flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{bridgeSnap.lastError}</span>
              </p>
            )}
          </>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-[var(--divider-subtle)]">
          <span className="inline-flex items-center gap-1.5 text-[var(--status-success-text)]">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Verified origin &amp; recording-scoped only
          </span>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="min-h-9 px-4 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-medium cursor-pointer transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </Dialog>
  );
}
