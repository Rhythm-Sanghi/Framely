import { hasAnyActiveCrossTabOperation } from '../../db/recordingSessionLocks';
import { hasPendingProjectSave, useProjectStoreBase as useProjectStore } from '../../store/useProjectStoreBase';

export type BusyOperationKind = 'export' | 'import' | 'ai' | 'recovery';

export interface SwUpdateSafetyResult {
  safe: boolean;
  reason: string | null;
  crossTabBlocked: boolean;
}

/**
 * Evaluates synchronous in-tab state to determine whether applying a Service Worker
 * update (`SKIP_WAITING` + reload) would interrupt active user work or discard unsaved state.
 */
export function getLocalSwUpdateBlockReason(): string | null {
  const state = useProjectStore.getState();

  if (state.view === 'recording') {
    return 'Finish your active recording before updating.';
  }
  if (state.isExportModalOpen || state.activeOperations.export > 0) {
    return 'Finish or close your export before updating.';
  }
  if (state.activeOperations.import > 0) {
    return 'Wait for the current project import to finish before updating.';
  }
  if (state.activeOperations.ai > 0) {
    return 'Wait for on-device AI processing to finish before updating.';
  }
  if (state.activeOperations.recovery > 0) {
    return 'Wait for recording recovery to finish before updating.';
  }
  if (state.view === 'editor' && state.isDemo) {
    return 'Keep a copy of the demo or return to Projects before reloading.';
  }
  if (state.view === 'editor' && hasPendingProjectSave()) {
    return state.saveStatus === 'error'
      ? 'Could not save the project. Retry saving before reloading.'
      : 'Waiting for local project save to finish before updating.';
  }

  return null;
}

/**
 * Checks both in-tab busy state and cross-tab recording/OPFS Web Locks before
 * allowing a waiting Service Worker to activate and reload the page.
 */
export async function checkSwUpdateSafety(): Promise<SwUpdateSafetyResult> {
  const localReason = getLocalSwUpdateBlockReason();
  if (localReason) {
    return { safe: false, reason: localReason, crossTabBlocked: false };
  }

  const crossTab = await hasAnyActiveCrossTabOperation();
  if (crossTab.recording) {
    return {
      safe: false,
      reason: 'Another Framely tab is actively recording. Stop recording there before updating.',
      crossTabBlocked: true,
    };
  }
  if (crossTab.exporting) {
    return {
      safe: false,
      reason: 'Another Framely tab is exporting a video. Finish exporting there before updating.',
      crossTabBlocked: true,
    };
  }

  return { safe: true, reason: null, crossTabBlocked: false };
}
