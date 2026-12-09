import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  Video,
  Upload,
  Trash2,
  FolderOpen,
  ShieldCheck,
  Clock,
  Film,
  Loader2,
  HardDrive,
  AlertTriangle,
  X,
  Puzzle,
  PlayCircle,
  MonitorDown,
  WifiOff,
  Activity,
  RotateCcw,
  Share2,
  Copy,
  Check,
} from 'lucide-react';
import type { Project } from '../../types/project';
import { buildGitHubIssueUrl, SUPPORT_CONFIG } from '../../config/support';
import { BrandLockup, BrandSymbol } from '../brand';
import { BentoFeatureGrid } from './BentoFeatureGrid';
import { ComparisonTable } from './ComparisonTable';
import {
  cleanupOrphanedStorage,
  clearSessionChunks,
  deleteProjectAndMedia,
  getStorageEstimate,
  listOrphanedRecordingSessions,
  listProjects,
  saveProject,
  type OrphanedRecordingSession,
} from '../../db/database';
import { subscribeDataSync } from '../../db/recordingSessionLocks';
import { recoverOrphanedRecordingSession } from '../../engine/capture/captureEngine';
import { importVideoFile } from '../../engine/capture/mediaImport';
import { createInteractiveDemoProject } from '../../engine/demo/demoProjectGenerator';
import { applySharedPresetToProject } from '../../engine/presets/presetUrlCodec';
import { importFramelyArchive } from '../../engine/storage/projectArchive';
import {
  formatAuditBytes,
  getNetworkAuditSnapshot,
  subscribeNetworkAudit,
} from '../../engine/storage/networkAudit';
import { usePwaInstall } from '../../hooks/usePwaInstall';
import { usePresetsStore } from '../../store/usePresetsStore';
import { getEditedDurationMs, useProjectStore } from '../../store/useProjectStore';
import { DiagnosticsModal } from '../common/DiagnosticsModal';
import { BeforeAfterSlider } from './BeforeAfterSlider';

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function formatStorageSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(0, bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function LandingPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isImporting, setIsImporting] = useState(false);
  const [isGeneratingDemo, setIsGeneratingDemo] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [storageInfo, setStorageInfo] = useState<{
    usageBytes: number;
    quotaBytes: number | null;
  } | null>(null);
  const [compatDismissed, setCompatDismissed] = useState(false);
  const [orphanedSessions, setOrphanedSessions] = useState<OrphanedRecordingSession[]>([]);
  const [isRecovering, setIsRecovering] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [showMobileEditorAnyway, setShowMobileEditorAnyway] = useState(false);
  const [copiedDesktopLink, setCopiedDesktopLink] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = () => setIsMobileViewport(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const setProject = useProjectStore((s) => s.setProject);
  const setView = useProjectStore((s) => s.setView);
  const setExtensionModalOpen = useProjectStore((s) => s.setExtensionModalOpen);
  const addToast = useProjectStore((s) => s.addToast);
  const stagedSharedPreset = usePresetsStore((s) => s.stagedSharedPreset);
  const setStagedSharedPreset = usePresetsStore((s) => s.setStagedSharedPreset);
  const { canInstall, isOnline, promptInstall } = usePwaInstall();
  const networkAudit = useSyncExternalStore(subscribeNetworkAudit, getNetworkAuditSnapshot);

  const supportsDisplayCapture =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function');
  const supportsWebCodecs =
    typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';

  const refreshProjectsAndStorage = async () => {
    try {
      const [list, est, orphaned] = await Promise.all([
        listProjects(),
        getStorageEstimate(),
        listOrphanedRecordingSessions(),
      ]);
      setProjects(list);
      setStorageInfo(est);
      setOrphanedSessions(orphaned);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRecoverSession = async (sessionId: string) => {
    setIsRecovering(true);
    try {
      const recovered = await recoverOrphanedRecordingSession(sessionId);
      if (recovered) {
        setProject(recovered);
        setView('editor');
        addToast('Recovered unsaved recording session!', 'success');
      } else {
        await refreshProjectsAndStorage();
        addToast('No playable chunks found in session.', 'info');
      }
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Recovery failed', 'error');
    } finally {
      setIsRecovering(false);
    }
  };

  const handleDiscardSession = async (sessionId: string) => {
    try {
      await clearSessionChunks(sessionId);
      await refreshProjectsAndStorage();
      addToast('Discarded orphaned recording chunks', 'info');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Cannot discard active session', 'error');
    }
  };

  useEffect(() => {
    void refreshProjectsAndStorage();
    return subscribeDataSync(() => {
      void refreshProjectsAndStorage();
    });
  }, []);

  const handleImportFile = async (file: File) => {
    setIsImporting(true);
    try {
      const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
      const isZipSignature = head.length >= 2 && head[0] === 0x50 && head[1] === 0x4b;
      const isFramely = file.name.toLowerCase().endsWith('.framely') || isZipSignature;
      let project = isFramely
        ? await importFramelyArchive(file)
        : await importVideoFile(file);
      if (!isFramely && stagedSharedPreset) {
        project = applySharedPresetToProject(project, stagedSharedPreset);
        await saveProject(project);
        setStagedSharedPreset(null);
      }
      setProject(project);
      setView('editor');
      addToast(
        isFramely ? `Restored .framely archive "${project.title}"` : `Imported "${project.title}"`,
        'success'
      );
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Import failed', 'error');
    } finally {
      setIsImporting(false);
    }
  };

  const handleDelete = async (e: React.MouseEvent, project: Project) => {
    e.stopPropagation();
    await deleteProjectAndMedia(project);
    addToast('Deleted project & freed local IndexedDB media', 'info');
    await refreshProjectsAndStorage();
  };

  const handleCleanupOrphans = async () => {
    const removed = await cleanupOrphanedStorage();
    await refreshProjectsAndStorage();
    addToast(
      removed > 0
        ? `Cleaned ${removed} orphaned cache item${removed === 1 ? '' : 's'}`
        : 'Local IndexedDB storage is already clean',
      'info'
    );
  };

  const handleOpenProject = (project: Project) => {
    setProject(project);
    setView('editor');
  };

  const handleLaunchDemo = async () => {
    setIsGeneratingDemo(true);
    try {
      let demo = await createInteractiveDemoProject();
      if (stagedSharedPreset) {
        demo = applySharedPresetToProject(demo, stagedSharedPreset);
        await saveProject(demo);
        setStagedSharedPreset(null);
      }
      setProject(demo);
      setView('editor');
      addToast('Interactive demo ready — scrub, tweak zooms, or export MP4!', 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to create demo.', 'error');
    } finally {
      setIsGeneratingDemo(false);
    }
  };

  const supportsMediaRecorder = typeof MediaRecorder !== 'undefined';
  const isMobileShowcase = isMobileViewport;
  const showCompatBanner =
    !isMobileViewport &&
    !compatDismissed &&
    (!supportsDisplayCapture || !supportsWebCodecs || !supportsMediaRecorder);

  const handleCopyDesktopLink = () => {
    const shareUrl = typeof window !== 'undefined' ? window.location.origin : 'https://framely.app';
    navigator.clipboard
      ?.writeText(shareUrl)
      .then(() => {
        setCopiedDesktopLink(true);
        addToast('Copied desktop studio link to clipboard!', 'success');
        setTimeout(() => setCopiedDesktopLink(false), 2200);
      })
      .catch(() => {
        addToast('Copy ready from your browser address bar.', 'info');
      });
  };

  const handleShareDesktopLink = () => {
    const shareUrl = typeof window !== 'undefined' ? window.location.origin : 'https://framely.app';
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      void navigator
        .share({
          title: 'Framely — Free Client-Side Screen Studio',
          text: 'Record screen, webcam & mic 100% locally in your desktop browser.',
          url: shareUrl,
        })
        .catch(() => {});
    } else {
      handleCopyDesktopLink();
    }
  };

  return (
    <div
      className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={() => setIsDraggingOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingOver(false);
        const file = e.dataTransfer.files[0];
        if (file) void handleImportFile(file);
      }}
    >
      {/* Top Bar */}
      <header className="h-14 border-b border-[#242429] px-6 flex items-center justify-between bg-[#0C0C0E]/92 backdrop-blur-md sticky top-0 z-20">
        <div className="flex items-center gap-3">
          <BrandLockup variant="compact" height={30} theme="dark" />
          <span className="sr-only">Framely</span>
          <span className="hidden sm:inline text-[11px] px-2 py-0.5 rounded-full bg-[#16161A] border border-[#242429] text-[#A8A8B3]">
            100% Local
          </span>
        </div>
        <div className="flex items-center gap-2 text-xs text-zinc-400">
          {canInstall && (
            <button
              onClick={() => void promptInstall()}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#596FC9]/20 hover:bg-[#596FC9]/30 border border-[#596FC9]/45 text-[#DCE3FC] font-medium transition-colors cursor-pointer"
            >
              <MonitorDown className="w-3.5 h-3.5" />
              <span>Install Desktop App</span>
            </button>
          )}
          <button
            onClick={() => setExtensionModalOpen(true)}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#16161A] hover:bg-[#242429] border border-[#242429] text-zinc-300 transition-colors cursor-pointer"
          >
            <Puzzle className="w-3.5 h-3.5 text-[#8FA2F2]" />
            <span>Cursor Extension</span>
          </button>
          <span
            data-testid="upload-audit-badge"
            className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-zinc-900/70 border border-zinc-800 text-zinc-300"
            title="Live runtime counter verifying outgoing request payload bytes. Optional AI weights download from CDN only when invoked."
          >
            {isOnline ? (
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-amber-400" />
            )}
            <span>
              {isOnline ? 'Offline Ready' : 'Offline Mode'} ·{' '}
              {formatAuditBytes(networkAudit.uploadedBytes)} Uploaded
            </span>
          </span>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-5 sm:px-6 py-7 space-y-7">
        {/* Browser Compatibility Banner */}
        {showCompatBanner && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 flex items-start justify-between gap-3 text-xs text-amber-200">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-medium text-amber-100">Limited Browser Media Support Detected</p>
                <p className="text-amber-200/80 leading-relaxed">
                  {!supportsDisplayCapture &&
                    'Screen recording (getDisplayMedia) is unavailable on this browser/device — you can still import existing MP4/WebM videos to edit. '}
                  {!supportsWebCodecs &&
                    'WebCodecs H.264 MP4 export is unavailable in this browser — exports will automatically use the real-time WebM fallback. For the best experience, use desktop Chrome, Edge, or Brave.'}
                </p>
              </div>
            </div>
            <button
              onClick={() => setCompatDismissed(true)}
              className="p-1 rounded-md text-amber-300/70 hover:text-amber-100 cursor-pointer"
              aria-label="Dismiss compatibility notice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Staged URL Shared Preset Notice */}
        {stagedSharedPreset && (
          <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-emerald-100">
            <span>
              Shared Look staged: <strong>{stagedSharedPreset.name}</strong> (auto-applies to your next recording, import, or Interactive Demo)
            </span>
            <button
              onClick={() => setStagedSharedPreset(null)}
              className="text-emerald-300 hover:text-white text-[11px] underline cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}

        {/* Hero Card */}
        <section
          className={`relative rounded-2xl border transition-all p-6 md:p-7 bg-gradient-to-b from-[#16161B] to-[#0E0E12] overflow-hidden ${
            isDraggingOver
              ? 'border-[#596FC9] ring-2 ring-[#596FC9]/30'
              : 'border-[#242429]'
          }`}
        >
          <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[#596FC9]/10 blur-3xl pointer-events-none" />
          <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-7 space-y-4">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#596FC9]/15 border border-[#596FC9]/35 text-[#C5D0FA] text-xs font-medium">
                <BrandSymbol size={12} variant="periwinkle" optical="favicon" />
                Browser-Native Product Demo Studio
              </div>
              <h1 className="text-2xl sm:text-3xl md:text-4xl font-semibold tracking-tight text-white">
                Record &amp; polish product demos right in your browser.
              </h1>
              <p className="text-[#A8A8B3] text-sm leading-relaxed">
                Capture your screen, webcam, and mic on separate tracks. Add spring-physics zooms,
                sleek macOS backgrounds, auto-remove silences, and export crisp 60fps MP4 locally.
              </p>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {isMobileShowcase && !showMobileEditorAnyway ? (
                  <div
                    data-testid="mobile-showcase-cta"
                    className="w-full rounded-xl bg-zinc-900/90 border border-[#242429] p-3.5 space-y-2.5"
                  >
                    <p className="text-xs text-zinc-300 leading-relaxed">
                      Framely runs WebCodecs screen &amp; webcam recording directly inside desktop
                      browsers (Chrome, Edge, Brave). Save or message this link to open on your
                      laptop:
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        data-testid="mobile-copy-link-btn"
                        onClick={handleCopyDesktopLink}
                        className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] active:bg-[var(--action-primary-pressed)] text-white text-xs font-semibold cursor-pointer"
                      >
                        {copiedDesktopLink ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedDesktopLink ? 'Link Copied!' : 'Copy Desktop Link'}
                      </button>
                      <button
                        type="button"
                        onClick={handleShareDesktopLink}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1C1C22] hover:bg-[#242429] border border-[#2E2E36] text-zinc-200 text-xs font-medium cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5 text-[#8FA2F2]" />
                        Send Link to Myself
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowMobileEditorAnyway(true);
                        void handleLaunchDemo();
                      }}
                      className="text-[11px] text-zinc-400 hover:text-[#C5D0FA] underline cursor-pointer"
                    >
                      Explore Editor Preview Anyway &rarr;
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      onClick={() => setView('recording-setup')}
                      disabled={!supportsDisplayCapture}
                      title={
                        supportsDisplayCapture
                          ? 'Start a new screen recording'
                          : 'Screen recording requires a desktop browser with getDisplayMedia'
                      }
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] active:bg-[var(--action-primary-pressed)] disabled:bg-zinc-800 disabled:text-zinc-500 text-white font-medium text-sm shadow-lg shadow-[#596FC9]/20 disabled:shadow-none transition-all cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Video className="w-4 h-4" />
                      Start Recording
                    </button>

                    <button
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isImporting}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#16161B] hover:bg-[#242429] border border-[#242429] text-zinc-200 font-medium text-sm transition-all cursor-pointer disabled:opacity-60"
                    >
                      {isImporting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Upload className="w-4 h-4 text-zinc-400" />
                      )}
                      {isImporting ? 'Importing...' : 'Import Existing Video'}
                    </button>

                    <button
                      onClick={() => void handleLaunchDemo()}
                      disabled={isGeneratingDemo}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#596FC9]/15 hover:bg-[#596FC9]/25 border border-[#596FC9]/40 text-[#DCE3FC] font-medium text-sm transition-all cursor-pointer disabled:opacity-60"
                    >
                      {isGeneratingDemo ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <PlayCircle className="w-4 h-4 text-[#8FA2F2]" />
                      )}
                      {isGeneratingDemo
                        ? 'Building Demo...'
                        : 'Try Interactive Demo (No Recording Needed)'}
                    </button>
                  </>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,video/*,.framely"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleImportFile(file);
                    e.target.value = '';
                  }}
                />
              </div>

              <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/70 text-[11px] text-zinc-400">
                <span className="inline-flex items-center gap-1.5 text-emerald-300/90 font-medium">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Zero Media Uploads · Offline Core Studio · Zero Watermarks
                </span>
                <span className="text-zinc-500">
                  Drop MP4, WebM, or <code className="text-zinc-300">.framely</code> anywhere
                </span>
              </div>
            </div>

            <div className="lg:col-span-5">
              <BeforeAfterSlider />
            </div>
          </div>
        </section>

        {/* Interrupted Recording Recovery Banner */}
        {orphanedSessions.length > 0 && (
          <div className="rounded-xl border border-[#596FC9]/40 bg-[#596FC9]/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5 text-[#DCE3FC]">
              <RotateCcw className="w-4 h-4 text-[#8FA2F2] shrink-0" />
              <div>
                <p className="font-semibold">Recover Unsaved Recording</p>
                <p className="text-[#C5D0FA]/80">
                  Found {orphanedSessions[0].chunkCount} interrupted chunks (
                  {formatStorageSize(orphanedSessions[0].totalBytes)}) from an unsaved session.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => void handleRecoverSession(orphanedSessions[0].sessionId)}
                disabled={isRecovering}
                className="px-3 py-1.5 rounded-lg bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white font-medium cursor-pointer disabled:opacity-50"
              >
                {isRecovering ? 'Recovering...' : 'Recover Project'}
              </button>
              <button
                onClick={() => void handleDiscardSession(orphanedSessions[0].sessionId)}
                disabled={isRecovering}
                className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 cursor-pointer"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {/* Recent Local Projects */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-zinc-200 uppercase tracking-wider flex items-center gap-2">
              <FolderOpen className="w-4 h-4 text-[#8FA2F2]" />
              Recent Local Projects
            </h2>

            <div className="flex items-center gap-3 text-xs text-zinc-400">
              {storageInfo && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#16161A] border border-[#242429]">
                  <HardDrive className="w-3.5 h-3.5 text-[#8FA2F2]" />
                  <span>
                    {formatStorageSize(storageInfo.usageBytes)}
                    {storageInfo.quotaBytes
                      ? ` / ${formatStorageSize(storageInfo.quotaBytes)}`
                      : ' used'}
                  </span>
                </span>
              )}
              <button
                onClick={() => void handleCleanupOrphans()}
                className="text-zinc-500 hover:text-zinc-200 underline underline-offset-2 transition-colors cursor-pointer"
                title="Remove any orphaned media blobs or crashed recording chunks"
              >
                Clean Cache
              </button>
            </div>
          </div>

          {isLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-32 rounded-xl bg-[#18181B] border border-[#27272A] animate-pulse"
                />
              ))}
            </div>
          ) : projects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#27272A] bg-[#18181B]/40 p-10 text-center space-y-2">
              <Film className="w-8 h-8 text-zinc-600 mx-auto" />
              <p className="text-sm text-zinc-400">No saved projects yet.</p>
              <p className="text-xs text-zinc-500">
                Start a screen recording or import a video to create your first project.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {projects.map((proj) => {
                const editedMs = getEditedDurationMs(proj.clips);
                return (
                  <article
                    key={proj.id}
                    data-testid={`project-card-${proj.id}`}
                    tabIndex={0}
                    aria-label={`Open project ${proj.title}`}
                    onClick={() => handleOpenProject(proj)}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleOpenProject(proj);
                      }
                    }}
                    className="group rounded-xl bg-[#16161A] border border-[#242429] hover:border-[#596FC9]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8FA2F2] p-4 transition-all cursor-pointer flex flex-col justify-between gap-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <h3 className="text-sm font-medium text-[#F7F7F5] truncate group-hover:text-[#A3B3F7] transition-colors">
                          {proj.title}
                        </h3>
                        <p className="text-xs text-zinc-500">
                          {proj.media.width}×{proj.media.height} • {proj.zoomSegments.length} zoom
                          {proj.zoomSegments.length === 1 ? '' : 's'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => void handleDelete(e, proj)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-zinc-400 hover:text-rose-300 hover:bg-rose-500/10 border border-transparent hover:border-rose-500/30 transition-colors shrink-0 cursor-pointer"
                        title="Delete Project & Media"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    </div>

                    <div className="flex items-center justify-between text-xs text-zinc-400 pt-2 border-t border-zinc-800/80">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {formatDuration(editedMs)}
                      </span>
                      <span>{new Date(proj.updatedAt).toLocaleDateString()}</span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Feature Bento Grid */}
        <BentoFeatureGrid />

        {/* 3-Step Workflow */}
        <section
          aria-labelledby="workflow-heading"
          className="rounded-2xl border border-white/10 bg-[#111114] p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-400">
                3-Step Workflow
              </p>
              <h2 id="workflow-heading" className="text-lg sm:text-xl font-bold text-zinc-100">
                From raw screen capture to polished trailer in under a minute
              </h2>
            </div>
            <span className="text-[11px] font-mono text-zinc-500">
              No install · Core studio works offline
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded-xl bg-[#0C0C0E] border border-[#242429] p-4 space-y-1.5">
              <div className="text-xs font-mono text-[#8FA2F2]">01 · Capture</div>
              <h3 className="text-sm font-semibold text-[#F7F7F5]">Record or Import</h3>
              <p className="text-xs text-[#A8A8B3] leading-relaxed">
                Capture screen, webcam &amp; mic locally or drop any existing MP4/WebM/MKV clip straight onto the canvas.
              </p>
            </div>
            <div className="rounded-xl bg-[#0C0C0E] border border-[#242429] p-4 space-y-1.5">
              <div className="text-xs font-mono text-[#A3B3F7]">02 · Refine</div>
              <h3 className="text-sm font-semibold text-[#F7F7F5]">Polish in One Click</h3>
              <p className="text-xs text-[#A8A8B3] leading-relaxed">
                Apply Magic Polish, Studio Look Recipes, spring auto-zooms, AI captions, and silence cuts effortlessly.
              </p>
            </div>
            <div className="rounded-xl bg-[#0C0C0E] border border-[#242429] p-4 space-y-1.5">
              <div className="text-xs font-mono text-emerald-400">03 · Ship</div>
              <h3 className="text-sm font-semibold text-[#F7F7F5]">Export Locally</h3>
              <p className="text-xs text-[#A8A8B3] leading-relaxed">
                Stream local MP4 (up to 4K60, hardware dependent), fast GIFs, or high-res PNG stills directly to disk with zero watermarks.
              </p>
            </div>
          </div>
        </section>

        {/* Honest Comparison Table */}
        <ComparisonTable />

        {/* Tight Final CTA Band */}
        <section className="rounded-2xl border border-[#596FC9]/30 bg-gradient-to-br from-[#596FC9]/12 via-[#111115] to-[#0C0C0E] p-6 sm:p-8 text-center space-y-4">
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
            Ready in 10 seconds. Zero sign-up.
          </h2>
          <p className="text-xs sm:text-sm text-zinc-300 max-w-xl mx-auto">
            Open Framely on desktop Chrome, Edge, or Brave—or try the interactive sandbox right now with zero permissions needed.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            {supportsDisplayCapture && (
              <button
                type="button"
                aria-label="Open Studio Recorder"
                onClick={() => setView('recording-setup')}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] active:bg-[var(--action-primary-pressed)] text-white text-sm font-semibold shadow-lg shadow-[#596FC9]/20 transition-colors cursor-pointer motion-reduce:transition-none"
              >
                <Video className="w-4 h-4" />
                <span>Start Recording</span>
              </button>
            )}
            <button
              type="button"
              aria-label="Launch Demo Studio"
              onClick={() => void handleLaunchDemo()}
              disabled={isGeneratingDemo}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-zinc-100 text-sm font-medium transition-colors cursor-pointer disabled:opacity-60 motion-reduce:transition-none"
            >
              {isGeneratingDemo ? (
                <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
              ) : (
                <PlayCircle className="w-4 h-4 text-emerald-400" />
              )}
              <span>{isGeneratingDemo ? 'Building Demo...' : 'Try Interactive Demo'}</span>
            </button>
          </div>
        </section>

        {/* Footer & Local Engine Diagnostics Trigger */}
        <footer className="pt-5 border-t border-[#242429] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#A8A8B3]">
          <div className="flex items-center gap-3">
            <BrandSymbol size={18} variant="periwinkle" optical="favicon" />
            <div className="space-y-0.5">
              <div className="text-[#F7F7F5] font-medium">
                framely.works · Built in public · 100% open-source &amp; client-side
              </div>
              <div>Zero cloud uploads · Zero watermarks · WebCodecs + IndexedDB</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={SUPPORT_CONFIG.githubRepoUrl}
              target="_blank"
              rel="noreferrer"
              className="px-2.5 py-1 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-[#27272A] text-zinc-300 hover:text-white text-[11px] transition-colors motion-reduce:transition-none"
            >
              GitHub
            </a>
            <a
              href={SUPPORT_CONFIG.buyMeACoffeeUrl}
              target="_blank"
              rel="noreferrer"
              className="px-2.5 py-1 rounded-full bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/25 text-amber-300 text-[11px] transition-colors motion-reduce:transition-none"
            >
              Buy Me a Coffee
            </a>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(SUPPORT_CONFIG.upiId).catch(() => {});
                addToast(`UPI ID copied: ${SUPPORT_CONFIG.upiId}`, 'success');
              }}
              className="px-2.5 py-1 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-[#27272A] text-zinc-300 hover:text-white text-[11px] transition-colors cursor-pointer motion-reduce:transition-none"
              title={`Copy UPI ID (${SUPPORT_CONFIG.upiId})`}
            >
              UPI
            </button>
            <a
              href={buildGitHubIssueUrl('bug')}
              target="_blank"
              rel="noreferrer"
              className="px-2.5 py-1 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-[#27272A] text-zinc-400 hover:text-zinc-200 text-[11px] transition-colors motion-reduce:transition-none"
            >
              Report Bug
            </a>
            <a
              href={buildGitHubIssueUrl('feature')}
              target="_blank"
              rel="noreferrer"
              className="px-2.5 py-1 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-[#27272A] text-zinc-400 hover:text-zinc-200 text-[11px] transition-colors motion-reduce:transition-none"
            >
              Request Feature
            </a>
            <button
              onClick={() => setDiagnosticsOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-[#27272A] text-zinc-300 text-[11px] font-medium transition-colors cursor-pointer motion-reduce:transition-none"
            >
              <Activity className="w-3.5 h-3.5 text-emerald-400" />
              <span>Engine Status</span>
            </button>
          </div>
        </footer>
      </main>

      <DiagnosticsModal open={diagnosticsOpen} onClose={() => setDiagnosticsOpen(false)} />
    </div>
  );
}
