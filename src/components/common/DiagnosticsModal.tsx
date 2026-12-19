import { useEffect, useState } from 'react';
import { Activity, Bug, CheckCircle2, Copy, Lightbulb, XCircle } from 'lucide-react';
import { APP_LABEL } from '../../config/appVersion';
import { buildGitHubIssueUrl } from '../../config/support';
import { getStorageEstimate } from '../../db/database';
import { getBrowserCapabilities } from '../../engine/capture/capabilities';
import {
  getLastSessionDiagnostics,
  type RecordingDiagnosticsSnapshot,
} from '../../engine/capture/captureEngine';
import { getAiModelCacheSummary } from '../../engine/storage/aiModelCache';
import { formatAuditBytes, getNetworkAuditSnapshot } from '../../engine/storage/networkAudit';
import { useProjectStoreBase as useProjectStore } from '../../store/useProjectStoreBase';
import { Dialog } from '../ui';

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
  const [lastRecordingDiag, setLastRecordingDiag] = useState<RecordingDiagnosticsSnapshot | null>(null);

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

      const caps = getBrowserCapabilities();
      const hasDocPip = caps.hasDocPip;
      const hasOpfs =
        typeof navigator !== 'undefined' &&
        Boolean(navigator.storage && 'getDirectory' in navigator.storage);

      const [est, aiCache] = await Promise.all([getStorageEstimate(), getAiModelCacheSummary()]);
      const usedMb = (est.usageBytes / (1024 * 1024)).toFixed(1);
      const quotaGb = est.quotaBytes ? (est.quotaBytes / (1024 * 1024 * 1024)).toFixed(1) : 'n/a';

      if (cancelled) return;
      setStorageText(`${usedMb} MB used / ${quotaGb} GB quota`);
      const audit = getNetworkAuditSnapshot();
      const lastRec = getLastSessionDiagnostics();
      setLastRecordingDiag(lastRec);
      setChecks([
        {
          label: 'Zero-Upload Network Audit (HTTP)',
          ok: audit.active && audit.uploadedBytes === 0,
          detail: `${formatAuditBytes(audit.uploadedBytes)} uploaded via fetch/XHR (${audit.externalFetchHosts.length} external AI/CDN hosts)`,
        },
        {
          label: 'Screen / Camera / Mic Capture',
          ok: caps.canRecordAny,
          detail: caps.canRecordScreen
            ? 'Screen + Camera + Mic Ready'
            : caps.canRecordCamera
            ? 'Camera + Mic Ready (Screen capture unsupported)'
            : 'Unavailable in this browser context',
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
        ...(lastRec
          ? [
              {
                label: 'Last Recording Session Quality',
                ok: !lastRec.interrupted,
                detail: `${lastRec.mode.toUpperCase()} · Requested ${lastRec.requestedPreset} · Negotiated ${lastRec.negotiatedWidth ?? '?'}x${lastRec.negotiatedHeight ?? '?'}${lastRec.negotiatedFps ? ` @ ${lastRec.negotiatedFps}fps` : ''} · ${(lastRec.durationMs / 1000).toFixed(1)}s · ${lastRec.chunkCount} chunks${lastRec.interrupted ? ' (interrupted)' : ''}`,
              },
            ]
          : []),
      ]);
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  const buildPayloadJson = () =>
    JSON.stringify(
      {
        app: APP_LABEL,
        timestamp: new Date().toISOString(),
        userAgent: navigator.userAgent,
        crossOriginIsolated: Boolean(self.crossOriginIsolated),
        storage: storageText,
        lastRecording: lastRecordingDiag,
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
    addToast('Copied diagnostics debug report to clipboard.', 'success');
  };

  const bugReportHref = buildGitHubIssueUrl('bug', buildPayloadJson());
  const featureRequestHref = buildGitHubIssueUrl('feature');

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Local Engine Diagnostics"
      description="Browser codec, GPU, storage, and local request audit"
      closeLabel="Close diagnostics"
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-3 text-xs">
        {checks.map((item) => (
          <div
            key={item.label}
            className="flex flex-col gap-1 px-3 py-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
          >
            <div className="flex items-center gap-2">
              {item.ok ? (
                <CheckCircle2 className="w-4 h-4 text-[var(--status-success-text)] shrink-0" />
              ) : (
                <XCircle className="w-4 h-4 text-[var(--status-warning-text)] shrink-0" />
              )}
              <span className="font-medium text-[var(--text-primary)]">{item.label}</span>
            </div>
            <span className="pl-6 text-[11px] font-mono tabular-nums text-[var(--text-secondary)] break-words">
              {item.detail}
            </span>
          </div>
        ))}

        <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
          <div className="flex items-center gap-2">
            <a
              href={bugReportHref}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-medium transition-colors"
            >
              <Bug className="w-3 h-3 text-[var(--status-danger-text)]" />
              Report Bug
            </a>
            <a
              href={featureRequestHref}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-medium transition-colors"
            >
              <Lightbulb className="w-3 h-3 text-[var(--status-warning-text)]" />
              Request Feature
            </a>
          </div>
          <button
            type="button"
            onClick={handleCopyReport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--action-primary)]/18 hover:bg-[var(--action-primary)]/28 border border-[var(--action-primary)]/40 text-[var(--text-primary)] font-medium cursor-pointer transition-colors"
          >
            <Copy className="w-3.5 h-3.5 text-[var(--text-accent)]" />
            Copy Debug Report
          </button>
        </div>

        <div className="pt-1 flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
          <Activity className="w-3.5 h-3.5 text-[var(--status-success-text)] shrink-0" />
          <span>HTTP audit tracks fetch, XHR, and sendBeacon payloads on this origin.</span>
        </div>
      </div>
    </Dialog>
  );
}
