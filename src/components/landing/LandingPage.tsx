import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  Trash2,
  FolderOpen,
  Clock,
  Loader2,
  HardDrive,
  AlertTriangle,
  X,
  Play,
  Pause,
  RotateCcw,
  Share2,
  Copy,
  Check,
  Menu,
  MoreHorizontal,
  ArrowRight,
  ChevronDown,
  Upload,
} from 'lucide-react';
import type { Project } from '../../types/project';
import { buildGitHubIssueUrl, SUPPORT_CONFIG } from '../../config/support';
import { BrandLockup } from '../brand';
import { Button, DropdownMenu, type MenuItem } from '../ui';
import {
  cleanupOrphanedStorage,
  clearSessionChunks,
  deleteProjectAndMedia,
  getProjectStorageBreakdown,
  getStorageEstimate,
  listOrphanedRecordingSessions,
  listProjects,
  saveProject,
  type OrphanedRecordingSession,
  type StorageBreakdownReport,
} from '../../db/database';
import { subscribeDataSync } from '../../db/recordingSessionLocks';
import { recoverOrphanedRecordingSession } from '../../engine/capture/captureEngine';
import { importVideoFile } from '../../engine/capture/mediaImport';
import { applySharedPresetToProject } from '../../engine/presets/presetUrlCodec';
import { importFramelyArchive } from '../../engine/storage/projectArchive';
import { getNetworkAuditSnapshot, subscribeNetworkAudit } from '../../engine/storage/networkAudit';
import { usePwaInstall } from '../../hooks/usePwaInstall';
import { usePresetsStore } from '../../store/usePresetsStore';
import { getEditedDurationMs, useProjectStore } from '../../store/useProjectStore';
import { DiagnosticsModal } from '../common/DiagnosticsModal';
import { BeforeAfterComparison } from './BeforeAfterComparison';
import { FeatureStories } from './FeatureStories';
import { ProductInfoModal, type ProductInfoTab } from './ProductInfoModal';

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
  const [storageBreakdown, setStorageBreakdown] = useState<StorageBreakdownReport | null>(null);
  const [compatDismissed, setCompatDismissed] = useState(false);
  const [orphanedSessions, setOrphanedSessions] = useState<OrphanedRecordingSession[]>([]);
  const [isRecovering, setIsRecovering] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [infoModalOpen, setInfoModalOpen] = useState(false);
  const [infoModalTab, setInfoModalTab] = useState<ProductInfoTab>('privacy');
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
  const fileInputRef = useRef<HTMLInputElement>(null);

  const setProject = useProjectStore((s) => s.setProject);
  const setView = useProjectStore((s) => s.setView);
  const setExtensionModalOpen = useProjectStore((s) => s.setExtensionModalOpen);
  const setSupportModalOpen = useProjectStore((s) => s.setSupportModalOpen);
  const addToast = useProjectStore((s) => s.addToast);
  const stagedSharedPreset = usePresetsStore((s) => s.stagedSharedPreset);
  const setStagedSharedPreset = usePresetsStore((s) => s.setStagedSharedPreset);
  const { canInstall, isOnline, promptInstall } = usePwaInstall();
  const networkAudit = useSyncExternalStore(subscribeNetworkAudit, getNetworkAuditSnapshot);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = () => setIsMobileViewport(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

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
    if (!videoEl || typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
      return;
    }
    const prefersReducedMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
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

  const supportsDisplayCapture =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function');
  const supportsWebCodecs =
    typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
  const supportsMediaRecorder = typeof MediaRecorder !== 'undefined';

  const refreshProjectsAndStorage = async () => {
    try {
      const [list, est, orphaned, breakdown] = await Promise.all([
        listProjects(),
        getStorageEstimate(),
        listOrphanedRecordingSessions(),
        getProjectStorageBreakdown(),
      ]);
      setProjects(list);
      setStorageInfo(est);
      setOrphanedSessions(orphaned);
      setStorageBreakdown(breakdown);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void refreshProjectsAndStorage();
    return subscribeDataSync(() => {
      void refreshProjectsAndStorage();
    });
  }, []);

  const openInfoModal = (tab: ProductInfoTab) => {
    setInfoModalTab(tab);
    setInfoModalOpen(true);
  };

  const handleRecoverSession = async (sessionId: string) => {
    setIsRecovering(true);
    try {
      const recovered = await recoverOrphanedRecordingSession(sessionId);
      if (recovered) {
        setProject(recovered);
        setView('editor');
        addToast('Recovered unsaved recording session.', 'success');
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

  const launchingDemoRef = useRef(false);

  const handleLaunchDemo = async () => {
    if (launchingDemoRef.current || isGeneratingDemo) return;
    launchingDemoRef.current = true;
    setIsGeneratingDemo(true);
    try {
      const { createInteractiveDemoProject } = await import(
        '../../engine/demo/demoProjectGenerator'
      );
      let demo = await createInteractiveDemoProject();
      if (stagedSharedPreset) {
        demo = applySharedPresetToProject(demo, stagedSharedPreset);
        await saveProject(demo);
        setStagedSharedPreset(null);
      }
      setProject(demo);
      setView('editor');
      addToast('Interactive demo ready — scrub, adjust zooms, or export MP4.', 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to create demo.', 'error');
    } finally {
      launchingDemoRef.current = false;
      setIsGeneratingDemo(false);
    }
  };

  const handleCopyDesktopLink = () => {
    const shareUrl =
      typeof window !== 'undefined' ? window.location.origin : 'https://framely.works';
    navigator.clipboard
      ?.writeText(shareUrl)
      .then(() => {
        setCopiedDesktopLink(true);
        addToast('Copied desktop studio link to clipboard.', 'success');
        setTimeout(() => setCopiedDesktopLink(false), 2200);
      })
      .catch(() => {
        addToast('Copy ready from your browser address bar.', 'info');
      });
  };

  const handleShareDesktopLink = () => {
    const shareUrl =
      typeof window !== 'undefined' ? window.location.origin : 'https://framely.works';
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      void navigator
        .share({
          title: 'Framely — Free Client-Side Screen Studio',
          text: 'Record screen, webcam & mic locally in your desktop browser.',
          url: shareUrl,
        })
        .catch(() => {});
    } else {
      handleCopyDesktopLink();
    }
  };

  const isMobileShowcase = isMobileViewport;
  const showCompatBanner =
    !isMobileViewport &&
    !compatDismissed &&
    (!supportsDisplayCapture || !supportsWebCodecs || !supportsMediaRecorder);

  const toolsMenuItems: MenuItem[] = [
    {
      id: 'cursor-extension',
      label: 'Cursor tracking extension (optional)',
      onSelect: () => setExtensionModalOpen(true),
    },
    {
      id: 'browser-compat',
      label: 'Browser compatibility & limits',
      onSelect: () => openInfoModal('compatibility'),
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
      label:
        networkAudit.uploadedBytes > 0
          ? `Engine diagnostics · ${networkAudit.uploadedBytes} B request payload`
          : 'Engine diagnostics · Local processing',
      onSelect: () => setDiagnosticsOpen(true),
    },
    {
      id: 'support-framely',
      label: 'Support Framely',
      onSelect: () => setSupportModalOpen(true),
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
      {isDraggingOver && (
        <div className="fixed inset-0 z-40 pointer-events-none bg-[var(--bg-canvas)]/75 flex items-center justify-center">
          <div className="px-6 py-4 rounded-[var(--radius-lg)] bg-[var(--bg-elevated)] border border-[var(--action-primary)] text-sm font-medium text-[var(--text-primary)]">
            Drop MP4, WebM, MOV, or .framely file to open in Studio
          </div>
        </div>
      )}

      {/* Header */}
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
            <BrandLockup variant="compact" height={30} theme="dark" />
            <span className="sr-only">Framely</span>
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-4 lg:gap-7 text-[13px] font-medium text-[var(--text-secondary)]"
          >
            <a
              href="#before-after"
              className="hidden lg:inline hover:text-[var(--text-primary)] transition-colors duration-[var(--dur-hover)]"
            >
              Overview
            </a>
            <a
              href="#studio"
              className="hidden lg:inline hover:text-[var(--text-primary)] transition-colors duration-[var(--dur-hover)]"
            >
              Studio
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
            <button
              type="button"
              data-testid="nav-support-btn"
              onClick={() => setSupportModalOpen(true)}
              className="hover:text-[var(--text-primary)] transition-colors duration-[var(--dur-hover)] cursor-pointer"
            >
              Support
            </button>
            {!isLoading && projects.length > 0 && (
              <a
                href="#local-projects"
                className="text-[var(--text-primary)] hover:text-[var(--text-accent)] transition-colors duration-[var(--dur-hover)]"
              >
                Projects ({projects.length})
              </a>
            )}
          </nav>

          <div className="hidden md:flex items-center gap-2 shrink-0">
            <DropdownMenu
              items={toolsMenuItems}
              trigger={({ open, toggle }) => (
                <button
                  type="button"
                  onClick={toggle}
                  aria-label="Studio tools and companion options"
                  aria-expanded={open}
                  aria-haspopup="menu"
                  title="Companion extension, compatibility, and diagnostics"
                  className="h-8 px-2.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] hover:border-[var(--border-control)] bg-transparent hover:bg-[var(--bg-panel)] text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
                >
                  <MoreHorizontal className="w-3.5 h-3.5" />
                  <span>Tools</span>
                  <ChevronDown className="w-3 h-3 opacity-70" />
                </button>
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
                  ? 'Open recording studio'
                  : 'Screen capture requires a supported desktop browser'
              }
            >
              Open studio
            </Button>
          </div>

          <div className="flex md:hidden items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              className="w-10 h-10 rounded-[var(--radius-sm)] inline-flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-panel)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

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
              Overview
            </a>
            <a
              href="#studio"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2.5 text-[15px] font-medium text-[var(--text-primary)]"
            >
              Studio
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
            {supportsDisplayCapture && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setView('recording-setup');
                }}
                className="w-full text-left py-2.5 text-[15px] font-medium text-[var(--text-accent)] cursor-pointer"
              >
                Start recording
              </button>
            )}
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
                Cursor tracking extension
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  openInfoModal('compatibility');
                }}
                className="w-full text-left py-2 text-[14px] text-[var(--text-secondary)] cursor-pointer"
              >
                Compatibility &amp; limitations
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  openInfoModal('privacy');
                }}
                className="w-full text-left py-2 text-[14px] text-[var(--text-secondary)] cursor-pointer"
              >
                Privacy architecture
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setSupportModalOpen(true);
                }}
                className="w-full text-left py-2 text-[14px] text-[var(--text-accent)] cursor-pointer"
              >
                Support Framely
              </button>
            </div>
          </nav>
        )}
      </header>

      <main id="top" className="flex-1 w-full">
        {/* Band 1 — Flagship Product-First Hero (Obsidian) */}
        <section
          aria-labelledby="hero-heading"
          className="max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-14 pt-6 sm:pt-10 pb-10 sm:pb-20 space-y-6 sm:space-y-8"
        >
          {!isLoading && projects.length > 0 && (
            <div
              data-testid="returning-user-bar"
              className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <FolderOpen className="w-4 h-4 text-[var(--text-accent)] shrink-0" />
                <span className="text-[var(--text-muted)] shrink-0">Recent project:</span>
                <span className="font-medium text-[var(--text-primary)] truncate">
                  {projects[0].title}
                </span>
                <span className="hidden sm:inline text-[var(--text-muted)] tabular-nums">
                  {formatDuration(getEditedDurationMs(projects[0].clips))}
                </span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <a
                  href="#local-projects"
                  className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-4"
                >
                  All projects ({projects.length})
                </a>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleOpenProject(projects[0])}
                >
                  Resume latest
                </Button>
              </div>
            </div>
          )}
          {(showCompatBanner || stagedSharedPreset || orphanedSessions.length > 0) && (
            <div className="space-y-3">
              {showCompatBanner && (
                <div className="rounded-[var(--radius-md)] border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-4 py-3 flex items-start justify-between gap-3 text-[13px] text-[var(--text-primary)]">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-[var(--status-warning-text)] shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-medium">Limited browser media support detected</p>
                      <p className="text-[var(--text-secondary)] leading-relaxed">
                        {!supportsDisplayCapture &&
                          'Screen capture is unavailable in this browser; you can still import existing MP4 or WebM videos. '}
                        {!supportsWebCodecs &&
                          (supportsMediaRecorder
                            ? 'WebCodecs H.264 MP4 export is unavailable here; exports will use WebM fallback. Use desktop Chrome, Edge, or Brave for full support.'
                            : 'Video encoding (WebCodecs and MediaRecorder) is unavailable in this browser; use desktop Chrome, Edge, or Brave to record and export MP4/WebM.')}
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
                    Shared Look staged: <strong>{stagedSharedPreset.name}</strong> (applies to your next project)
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
                      <p className="font-medium text-[var(--text-primary)]">Recover unsaved recording</p>
                      <p className="text-xs text-[var(--text-secondary)]">
                        Found {orphanedSessions[0].chunkCount} interrupted chunks (
                        {formatStorageSize(orphanedSessions[0].totalBytes)}).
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

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-12 items-start pb-6 border-b border-[var(--border-subtle)]">
            <div className="lg:col-span-7">
              <h1
                id="hero-heading"
                className="text-[36px] sm:text-[48px] lg:text-[60px] leading-[1.04] tracking-[-0.032em] font-medium text-[var(--text-primary)] max-w-[18ch]"
              >
                Make every recording worth watching.
              </h1>
            </div>

            <div className="lg:col-span-5 lg:pt-1 space-y-4">
              <p className="text-[16px] sm:text-[17px] leading-[1.55] text-[var(--text-secondary)] max-w-[42ch]">
                Record and refine beautiful screen videos, right in your browser.
              </p>

              {isMobileShowcase && !showMobileEditorAnyway ? (
                <div data-testid="mobile-showcase-cta" className="space-y-3.5 pt-1">
                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      variant="primary"
                      size="lg"
                      onClick={() => {
                        setShowMobileEditorAnyway(true);
                        void handleLaunchDemo();
                      }}
                    >
                      Explore the demo
                    </Button>
                    <Button
                      variant="secondary"
                      size="lg"
                      data-testid="mobile-copy-link-btn"
                      onClick={handleCopyDesktopLink}
                      iconLeft={
                        copiedDesktopLink ? (
                          <Check className="w-4 h-4" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )
                      }
                    >
                      {copiedDesktopLink ? 'Copied' : 'Copy desktop link'}
                    </Button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="h-10 px-3 rounded-[var(--radius-md)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 text-sm font-medium cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      <span>Import clip</span>
                    </button>
                    {supportsDisplayCapture && (
                      <button
                        type="button"
                        onClick={() => setView('recording-setup')}
                        className="h-10 px-3 rounded-[var(--radius-md)] text-[var(--text-accent)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 text-sm font-medium cursor-pointer"
                      >
                        <span>Start recording</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleShareDesktopLink}
                      aria-label="Share desktop studio link"
                      className="h-10 px-3 rounded-[var(--radius-md)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 text-sm font-medium cursor-pointer"
                    >
                      <Share2 className="w-4 h-4" />
                      <span>Share</span>
                    </button>
                  </div>
                  <p className="text-[13px] text-[var(--text-muted)]">
                    {supportsDisplayCapture
                      ? 'Screen capture, demo exploration, and clip imports are available in this browser.'
                      : 'Demo exploration and clip imports work here; screen capture requires desktop Chrome, Edge, or Brave.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-3.5 pt-1">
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
                      {isGeneratingDemo && (
                        <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
                      )}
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

          <figure className="rounded-[var(--radius-media)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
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
              className="w-full aspect-video object-cover block"
            />
            <figcaption className="px-4 py-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
                <span>Sample capture exported locally from Framely</span>
                <span className="hidden md:inline text-[var(--border-control)]">·</span>
                <span className="hidden md:inline">Drop MP4, WebM, MOV, or .framely anywhere</span>
              </div>
              <button
                type="button"
                onClick={toggleHeroVideo}
                aria-label={heroVideoPlaying ? 'Pause demonstration video' : 'Play demonstration video'}
                className="inline-flex items-center gap-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium cursor-pointer px-1.5 py-0.5 rounded-[var(--radius-xs)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] shrink-0"
              >
                {heroVideoPlaying ? (
                  <Pause className="w-3.5 h-3.5" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>{heroVideoPlaying ? 'Pause' : 'Play'}</span>
              </button>
            </figcaption>
          </figure>
        </section>

        {/* Band 2 — Before & After Toggle Comparison (Obsidian) */}
        <section
          id="before-after"
          aria-labelledby="before-after-heading"
          className="scroll-mt-24 max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-14 pb-12 sm:pb-24 pt-8 sm:pt-12 border-t border-[var(--border-subtle)]"
        >
          <BeforeAfterComparison />
        </section>

        {/* Band 3 — Authentic Studio Overview & Simplified 3-Step Workflow (Elevated Dark Studio Surface) */}
        <section
          id="studio"
          aria-labelledby="studio-heading"
          className="scroll-mt-24 bg-[#111114] border-y border-[var(--border-subtle)] py-10 sm:py-20"
        >
          <div className="max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-14 space-y-8 sm:space-y-12">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-2">
                <h2
                  id="studio-heading"
                  className="text-[28px] sm:text-[40px] leading-[1.1] tracking-[-0.024em] font-medium text-[var(--text-primary)]"
                >
                  Meet your new studio.
                </h2>
                <p className="text-[16px] text-[var(--text-secondary)] max-w-[44ch]">
                  Record, edit and finish your videos in one place.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleLaunchDemo()}
                className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--text-accent)] hover:text-[var(--text-primary)] underline underline-offset-4 cursor-pointer self-start md:self-auto"
              >
                <span>Open interactive editor demo</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <figure className="rounded-[var(--radius-media)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] overflow-hidden">
              <img
                src="/media/framely-studio-overview.png"
                alt="Framely editor workspace with preview stage, timeline zoom track, and inspector controls"
                width={1440}
                height={900}
                loading="lazy"
                decoding="async"
                className="w-full h-auto block"
              />
              <figcaption className="px-4 py-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-panel)] text-xs text-[var(--text-muted)]">
                Actual Framely editor workspace showing live preview stage, multi-track zoom
                timeline, and styling controls.
              </figcaption>
            </figure>

            {/* Restrained 3-Step Typographic Sequence (No Nested Cards) */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-8 pt-7 sm:pt-10 border-t border-[var(--border-subtle)]">
              <div className="space-y-1.5">
                <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
                  01 — Record
                </h3>
                <p className="text-[14px] leading-[1.6] text-[var(--text-secondary)]">
                  Capture your screen, microphone and camera using supported browser capabilities, or
                  import existing recordings.
                </p>
              </div>
              <div className="space-y-1.5">
                <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
                  02 — Refine
                </h3>
                <p className="text-[14px] leading-[1.6] text-[var(--text-secondary)]">
                  Adjust zooms, framing, captions and timing directly on a local timeline.
                </p>
              </div>
              <div className="space-y-1.5">
                <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
                  03 — Export
                </h3>
                <p className="text-[14px] leading-[1.6] text-[var(--text-secondary)]">
                  Save your finished MP4, GIF, or PNG stills directly to disk without watermarks.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Band 4 — Editorial Feature Stories (Obsidian) */}
        <section
          aria-label="Core studio capabilities"
          className="max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-14 py-10 sm:py-20"
        >
          <FeatureStories
            onOpenExtensionModal={() => setExtensionModalOpen(true)}
            onOpenInfoModal={openInfoModal}
          />
        </section>

        {/* Returning-User Local Projects (Hidden for First-Time Visitors) */}
        {!isLoading && projects.length > 0 && (
          <section
            id="local-projects"
            aria-labelledby="recent-projects-heading"
            className="scroll-mt-24 max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-14 pb-20 pt-10 border-t border-[var(--border-subtle)] space-y-4"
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

            {showStorageTools && storageBreakdown && (
              <div
                data-testid="storage-management-panel"
                className="rounded-[var(--radius-md)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] p-4 space-y-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-medium text-[var(--text-primary)]">
                    Local IndexedDB Storage Breakdown
                  </div>
                  <div className="font-mono text-[var(--text-secondary)] tabular-nums">
                    {storageInfo ? formatStorageSize(storageInfo.usageBytes) : '0 KB'} used
                    {storageInfo?.quotaBytes
                      ? ` / ${formatStorageSize(storageInfo.quotaBytes)} browser quota`
                      : ''}
                    {storageBreakdown.orphanedCount > 0
                      ? ` · ${storageBreakdown.orphanedCount} orphaned (${formatStorageSize(storageBreakdown.orphanedBytes)})`
                      : ''}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {storageBreakdown.projects.map((item) => (
                    <div
                      key={item.projectId}
                      className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
                    >
                      <span className="truncate text-[var(--text-secondary)]">{item.title}</span>
                      <span className="font-mono text-[var(--text-primary)] shrink-0 tabular-nums">
                        {formatStorageSize(item.bytes)}
                      </span>
                    </div>
                  ))}
                </div>

                <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                  Browser-local storage is private to this device but can be evicted by your browser
                  or OS under disk pressure. Export <code className="text-[var(--text-secondary)]">.framely</code> archives for long-term backups.
                </p>
              </div>
            )}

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

        {/* Band 5 — Privacy & Local-First Section (Restrained Porcelain Editorial Surface) */}
        <section
          id="privacy"
          aria-labelledby="privacy-heading"
          className="scroll-mt-24 bg-[#F7F7F5] text-[#141416] border-y border-[#E2E1DC] py-10 sm:py-20"
        >
          <div className="max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-14 grid grid-cols-1 lg:grid-cols-12 gap-7 sm:gap-10 lg:gap-14 items-start">
            <div className="lg:col-span-5 space-y-4">
              <h2
                id="privacy-heading"
                className="text-[28px] sm:text-[40px] leading-[1.1] tracking-[-0.024em] font-medium text-[#141416]"
              >
                Your work. Your device.
              </h2>
              <p className="text-[16px] leading-[1.6] text-[#45454F] max-w-[42ch]">
                Framely processes your recordings on your device, without sending your video to a
                processing server.
              </p>
              <button
                type="button"
                onClick={() => openInfoModal('privacy')}
                className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[#3E54B0] hover:text-[#141416] underline underline-offset-4 cursor-pointer"
              >
                <span>Read privacy and network documentation</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <dl className="lg:col-span-7 divide-y divide-[#E2E1DC] border-t border-b border-[#E2E1DC]">
              <div className="py-4 grid grid-cols-1 sm:grid-cols-3 gap-2">
                <dt className="text-[14px] font-medium text-[#141416]">Local storage &amp; export</dt>
                <dd className="sm:col-span-2 text-[14px] leading-[1.55] text-[#45454F]">
                  Captured tracks and imported files stay in IndexedDB inside your browser and
                  render straight to files on disk.
                </dd>
              </div>
              <div className="py-4 grid grid-cols-1 sm:grid-cols-3 gap-2">
                <dt className="text-[14px] font-medium text-[#141416]">Permissions on demand</dt>
                <dd className="sm:col-span-2 text-[14px] leading-[1.55] text-[#45454F]">
                  Screen, camera, and microphone prompts appear only when you initiate recording.
                </dd>
              </div>
              <div className="py-4 grid grid-cols-1 sm:grid-cols-3 gap-2">
                <dt className="text-[14px] font-medium text-[#141416]">Optional companions</dt>
                <dd className="sm:col-span-2 text-[14px] leading-[1.55] text-[#45454F]">
                  Browser-tab cursor tracking uses our optional extension; native desktop tracking
                  uses a local loopback bridge when run explicitly.
                </dd>
              </div>
              <div className="py-4 grid grid-cols-1 sm:grid-cols-3 gap-2">
                <dt className="text-[14px] font-medium text-[#141416]">On-device AI downloads</dt>
                <dd className="sm:col-span-2 text-[14px] leading-[1.55] text-[#45454F]">
                  Standard page assets load when visiting the site; optional transcription,
                  background cutout, or OCR fetch public weights once on first use.
                </dd>
              </div>
            </dl>
          </div>
        </section>

        {/* Band 6 — Final Editorial Call to Action (Obsidian) */}
        <section
          aria-labelledby="final-cta-heading"
          className="max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-14 py-12 sm:py-24 text-center space-y-5"
        >
          <div className="space-y-2.5 max-w-xl mx-auto">
            <h2
              id="final-cta-heading"
              className="text-[32px] sm:text-[44px] leading-[1.1] tracking-[-0.026em] font-medium text-[var(--text-primary)]"
            >
              Ready when you are.
            </h2>
            <p className="text-[16px] text-[var(--text-secondary)]">
              Open Framely and make your next recording.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-4">
            {isMobileShowcase && !showMobileEditorAnyway && !supportsDisplayCapture ? (
              <>
                <Button variant="primary" size="lg" onClick={handleCopyDesktopLink}>
                  Copy desktop link
                </Button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileEditorAnyway(true);
                    void handleLaunchDemo();
                  }}
                  className="inline-flex items-center gap-1.5 px-2 py-2 text-[14px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-4 cursor-pointer"
                >
                  <span>Explore the demo</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </>
            ) : (
              <>
                <Button
                  variant="primary"
                  size="lg"
                  aria-label="Start recording — Open Studio Recorder"
                  onClick={() => setView('recording-setup')}
                  disabled={!supportsDisplayCapture}
                >
                  Start recording
                </Button>
                <button
                  type="button"
                  onClick={() => void handleLaunchDemo()}
                  disabled={isGeneratingDemo}
                  className="inline-flex items-center gap-1.5 px-2 py-2 text-[14px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-4 cursor-pointer"
                >
                  <span>{isGeneratingDemo ? 'Preparing demo...' : 'Explore the demo'}</span>
                  {!isGeneratingDemo && <ArrowRight className="w-3.5 h-3.5" />}
                </button>
              </>
            )}
          </div>
        </section>
      </main>

      {/* Mature Editorial Footer */}
      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-10 sm:py-14">
        <div className="max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-14 space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-7 sm:gap-10">
            <div className="md:col-span-5 space-y-3">
              <BrandLockup variant="compact" height={28} theme="dark" />
              <p className="text-[13px] leading-relaxed text-[var(--text-secondary)] max-w-[38ch]">
                Free, open-source, local-first screen recording and editing studio for modern
                desktop browsers.
              </p>
              <button
                type="button"
                data-testid="upload-audit-badge"
                onClick={() => setDiagnosticsOpen(true)}
                title="Runtime audit of fetch, XMLHttpRequest, and sendBeacon payloads in this session — click for diagnostics"
                aria-label={
                  networkAudit.uploadedBytes > 0
                    ? `Local processing (${isOnline ? 'online' : 'offline'}) · ${networkAudit.uploadedBytes} B request payload logged — Engine Status`
                    : `Local processing (${isOnline ? 'online' : 'offline'}) · No video uploads — Engine Status`
                }
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] underline underline-offset-4 cursor-pointer"
              >
                Local processing ({isOnline ? 'online' : 'offline'}) ·{' '}
                {networkAudit.uploadedBytes > 0
                  ? `${networkAudit.uploadedBytes} B request payload logged`
                  : 'No video uploads'}
              </button>
            </div>

            <div className="md:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-8 text-[13px]">
              <div className="space-y-3">
                <h3 className="font-medium text-[var(--text-primary)]">Product</h3>
                <ul className="space-y-2 text-[var(--text-secondary)]">
                  <li>
                    <button
                      type="button"
                      onClick={() => setView('recording-setup')}
                      disabled={!supportsDisplayCapture}
                      title={
                        supportsDisplayCapture
                          ? 'Open recording studio'
                          : 'Screen capture requires a supported desktop browser'
                      }
                      className="hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Studio
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => void handleLaunchDemo()}
                      className="hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      Demo
                    </button>
                  </li>
                  <li>
                    <a
                      href={`${SUPPORT_CONFIG.githubRepoUrl}#readme`}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:text-[var(--text-primary)]"
                    >
                      Documentation
                    </a>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => setExtensionModalOpen(true)}
                      className="hover:text-[var(--text-primary)] cursor-pointer text-left"
                    >
                      Cursor tracking extension
                    </button>
                  </li>
                </ul>
              </div>

              <div className="space-y-3">
                <h3 className="font-medium text-[var(--text-primary)]">Project</h3>
                <ul className="space-y-2 text-[var(--text-secondary)]">
                  <li>
                    <a
                      href={SUPPORT_CONFIG.githubRepoUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:text-[var(--text-primary)]"
                    >
                      GitHub
                    </a>
                  </li>
                  <li>
                    <a
                      href={`${SUPPORT_CONFIG.githubRepoUrl}/releases`}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:text-[var(--text-primary)]"
                    >
                      Releases
                    </a>
                  </li>
                  <li>
                    <a
                      href={buildGitHubIssueUrl('bug')}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:text-[var(--text-primary)]"
                    >
                      Report an issue
                    </a>
                  </li>
                  <li>
                    <a
                      href={`${SUPPORT_CONFIG.githubRepoUrl}/blob/main/LICENSE`}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:text-[var(--text-primary)]"
                    >
                      MIT Licence
                    </a>
                  </li>
                  <li>
                    <button
                      type="button"
                      data-testid="footer-support-btn"
                      onClick={() => setSupportModalOpen(true)}
                      className="hover:text-[var(--text-primary)] cursor-pointer text-left"
                    >
                      Support Framely
                    </button>
                  </li>
                </ul>
              </div>

              <div className="space-y-3">
                <h3 className="font-medium text-[var(--text-primary)]">Information</h3>
                <ul className="space-y-2 text-[var(--text-secondary)]">
                  <li>
                    <button
                      type="button"
                      onClick={() => openInfoModal('privacy')}
                      className="hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      Privacy
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => openInfoModal('compatibility')}
                      className="hover:text-[var(--text-primary)] cursor-pointer text-left"
                    >
                      Browser compatibility
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => openInfoModal('compatibility')}
                      className="hover:text-[var(--text-primary)] cursor-pointer text-left"
                    >
                      Known limitations
                    </button>
                  </li>
                </ul>
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
            <span>framely.works · MIT License</span>
            <span>Open-source client-side recording studio</span>
          </div>
        </div>
      </footer>

      <DiagnosticsModal open={diagnosticsOpen} onClose={() => setDiagnosticsOpen(false)} />
      <ProductInfoModal
        open={infoModalOpen}
        initialTab={infoModalTab}
        onClose={() => setInfoModalOpen(false)}
      />
    </div>
  );
}
