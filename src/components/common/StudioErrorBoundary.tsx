import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Archive, Copy, Check, ExternalLink, RotateCcw } from 'lucide-react';
import { APP_LABEL } from '../../config/appVersion';
import { buildGitHubIssueUrl } from '../../config/support';
import { exportFramelyArchive } from '../../engine/storage/projectArchive';
import { useProjectStore } from '../../store/useProjectStore';

interface StudioErrorBoundaryProps {
  children: ReactNode;
}

interface StudioErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  errorStack: string;
  copied: boolean;
  isExportingBackup: boolean;
  backupMessage: string | null;
}

export class StudioErrorBoundary extends Component<
  StudioErrorBoundaryProps,
  StudioErrorBoundaryState
> {
  state: StudioErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
    errorStack: '',
    copied: false,
    isExportingBackup: false,
    backupMessage: null,
  };

  static getDerivedStateFromError(error: Error): Partial<StudioErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected runtime error',
      errorStack: error?.stack || '',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Framely StudioErrorBoundary caught runtime error:', error, info);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleEmergencyBackup = async () => {
    const project = useProjectStore.getState().project;
    if (!project) {
      this.setState({ backupMessage: 'No active project in memory to back up.' });
      return;
    }

    this.setState({ isExportingBackup: true, backupMessage: null });
    try {
      const { blob, filename } = await exportFramelyArchive(project);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      this.setState({
        isExportingBackup: false,
        backupMessage: `Saved emergency backup ${filename}`,
      });
    } catch (err) {
      this.setState({
        isExportingBackup: false,
        backupMessage: err instanceof Error ? err.message : 'Emergency backup failed.',
      });
    }
  };

  private handleCopyDetails = () => {
    const payload = JSON.stringify(
      {
        app: APP_LABEL,
        error: this.state.errorMessage,
        stack: this.state.errorStack.slice(0, 1200),
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
      },
      null,
      2
    );

    navigator.clipboard
      ?.writeText(payload)
      .then(() => {
        this.setState({ copied: true });
        setTimeout(() => this.setState({ copied: false }), 2000);
      })
      .catch(() => {});
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const issueSummary = JSON.stringify(
      {
        app: APP_LABEL,
        error: this.state.errorMessage,
        stack: this.state.errorStack.slice(0, 800),
      },
      null,
      2
    );
    const hasProject = Boolean(useProjectStore.getState().project);

    return (
      <div className="min-h-screen bg-[#09090B] text-zinc-100 flex items-center justify-center p-6">
        <div className="w-full max-w-lg rounded-2xl bg-[#111115] border border-[#27272A] shadow-2xl p-6 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 text-rose-400" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-zinc-100">
                Framely encountered an unexpected error
              </h1>
              <p className="text-xs text-zinc-400 mt-1">
                Your local IndexedDB project remains intact. You can reload the studio or download
                an emergency `.framely` archive before refreshing.
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-1.5">
            <p className="text-[11px] font-mono text-rose-300 break-words">
              {this.state.errorMessage}
            </p>
            {this.state.errorStack && (
              <pre className="text-[10px] font-mono text-zinc-500 max-h-28 overflow-auto whitespace-pre-wrap">
                {this.state.errorStack}
              </pre>
            )}
          </div>

          {this.state.backupMessage && (
            <div className="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
              {this.state.backupMessage}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              onClick={this.handleReload}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reload Editor
            </button>

            {hasProject && (
              <button
                onClick={() => void this.handleEmergencyBackup()}
                disabled={this.state.isExportingBackup}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-xs font-medium cursor-pointer disabled:opacity-60 transition-colors"
              >
                <Archive className="w-3.5 h-3.5 text-amber-400" />
                {this.state.isExportingBackup ? 'Packing...' : 'Emergency Backup (.framely)'}
              </button>
            )}
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-zinc-800/80">
            <button
              onClick={this.handleCopyDetails}
              className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
            >
              {this.state.copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {this.state.copied ? 'Copied Details' : 'Copy Error Details'}
            </button>

            <a
              href={buildGitHubIssueUrl('bug', issueSummary)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-[#8FA2F2] hover:text-[#C5D0FA]"
            >
              Report Bug on GitHub
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </div>
    );
  }
}
