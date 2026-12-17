import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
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
      addToast('Optional AI model cached locally for offline use.', 'success');
    } catch (err) {
      const classified = classifyLocalAiError(err);
      if (classified.kind !== 'cancelled') {
        setErrorsById((prev) => ({ ...prev, [modelId]: classified.message }));
        addToast(classified.message, 'error');
      } else {
        addToast('Model download cancelled.', 'info');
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
          ? `Removed cached files for ${name}. Project media untouched.`
          : `No cached files found for ${name}.`,
        'info'
      );
    } finally {
      setBusyId(null);
    }
  };

  if (!open) return null;

  const totalCachedBytes = models.reduce((sum, m) => sum + m.cachedBytes, 0);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Local AI Capabilities & Models"
      description="All inference executes strictly on your device. First-time model downloads require internet access; once cached, models run offline without uploading audio, video, or transcripts."
      closeLabel="Close local AI settings"
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4 text-xs" data-testid="local-ai-modal">
        {/* Detected Runtime Capabilities */}
        <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2">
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
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] font-mono tabular-nums text-[var(--text-secondary)]">
              <div>
                WASM / SIMD: {caps.wasm ? 'Ready' : 'No'} · {caps.wasmSimd ? 'SIMD' : 'Scalar'}
              </div>
              <div>
                Speech Backend: {caps.speechBackend === 'webgpu' ? 'WebGPU + WASM' : caps.speechBackend.toUpperCase()}
              </div>
              <div>
                Vision Backend: {caps.visionBackend === 'webgpu-or-webgl' ? 'GPU Delegate / WebGL' : caps.visionBackend}
              </div>
              <div>
                CPU Threads: {caps.hardwareConcurrency ?? 'n/a'}{caps.deviceMemoryGb ? ` · ~${caps.deviceMemoryGb} GB hint` : ''}
              </div>
              <div>
                Cache Storage: {caps.cacheStorage ? `Ready (${formatBytesMb(totalCachedBytes)} models)` : 'Unavailable'}
              </div>
              <div>
                Quota Est.: {caps.storageAvailableBytes !== null ? `${(caps.storageAvailableBytes / (1024 ** 3)).toFixed(1)} GB free` : 'n/a'}
              </div>
            </div>
          )}
        </div>

        {/* Optional Pinned Model Catalog */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-medium text-[var(--text-primary)]">
              Optional On-Demand Models (No Automatic Background Downloads)
            </span>
            {caps && !caps.online && (
              <span className="inline-flex items-center gap-1 text-[11px] text-[var(--status-warning-text)]">
                <WifiOff className="w-3 h-3" /> Offline
              </span>
            )}
          </div>

          <div className="space-y-2 max-h-[42vh] overflow-y-auto pr-1">
            {models.map((item) => {
              const { descriptor } = item;
              const prog = progressById[descriptor.id];
              const errMsg = errorsById[descriptor.id];
              const isDownloading = item.state === 'downloading' || busyId === descriptor.id;

              return (
                <div
                  key={descriptor.id}
                  data-testid={`ai-model-card-${descriptor.id}`}
                  className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-[var(--text-primary)]">{descriptor.name}</span>
                        <span className="px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[10px] font-mono text-[var(--text-secondary)]">
                          {descriptor.approxSizeLabel}
                        </span>
                        {item.offlineReady && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--status-success)]/15 text-[10px] text-[var(--status-success-text)]">
                            <CheckCircle2 className="w-3 h-3" /> Offline ready
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)]">{descriptor.purpose}</p>
                      <p className="text-[10px] font-mono text-[var(--text-muted)]">
                        {descriptor.version} · {descriptor.license} · {descriptor.backendLabel}
                      </p>
                      {descriptor.sha256 && (
                        <p className="inline-flex items-center gap-1 text-[10px] font-mono text-[var(--text-muted)]">
                          <ShieldCheck className="w-3 h-3 text-[var(--text-accent)] shrink-0" />
                          <span>SHA-256 verified ({descriptor.sha256.slice(0, 12)}…)</span>
                        </p>
                      )}
                      {item.cachedBytes > 0 && (
                        <p className="inline-flex items-center gap-1 text-[10px] font-mono text-[var(--text-muted)] pl-2">
                          <HardDrive className="w-3 h-3 shrink-0" />
                          <span>Cached: {formatBytesMb(item.cachedBytes)}</span>
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isDownloading ? (
                        <Button
                          variant="danger"
                          size="sm"
                          iconLeft={<X className="w-3 h-3" />}
                          onClick={() => cancelAiModelDownload(descriptor.id)}
                        >
                          Cancel
                        </Button>
                      ) : item.offlineReady ? (
                        <Button
                          variant="subtle"
                          size="sm"
                          data-testid={`remove-ai-model-${descriptor.id}`}
                          iconLeft={<Trash2 className="w-3 h-3" />}
                          onClick={() => void handleRemove(descriptor.id, descriptor.name)}
                        >
                          Remove
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          data-testid={`install-ai-model-${descriptor.id}`}
                          iconLeft={<Download className="w-3 h-3" />}
                          onClick={() => void handleInstall(descriptor.id)}
                        >
                          {errMsg ? 'Retry' : 'Download'}
                        </Button>
                      )}
                    </div>
                  </div>

                  {prog && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-[10px] font-mono text-[var(--text-muted)]">
                        <span className="truncate">{prog.statusText}</span>
                        <span>{prog.percent !== null ? `${prog.percent}%` : formatBytesMb(prog.loadedBytes)}</span>
                      </div>
                      <Progress value={prog.percent ?? 20} />
                    </div>
                  )}

                  {errMsg && (
                    <p className="text-[11px] text-[var(--status-error-text)] leading-snug">{errMsg}</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Deferred Local Translation Honesty Note */}
        <div className="p-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)]/60 border border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)] leading-relaxed">
          <strong className="text-[var(--text-secondary)]">Deferred AI Capabilities:</strong>{' '}
          {DEFERRED_AI_CAPABILITIES[0].name} — {DEFERRED_AI_CAPABILITIES[0].reason} Deleting models never touches your IndexedDB projects or original recordings.
        </div>
      </div>
    </Dialog>
  );
}
