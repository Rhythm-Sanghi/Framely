import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Cpu,
  Download,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { detectAiCapabilities, type LocalAiCapabilities } from '../../engine/ai/capabilities';
import { DEFERRED_AI_CAPABILITIES, type AiModelId } from '../../engine/ai/modelRegistry';
import { classifyLocalAiError } from '../../engine/ai/taskRunner';
import {
  cancelAiModelDownload,
  inspectLocalAiModels,
  installAiModel,
  removeAiModel,
  type AiModelDownloadProgress,
  type AiModelStatusSnapshot,
} from '../../engine/storage/aiModelCache';
import { useProjectStore } from '../../store/useProjectStore';
import { Button, Dialog, Progress } from '../ui';

const FRIENDLY_LABELS: Record<AiModelId, { title: string; subtitle: string; modelTag: string }> = {
  'whisper-tiny-en': {
    title: 'English Captions',
    subtitle: 'Fast automatic speech captions and transcript word timing.',
    modelTag: 'Whisper Tiny',
  },
  'whisper-base': {
    title: 'Multilingual Captions',
    subtitle: 'Higher-accuracy captions for English, Hindi, Spanish, French, and German.',
    modelTag: 'Whisper Base',
  },
  'mediapipe-selfie-segmenter': {
    title: 'Background Effects',
    subtitle: 'Blur, replace, or remove your camera backdrop during playback and export.',
    modelTag: 'MediaPipe Selfie Segmenter',
  },
  'tesseract-eng': {
    title: 'Privacy Detection',
    subtitle: 'Find emails, numbers, and sensitive text on screen to add blur masks.',
    modelTag: 'Tesseract OCR',
  },
};

