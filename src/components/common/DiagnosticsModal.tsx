import { useEffect, useState } from 'react';
import { Activity, Bug, CheckCircle2, Copy, Lightbulb, X, XCircle } from 'lucide-react';
import { APP_LABEL } from '../../config/appVersion';
import { buildGitHubIssueUrl } from '../../config/support';
import { getStorageEstimate } from '../../db/database';
import { getAiModelCacheSummary } from '../../engine/storage/aiModelCache';
import { formatAuditBytes, getNetworkAuditSnapshot } from '../../engine/storage/networkAudit';
import { useProjectStore } from '../../store/useProjectStore';

interface DiagCheck {
  label: string;
  ok: boolean;
  detail: string;
}

export function DiagnosticsModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const addToast = useProjectStore((s) => s.addToast);
  const [checks, setChecks] = useState<DiagCheck[]>([]);
  const [storageText, setStorageText] = useState('Checking...');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    const run = async () => {
      let hasWebCodecs = false;
      if (typeof VideoEncoder !== 'undefined') {
        try {
          const { isWebCodecsSupported } = await import('../../engine/export/webcodecsExporter');
          hasWebCodecs = await isWebCodecsSupported('1080p', 60);
        } catch {
          hasWebCodecs = false;
        }
      }

      let hasWebGpu = false;
      try {
        const nav = navigator as Navigator & { gpu?: { requestAdapter?: () => Promise<unknown> } };
        if (nav.gpu?.requestAdapter) {
          hasWebGpu = Boolean(await nav.gpu.requestAdapter());
        }
      } catch {
        hasWebGpu = false;
      }

      let hasWebGl2 = false;
      try {
        const c = document.createElement('canvas');
        hasWebGl2 = Boolean(c.getContext('webgl2'));
      } catch {
        hasWebGl2 = false;
      }

      const hasDocPip = 'documentPictureInPicture' in window;
      const hasOpfs =
        typeof navigator !== 'undefined' &&
        Boolean(navigator.storage && 'getDirectory' in navigator.storage);

      const [est, aiCache] = await Promise.all([getStorageEstimate(), getAiModelCacheSummary()]);
      const usedMb = (est.usageBytes / (1024 * 1024)).toFixed(1);
      const quotaGb = est.quotaBytes ? (est.quotaBytes / (1024 * 1024 * 1024)).toFixed(1) : 'n/a';

      if (cancelled) return;
      setStorageText(`${usedMb} MB used / ${quotaGb} GB quota`);
      const audit = getNetworkAuditSnapshot();
      setChecks([
        {
          label: 'Zero-Upload Network Audit (HTTP)',
          ok: audit.active && audit.uploadedBytes === 0,
          detail: `${formatAuditBytes(audit.uploadedBytes)} uploaded via fetch/XHR (${audit.externalFetchHosts.length} external AI/CDN hosts)`,
        },
        {
          label: 'WebCodecs H.264 (1080p60 MP4)',
          ok: hasWebCodecs,
          detail: hasWebCodecs ? 'Hardware/Software Ready' : 'Using WebM Fallback',
        },
        {
          label: 'WebGPU (Whisper AI Transcription)',
          ok: hasWebGpu,
          detail: hasWebGpu ? 'GPU Adapter Active' : 'Using Single-Thread WASM',
        },
        {
          label: 'Optional AI Model Cache',
          ok: aiCache.hasCacheApi,
          detail: aiCache.whisperCached
            ? `${aiCache.entryCount} cached files (offline ready)`
            : 'Not downloaded (on-demand only)',
        },
        {
          label: 'WebGL2 (3D Perspective Tilt)',
          ok: hasWebGl2,
          detail: hasWebGl2 ? 'Accelerated Shader Ready' : 'Using 2D Affine Fallback',
        },
        {
          label: 'Document PiP (Teleprompter)',
          ok: hasDocPip,
          detail: hasDocPip ? 'Floating Window Supported' : 'Using In-Tab Overlay',
        },
        {
          label: 'OPFS / IndexedDB Local Storage',
          ok: typeof indexedDB !== 'undefined',
          detail: hasOpfs ? `IndexedDB + OPFS (${usedMb} MB used)` : `IndexedDB (${usedMb} MB used)`,
        },
      ]);
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const buildPayloadJson = () =>
    JSON.stringify(
      {
        app: APP_LABEL,
        timestamp: new Date().toISOString(),
        userAgent: navigator.userAgent,
        crossOriginIsolated: Boolean(self.crossOriginIsolated),
        storage: storageText,
        checks,
      },
      null,
      2
    );

  const handleCopyReport = () => {
    const text = buildPayloadJson();
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
    addToast('Copied diagnostics debug report to clipboard!', 'success');
  };

  const bugReportHref = buildGitHubIssueUrl('bug', buildPayloadJson());
  const featureRequestHref = buildGitHubIssueUrl('feature');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="diagnostics-modal-title"
        className="w-full max-w-md max-h-[90vh] rounded-2xl bg-[#18181B] border border-[#27272A] shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#27272A] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-400" />
            <h2 id="diagnostics-modal-title" className="text-sm font-semibold text-zinc-100">
              Local Engine Diagnostics
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close diagnostics"
            className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-xs overflow-y-auto">
          {checks.map((item) => (
            <div
              key={item.label}
              className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800"
            >
              <div className="flex items-center gap-2 min-w-0">
                {item.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 text-amber-400 shrink-0" />
                )}
                <span className="font-medium text-zinc-200 truncate">{item.label}</span>
              </div>
              <span className="text-[11px] font-mono text-zinc-400 shrink-0">{item.detail}</span>
            </div>
          ))}

          <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
            <div className="flex items-center gap-2">
              <a
                href={bugReportHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 font-medium"
              >
                <Bug className="w-3 h-3 text-rose-400" />
                Report Bug
              </a>
              <a
                href={featureRequestHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 font-medium"
              >
                <Lightbulb className="w-3 h-3 text-amber-400" />
                Request Feature
              </a>
            </div>
            <button
              onClick={handleCopyReport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/40 text-indigo-200 font-medium cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              Copy Debug Report
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
