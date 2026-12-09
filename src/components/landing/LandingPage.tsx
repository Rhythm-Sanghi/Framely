import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  Trash2,
  FolderOpen,
  ShieldCheck,
  Clock,
  Loader2,
  HardDrive,
  AlertTriangle,
  X,
  Puzzle,
  PlayCircle,
  Play,
  Pause,
  WifiOff,
  Activity,
  RotateCcw,
  Share2,
  Copy,
  Check,
  Menu,
  MoreHorizontal,
  ArrowRight,
  Video,
} from 'lucide-react';
import type { Project } from '../../types/project';
import { buildGitHubIssueUrl, SUPPORT_CONFIG } from '../../config/support';
import { BrandLockup, BrandSymbol } from '../brand';
import { Button, DropdownMenu, IconButton, type MenuItem } from '../ui';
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showStorageTools, setShowStorageTools] = useState(false);
  const [heroVideoPlaying, setHeroVideoPlaying] = useState(false);
  const userPausedVideoRef = useRef(false);
  const heroVideoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  useEffect(() => {
    const videoEl = heroVideoRef.current;
    if (!videoEl || typeof window === 'undefined') return;
    const prefersReducedMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (!entry.isIntersecting) {
          if (!videoEl.paused) videoEl.pause();
        } else if (!prefersReducedMotion && !userPausedVideoRef.current) {
          void videoEl.play().catch(() => {});
        }
      },
      { threshold: 0.25 }
    );
    observer.observe(videoEl);
    return () => observer.disconnect();
  }, []);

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

  const toolsMenuItems: MenuItem[] = [
    {
      id: 'cursor-extension',
      label: 'Cursor tracking extension (optional)',
      onSelect: () => setExtensionModalOpen(true),
    },
    ...(canInstall
      ? [
          {
            id: 'install-pwa',
            label: 'Install desktop app',
            onSelect: () => {
              void promptInstall();
            },
          },
        ]
      : []),
    {
      id: 'engine-diagnostics',
      label: `Engine diagnostics · ${formatAuditBytes(networkAudit.uploadedBytes)} uploaded`,
      onSelect: () => setDiagnosticsOpen(true),
    },
  ];

  const toggleHeroVideo = () => {
    const videoEl = heroVideoRef.current;
    if (!videoEl) return;
    if (videoEl.paused) {
      userPausedVideoRef.current = false;
      void videoEl.play().catch(() => {});
    } else {
      userPausedVideoRef.current = true;
      videoEl.pause();
    }
  };

  return (
    <div
      className={`min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col ${
        isDraggingOver ? 'ring-2 ring-inset ring-[var(--action-primary)]' : ''
      }`}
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
      {/* Drag-and-drop overlay indicator only while actively dragging a file */}
      {isDraggingOver && (
        <div className="fixed inset-0 z-40 pointer-events-none bg-[var(--bg-canvas)]/75 flex items-center justify-center">
          <div className="px-6 py-4 rounded-[var(--radius-lg)] bg-[var(--bg-elevated)] border border-[var(--action-primary)] text-sm font-medium text-[var(--text-primary)]">
            Drop MP4, WebM, MOV, or .framely file to open in Studio
          </div>
        </div>
      )}

      {/* Navigation Bar */}
      <header className="h-[68px] border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] sticky top-0 z-30">
        <div className="max-w-[1280px] h-full mx-auto px-5 sm:px-8 lg:px-14 flex items-center justify-between gap-6">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="inline-flex items-center shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] rounded-[var(--radius-xs)]"
          >
            <BrandLockup variant="compact" height={28} theme="dark" />
            <span className="sr-only">Framely</span>
          </a>

          {/* Desktop Navigation */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-[13px] font-medium text-[var(--text-secondary)]"
          >
            <a
              href="#before-after"
              className="hover:text-[var(--text-primary)] transition-colors duration-[var(--dur-hover)]"
            >
              Product
            </a>
            <button
              type="button"
              onClick={() => void handleLaunchDemo()}
              className="hover:text-[var(--text-primary)] transition-colors duration-[var(--dur-hover)] cursor-pointer"
            >
              Demo
            </button>
            <a
              href={`${SUPPORT_CONFIG.githubRepoUrl}#readme`}
              target="_blank"
              rel="noreferrer"
              className="hover:text-[var(--text-primary)] transition-colors duration-[var(--dur-hover)]"
            >
              Documentation
            </a>
            <a
              href={SUPPORT_CONFIG.githubRepoUrl}
              target="_blank"
              rel="noreferrer"
              className="hover:text-[var(--text-primary)] transition-colors duration-[var(--dur-hover)]"
            >
              GitHub
            </a>
            {!isLoading && projects.length > 0 && (
              <a
                href="#local-projects"
                className="text-[var(--text-primary)] hover:text-[var(--text-accent)] transition-colors duration-[var(--dur-hover)]"
              >
                Projects ({projects.length})
              </a>
            )}
          </nav>

          {/* Desktop Actions */}
          <div className="hidden md:flex items-center gap-2 shrink-0">
            <DropdownMenu
              items={toolsMenuItems}
              trigger={({ open, toggle }) => (
                <IconButton
                  variant="ghost"
                  size="md"
                  onClick={toggle}
                  aria-label="Studio tools and companion options"
                  aria-expanded={open}
                  aria-haspopup="menu"
                  title="Studio tools & companion extension"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </IconButton>
              )}
            />
            <Button
              variant="primary"
              size="md"
              onClick={() => setView('recording-setup')}
              disabled={!supportsDisplayCapture}
              aria-label="Open studio recorder"
              title={
                supportsDisplayCapture
                  ? 'Open recording setup'
                  : 'Screen capture requires a supported desktop browser'
              }
            >
              Open studio
            </Button>
          </div>

          {/* Mobile Navigation Toggle */}
          <div className="flex md:hidden items-center gap-2">
            <IconButton
              variant="ghost"
              size="lg"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </IconButton>
          </div>
        </div>

        {/* Mobile Navigation Drawer */}
        {mobileMenuOpen && (
          <nav
            aria-label="Mobile navigation"
            style={{ boxShadow: 'var(--shadow-menu)' }}
            className="md:hidden border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] px-5 py-4 space-y-1"
          >
            <a
              href="#before-after"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2.5 text-[15px] font-medium text-[var(--text-primary)]"
            >
              Product
            </a>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                void handleLaunchDemo();
              }}
              className="w-full text-left py-2.5 text-[15px] font-medium text-[var(--text-primary)] cursor-pointer"
            >
              Explore the demo
            </button>
            <a
              href={`${SUPPORT_CONFIG.githubRepoUrl}#readme`}
              target="_blank"
              rel="noreferrer"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2.5 text-[15px] font-medium text-[var(--text-secondary)]"
            >
              Documentation
            </a>
            <a
              href={SUPPORT_CONFIG.githubRepoUrl}
              target="_blank"
              rel="noreferrer"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2.5 text-[15px] font-medium text-[var(--text-secondary)]"
            >
              GitHub
            </a>
            {!isLoading && projects.length > 0 && (
              <a
                href="#local-projects"
                onClick={() => setMobileMenuOpen(false)}
                className="block py-2.5 text-[15px] font-medium text-[var(--text-accent)]"
              >
                Projects ({projects.length})
              </a>
            )}
            <div className="pt-2 mt-2 border-t border-[var(--border-subtle)] space-y-1">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setExtensionModalOpen(true);
                }}
                className="w-full text-left py-2 text-[14px] text-[var(--text-secondary)] cursor-pointer"
              >
                Cursor tracking extension (optional)
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setDiagnosticsOpen(true);
                }}
                className="w-full text-left py-2 text-[14px] text-[var(--text-secondary)] cursor-pointer"
              >
                Engine diagnostics
              </button>
              {canInstall && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void promptInstall();
                  }}
                  className="w-full text-left py-2 text-[14px] text-[var(--text-accent)] cursor-pointer"
                >
                  Install desktop app
                </button>
              )}
            </div>
          </nav>
        )}
      </header>

      {/* Main Content */}
      <main id="top" className="flex-1 w-full">
        <div className="max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-14 pt-8 sm:pt-12 pb-16 space-y-16 sm:space-y-24">
          {/* Compatibility & Contextual Notices */}
          {(showCompatBanner || stagedSharedPreset || orphanedSessions.length > 0) && (
            <div className="space-y-3">
              {showCompatBanner && (
                <div className="rounded-[var(--radius-md)] border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-4 py-3 flex items-start justify-between gap-3 text-[13px] text-[var(--text-primary)]">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-[var(--status-warning-text)] shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-medium">Limited Browser Media Support Detected</p>
                      <p className="text-[var(--text-secondary)] leading-relaxed">
                        {!supportsDisplayCapture &&
                          'Screen recording (getDisplayMedia) is unavailable in this browser — you can still import existing MP4 or WebM clips to edit. '}
                        {!supportsWebCodecs &&
                          'Hardware WebCodecs MP4 export is unavailable here — exports will use the WebM fallback. Desktop Chrome, Edge, or Brave provide full support.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCompatDismissed(true)}
                    className="p-1.5 rounded-[var(--radius-xs)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    aria-label="Dismiss compatibility notice"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {stagedSharedPreset && (
                <div className="rounded-[var(--radius-md)] border border-[var(--status-success)]/40 bg-[var(--status-success)]/10 px-4 py-2.5 flex items-center justify-between gap-3 text-[13px] text-[var(--text-primary)]">
                  <span>
                    Shared Look staged: <strong>{stagedSharedPreset.name}</strong> (applies to your next recording, import, or demo)
                  </span>
                  <button
                    type="button"
                    onClick={() => setStagedSharedPreset(null)}
                    className="text-[var(--status-success-text)] hover:text-[var(--text-primary)] text-xs underline underline-offset-4 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              )}

              {orphanedSessions.length > 0 && (
                <div className="rounded-[var(--radius-md)] border border-[var(--action-primary)]/45 bg-[var(--bg-panel)] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[13px]">
                  <div className="flex items-center gap-2.5">
                    <RotateCcw className="w-4 h-4 text-[var(--text-accent)] shrink-0" />
                    <div>
                      <p className="font-medium text-[var(--text-primary)]">Recover Unsaved Recording</p>
                      <p className="text-xs text-[var(--text-secondary)]">
                        Found {orphanedSessions[0].chunkCount} interrupted chunks (
                        {formatStorageSize(orphanedSessions[0].totalBytes)}) from an unsaved session.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      loading={isRecovering}
                      onClick={() => void handleRecoverSession(orphanedSessions[0].sessionId)}
                    >
                      {isRecovering ? 'Recovering...' : 'Recover Project'}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={isRecovering}
                      onClick={() => void handleDiscardSession(orphanedSessions[0].sessionId)}
                    >
                      Discard
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Flagship Editorial Hero (Product-First Direction C) */}
          <section aria-labelledby="hero-heading" className="space-y-6 sm:space-y-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-12 items-end pb-7 border-b border-[var(--border-subtle)]">
              <div className="lg:col-span-7">
                <h1
                  id="hero-heading"
                  className="text-[36px] sm:text-[48px] lg:text-[60px] leading-[1.04] tracking-[-0.032em] font-medium text-[var(--text-primary)] max-w-[18ch]"
                >
                  Make every recording worth watching.
                </h1>
              </div>

              <div className="lg:col-span-5 space-y-5">
                <p className="text-[16px] sm:text-[17px] leading-[1.55] text-[var(--text-secondary)] max-w-[42ch]">
                  Record and refine beautiful screen videos, right in your browser.
                </p>

                {isMobileShowcase && !showMobileEditorAnyway ? (
                  <div
                    data-testid="mobile-showcase-cta"
                    className="rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] p-4 space-y-3"
                  >
                    <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
                      Screen capture runs on desktop Chromium browsers (Chrome, Edge, Brave). Open
                      this link on your laptop to record:
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="primary"
                        size="md"
                        data-testid="mobile-copy-link-btn"
                        onClick={handleCopyDesktopLink}
                        iconLeft={
                          copiedDesktopLink ? (
                            <Check className="w-4 h-4" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )
                        }
                        className="flex-1 min-w-[148px]"
                      >
                        {copiedDesktopLink ? 'Link copied' : 'Copy desktop link'}
                      </Button>
                      <Button
                        variant="secondary"
                        size="md"
                        onClick={handleShareDesktopLink}
                        iconLeft={<Share2 className="w-4 h-4" />}
                      >
                        Share
                      </Button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowMobileEditorAnyway(true);
                        void handleLaunchDemo();
                      }}
                      className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-4 cursor-pointer"
                    >
                      Explore the demo
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <Button
                        variant="primary"
                        size="lg"
                        onClick={() => setView('recording-setup')}
                        disabled={!supportsDisplayCapture}
                        title={
                          supportsDisplayCapture
                            ? 'Start a new screen recording'
                            : 'Screen recording requires a desktop browser with getDisplayMedia'
                        }
                      >
                        Start recording
                      </Button>

                      <Button
                        variant="secondary"
                        size="lg"
                        loading={isImporting}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        {isImporting ? 'Importing...' : 'Import video'}
                      </Button>

                      <button
                        type="button"
                        onClick={() => void handleLaunchDemo()}
                        disabled={isGeneratingDemo}
                        className="inline-flex items-center gap-1.5 px-1.5 py-2 text-[14px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-4 transition-colors duration-[var(--dur-hover)] cursor-pointer disabled:opacity-60"
                      >
                        {isGeneratingDemo ? (
                          <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
                        ) : null}
                        <span>{isGeneratingDemo ? 'Preparing demo...' : 'Explore the demo'}</span>
                        {!isGeneratingDemo && <ArrowRight className="w-3.5 h-3.5" />}
                      </button>
                    </div>

                    <p className="text-[13px] text-[var(--text-muted)]">
                      Free and open source. Your recordings stay on your device.
                    </p>
                  </div>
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
            </div>

            {/* Flagship Product Demonstration Video */}
            <div className="space-y-2.5">
              <div className="relative aspect-video w-full rounded-[var(--radius-media)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
                <video
                  ref={heroVideoRef}
                  src="/media/framely-showcase.mp4"
                  poster="/media/framely-showcase-poster.png"
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  aria-label="Framely product demonstration recording"
                  onPlay={() => setHeroVideoPlaying(true)}
                  onPause={() => setHeroVideoPlaying(false)}
                  className="w-full h-full object-cover block"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
                <span>
                  Sample capture framed, auto-zoomed, and exported inside Framely · Drop MP4, WebM,
                  or .framely anywhere to edit
                </span>
                <button
                  type="button"
                  onClick={toggleHeroVideo}
                  aria-label={heroVideoPlaying ? 'Pause demonstration video' : 'Play demonstration video'}
                  className="h-7 px-2.5 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors duration-[var(--dur-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] shrink-0"
                >
                  {heroVideoPlaying ? (
                    <>
                      <Pause className="w-3.5 h-3.5" />
                      <span>Pause demo</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      <span>Play demo</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </section>

          {/* Genuine Raw vs Framely Comparison */}
          <section
            id="before-after"
            aria-labelledby="before-after-heading"
            className="scroll-mt-24 pt-8 border-t border-[var(--border-subtle)] space-y-6"
          >
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-1.5">
                <h2
                  id="before-after-heading"
                  className="text-[28px] sm:text-[36px] leading-[1.12] tracking-[-0.024em] font-medium text-[var(--text-primary)]"
                >
                  Raw capture, framed to finish.
                </h2>
                <p className="text-[14px] sm:text-[15px] text-[var(--text-secondary)] max-w-[52ch]">
                  Matched frames from the same recording before and after window framing, spring
                  zoom, and captions.
                </p>
              </div>
            </div>
            <BeforeAfterSlider />
          </section>

          {/* Returning-User Local Projects (shown only when saved projects exist) */}
          {!isLoading && projects.length > 0 && (
            <section
              id="local-projects"
              aria-labelledby="recent-projects-heading"
              className="scroll-mt-24 pt-8 border-t border-[var(--border-subtle)] space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2
                  id="recent-projects-heading"
                  className="text-lg font-medium text-[var(--text-primary)] flex items-center gap-2"
                >
                  <FolderOpen className="w-4 h-4 text-[var(--text-accent)]" />
                  <span>Recent Local Projects</span>
                </h2>

                <div className="flex items-center gap-3 text-xs text-[var(--text-muted)]">
                  <button
                    type="button"
                    onClick={() => setShowStorageTools((v) => !v)}
                    className="hover:text-[var(--text-primary)] underline underline-offset-4 cursor-pointer"
                  >
                    {showStorageTools ? 'Hide storage details' : 'Manage local cache'}
                  </button>
                  {showStorageTools && storageInfo && (
                    <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)] tabular-nums">
                      <HardDrive className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                      {formatStorageSize(storageInfo.usageBytes)} used
                    </span>
                  )}
                  {showStorageTools && (
                    <button
                      type="button"
                      onClick={() => void handleCleanupOrphans()}
                      className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-2 cursor-pointer"
                    >
                      Clean Cache
                    </button>
                  )}
                </div>
              </div>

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
                      className="group rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[var(--action-primary)]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] p-4 transition-colors duration-[var(--dur-hover)] cursor-pointer flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <h3 className="text-sm font-medium text-[var(--text-primary)] truncate group-hover:text-[var(--text-accent)] transition-colors">
                            {proj.title}
                          </h3>
                          <p className="text-xs text-[var(--text-muted)] tabular-nums">
                            {proj.media.width}×{proj.media.height} · {proj.zoomSegments.length} zoom
                            {proj.zoomSegments.length === 1 ? '' : 's'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => void handleDelete(e, proj)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-[var(--radius-sm)] text-xs text-[var(--text-secondary)] hover:text-[var(--status-error-text)] hover:bg-[var(--status-error)]/10 transition-colors shrink-0 cursor-pointer"
                          title="Delete project and local media"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete</span>
                        </button>
                      </div>

                      <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] pt-2 border-t border-[var(--border-subtle)] tabular-nums">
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
            </section>
          )}

          {/* Below-Hero Existing Sections (Deep refactor queued for Phase 3) */}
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
                <div className="flex flex-wrap items-center gap-2">
                  <span>Zero cloud uploads · Zero watermarks · WebCodecs + IndexedDB</span>
                  <span
                    data-testid="upload-audit-badge"
                    className="inline-flex items-center gap-1 text-zinc-400"
                    title="Live runtime counter verifying outgoing request payload bytes."
                  >
                    {isOnline ? (
                      <ShieldCheck className="w-3 h-3 text-emerald-400" />
                    ) : (
                      <WifiOff className="w-3 h-3 text-amber-400" />
                    )}
                    <span>
                      {isOnline ? 'Offline Ready' : 'Offline Mode'} ·{' '}
                      {formatAuditBytes(networkAudit.uploadedBytes)} Uploaded
                    </span>
                  </span>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setExtensionModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-[#27272A] text-zinc-300 text-[11px] cursor-pointer transition-colors"
              >
                <Puzzle className="w-3.5 h-3.5 text-[#8FA2F2]" />
                <span>Cursor Extension</span>
              </button>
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
                type="button"
                onClick={() => setDiagnosticsOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-[#27272A] text-zinc-300 text-[11px] font-medium transition-colors cursor-pointer motion-reduce:transition-none"
              >
                <Activity className="w-3.5 h-3.5 text-emerald-400" />
                <span>Engine Status</span>
              </button>
            </div>
          </footer>
        </div>
      </main>

      <DiagnosticsModal open={diagnosticsOpen} onClose={() => setDiagnosticsOpen(false)} />
    </div>
  );
}