function formatBytesMb(bytes: number): string {
  if (bytes <= 0) return '0 MB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function LocalAiModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const addToast = useProjectStore((s) => s.addToast);
  const [caps, setCaps] = useState<LocalAiCapabilities | null>(null);
  const [models, setModels] = useState<AiModelStatusSnapshot[]>([]);
  const [progressById, setProgressById] = useState<Partial<Record<AiModelId, AiModelDownloadProgress>>>({});
  const [errorsById, setErrorsById] = useState<Partial<Record<AiModelId, string>>>({});
  const [busyId, setBusyId] = useState<AiModelId | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async (forceCaps = false) => {
    setLoading(true);
    try {
      const [c, m] = await Promise.all([
        detectAiCapabilities({ forceRefresh: forceCaps }),
        inspectLocalAiModels(),
      ]);
      setCaps(c);
      setModels(m);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void refresh(false);
  }, [open, refresh]);

  const handleInstall = async (modelId: AiModelId) => {
    setErrorsById((prev) => ({ ...prev, [modelId]: undefined }));
    setBusyId(modelId);
    try {
      await installAiModel(modelId, {
        onProgress: (prog) => {
          setProgressById((prev) => ({ ...prev, [modelId]: prog }));
        },
      });
      await refresh(false);
      addToast('Downloaded for offline use', 'success');
    } catch (err) {
      const classified = classifyLocalAiError(err);
      if (classified.kind !== 'cancelled') {
        setErrorsById((prev) => ({ ...prev, [modelId]: classified.message }));
        // The card announces errors inline. A second persistent alert would
        // cover the dialog close button on smaller screens.
        if (!useProjectStore.getState().isAiModelsModalOpen) {
          addToast(classified.message, 'error');
        }
      } else {
        addToast('Model download cancelled', 'info');
      }
      await refresh(false);
    } finally {
      setBusyId((prev) => (prev === modelId ? null : prev));
      setProgressById((prev) => ({ ...prev, [modelId]: undefined }));
    }
  };

  const handleRemove = async (modelId: AiModelId, name: string) => {
    setBusyId(modelId);
    try {
      const { removedEntries } = await removeAiModel(modelId);
      setErrorsById((prev) => ({ ...prev, [modelId]: undefined }));
      await refresh(false);
      addToast(
        removedEntries > 0
          ? `Removed downloaded data for ${name}. Your projects are untouched.`
          : `No downloaded data found for ${name}.`,
        'info'
      );
    } finally {
      setBusyId(null);
    }
  };

  if (!open) return null;

  const totalCachedBytes = models.reduce((sum, m) => sum + m.cachedBytes, 0);
  const readyCount = models.filter((m) => m.offlineReady).length;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="On-Device Intelligence"
      description="Features run locally on your device. Packs download only when you choose, then work offline without uploading your media."
      closeLabel="Close local AI settings"
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-3.5 text-xs" data-testid="local-ai-modal">
        {/* Clean Consumer Status Summary */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-4 h-4 text-[var(--text-accent)] shrink-0" strokeWidth={1.75} />
            <span className="text-[13px] font-medium text-[var(--text-primary)]">
              {readyCount > 0
                ? `${readyCount} feature${readyCount === 1 ? '' : 's'} ready offline (${formatBytesMb(totalCachedBytes)})`
                : 'Ready to download on demand'}
            </span>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
            {caps && !caps.online && (
              <span className="inline-flex items-center gap-1 text-[var(--status-warning-text)]">
                <WifiOff className="w-3 h-3" /> Offline
              </span>
            )}
            {caps && caps.storageAvailableBytes !== null && (
              <span className="tabular-nums">
                {(caps.storageAvailableBytes / 1024 ** 3).toFixed(1)} GB available
              </span>
            )}
          </div>
        </div>

        {/* Plain-Language Optional Feature Catalog */}
        <div className="space-y-2 max-h-[46vh] overflow-y-auto pr-0.5">
          {models.map((item) => {
            const { descriptor } = item;
            const friendly = FRIENDLY_LABELS[descriptor.id];
            const prog = progressById[descriptor.id];
            const errMsg = errorsById[descriptor.id];
            const isDownloading = item.state === 'downloading' || busyId === descriptor.id;

            return (
              <div
                key={descriptor.id}
                data-testid={`ai-model-card-${descriptor.id}`}
                className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="space-y-0.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-medium text-[var(--text-primary)]">
                        {friendly.title}
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                        {descriptor.approxSizeLabel}
                      </span>
                      {item.offlineReady && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[var(--status-success-text)]">
                          <CheckCircle2 className="w-3 h-3" /> Offline ready
                        </span>
                      )}
                    </div>
                    <p className="text-[12px] text-[var(--text-secondary)] leading-snug">
                      {friendly.subtitle}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isDownloading ? (
                      <Button
                        variant="danger"
                        size="sm"
                        className="min-h-9"
                        iconLeft={<X className="w-3.5 h-3.5" />}
                        onClick={() => cancelAiModelDownload(descriptor.id)}
                      >
                        Cancel
                      </Button>
                    ) : item.offlineReady ? (
                      <Button
                        variant="subtle"
                        size="sm"
                        className="min-h-9"
                        data-testid={`remove-ai-model-${descriptor.id}`}
                        iconLeft={<Trash2 className="w-3.5 h-3.5" />}
                        onClick={() => void handleRemove(descriptor.id, friendly.title)}
                      >
                        Remove
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="min-h-9"
                        data-testid={`install-ai-model-${descriptor.id}`}
                        iconLeft={<Download className="w-3.5 h-3.5" />}
                        onClick={() => void handleInstall(descriptor.id)}
                      >
                        {errMsg ? 'Retry' : 'Download'}
                      </Button>
                    )}
                  </div>
                </div>

                {prog && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                      <span className="truncate">{prog.statusText}</span>
                      <span className="font-mono tabular-nums">
                        {prog.percent !== null ? `${prog.percent}%` : formatBytesMb(prog.loadedBytes)}
                      </span>
                    </div>
                    <Progress value={prog.percent ?? 20} />
                  </div>
                )}

                {errMsg && (
                  <p role="alert" className="text-[12px] text-[var(--status-error-text)] leading-snug">{errMsg}</p>
                )}
              </div>
            );
          })}
        </div>

        {/* Collapsible Technical & Runtime Details */}
        <details
          data-testid="ai-technical-details"
          className="group rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
        >
          <summary className="flex items-center justify-between gap-2 px-3 py-2 cursor-pointer list-none text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] select-none">
            <span className="inline-flex items-center gap-1.5">
              <ChevronRight className="w-3.5 h-3.5 transition-transform group-open:rotate-90" />
              Technical details &amp; device runtime
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">Versions, hashes &amp; limits</span>
          </summary>

          <div className="px-3 pb-3 pt-1.5 border-t border-[var(--divider-subtle)] space-y-2.5 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                <Cpu className="w-3.5 h-3.5 text-[var(--text-accent)]" strokeWidth={1.75} />
                Detected Device &amp; Browser Runtime
              </span>
              <Button
                variant="ghost"
                size="sm"
                loading={loading}
                iconLeft={!loading ? <RefreshCw className="w-3 h-3" /> : undefined}
                onClick={() => void refresh(true)}
              >
                Re-check
              </Button>
            </div>
            {caps && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-mono tabular-nums text-[var(--text-secondary)]">
                <div>WASM / SIMD: {caps.wasm ? 'Ready' : 'No'} · {caps.wasmSimd ? 'SIMD' : 'Scalar'}</div>
                <div>Speech Backend: {caps.speechBackend === 'webgpu' ? 'WebGPU + WASM' : caps.speechBackend.toUpperCase()}</div>
                <div>Vision Backend: {caps.visionBackend === 'webgpu-or-webgl' ? 'GPU Delegate / WebGL' : caps.visionBackend}</div>
                <div>CPU Threads: {caps.hardwareConcurrency ?? 'n/a'}{caps.deviceMemoryGb ? ` · ~${caps.deviceMemoryGb} GB hint` : ''}</div>
                <div>Cache Storage: {caps.cacheStorage ? `Ready (${formatBytesMb(totalCachedBytes)} models)` : 'Unavailable'}</div>
                <div>Quota Est.: {caps.storageAvailableBytes !== null ? `${(caps.storageAvailableBytes / 1024 ** 3).toFixed(1)} GB free` : 'n/a'}</div>
              </div>
            )}

            <div className="space-y-1.5 pt-1 border-t border-[var(--divider-subtle)]">
              {models.map(({ descriptor, cachedBytes }) => (
                <div key={descriptor.id} className="font-mono text-[10px] text-[var(--text-muted)] space-y-0.5">
                  <div className="text-[var(--text-secondary)]">
                    {FRIENDLY_LABELS[descriptor.id].modelTag} ({descriptor.name})
                  </div>
                  <div>
                    {descriptor.version} · {descriptor.license} · {descriptor.backendLabel}
                  </div>
                  <div className="flex flex-wrap gap-3">
                    {descriptor.sha256 && (
                      <span>SHA-256 pinned ({descriptor.sha256.slice(0, 12)}…)</span>
                    )}
                    {cachedBytes > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <HardDrive className="w-3 h-3" /> Cached: {formatBytesMb(cachedBytes)}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="p-2 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[var(--text-muted)] leading-relaxed">
              <strong className="text-[var(--text-secondary)]">Translation availability:</strong>{' '}
              {DEFERRED_AI_CAPABILITIES[0].name} is intentionally omitted from local browser downloads ({DEFERRED_AI_CAPABILITIES[0].reason}). Removing cached models never affects your saved projects or source recordings.
            </div>
          </div>
        </details>
      </div>
    </Dialog>
  );
}
