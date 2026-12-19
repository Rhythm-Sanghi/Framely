export type CaptureMode = 'screen' | 'camera' | 'audio';
export type MobilePlatform = 'ios' | 'android' | 'desktop';

export interface CapabilityEnvironment {
  isSecureContext: boolean;
  hasMediaDevices: boolean;
  hasGetDisplayMedia: boolean;
  hasGetUserMedia: boolean;
  hasMediaRecorder: boolean;
  isTypeSupported?: (mime: string) => boolean;
  hasAudioContext: boolean;
  hasIndexedDB: boolean;
  hasWebCodecs: boolean;
  hasFilePicker: boolean;
  hasDocPip: boolean;
  hasRegionCapture?: boolean;
  hasElementCapture?: boolean;
  isStandalonePwa?: boolean;
  userAgent?: string;
  maxTouchPoints?: number;
}

export interface BrowserCapabilities {
  isSecureContext: boolean;
  canRecordScreen: boolean;
  canRecordScreenWithSystemAudio: boolean;
  canRecordCamera: boolean;
  canRecordMicrophone: boolean;
  canRecordScreenAndCamera: boolean;
  canRecordAny: boolean;
  canImportVideo: boolean;
  canImportAudio: boolean;
  canEdit: boolean;
  canExportWebCodecs: boolean;
  canExportWebM: boolean;
  canDirectToDisk: boolean;
  hasDocPip: boolean;
  hasRegionCapture: boolean;
  hasElementCapture: boolean;
  isStandalonePwa: boolean;
  videoMimeTypes: string[];
  audioMimeTypes: string[];
  recommendedMode: CaptureMode | null;
  likelyMobileDevice: boolean;
  mobilePlatform: MobilePlatform;
  displayCaptureLimitationReason: string | null;
}

const VIDEO_MIME_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=h264,opus',
  'video/webm',
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4',
] as const;

const AUDIO_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/ogg;codecs=opus',
] as const;

export function readBrowserEnvironment(): CapabilityEnvironment {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const win = typeof window !== 'undefined' ? window : undefined;
  const mr = typeof MediaRecorder !== 'undefined' ? MediaRecorder : undefined;
  const standalone =
    Boolean(win?.matchMedia?.('(display-mode: standalone)')?.matches) ||
    Boolean((nav as unknown as { standalone?: boolean } | undefined)?.standalone);

  return {
    isSecureContext: win ? Boolean(win.isSecureContext) : false,
    hasMediaDevices: Boolean(nav?.mediaDevices),
    hasGetDisplayMedia: Boolean(nav?.mediaDevices && typeof nav.mediaDevices.getDisplayMedia === 'function'),
    hasGetUserMedia: Boolean(nav?.mediaDevices && typeof nav.mediaDevices.getUserMedia === 'function'),
    hasMediaRecorder: Boolean(mr),
    isTypeSupported: mr && typeof mr.isTypeSupported === 'function' ? (m) => mr.isTypeSupported(m) : undefined,
    hasAudioContext: typeof AudioContext !== 'undefined',
    hasIndexedDB: typeof indexedDB !== 'undefined',
    hasWebCodecs: typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined',
    hasFilePicker: Boolean(win && 'showSaveFilePicker' in win),
    hasDocPip: Boolean(win && 'documentPictureInPicture' in win),
    hasRegionCapture: typeof (globalThis as { CropTarget?: unknown }).CropTarget !== 'undefined',
    hasElementCapture: typeof (globalThis as { RestrictionTarget?: unknown }).RestrictionTarget !== 'undefined',
    isStandalonePwa: standalone,
    userAgent: nav?.userAgent ?? '',
    maxTouchPoints: nav?.maxTouchPoints ?? 0,
  };
}

/**
 * Evaluates actual recording, import, editing, and export capabilities from live browser APIs,
 * secure-context status, and supported MIME containers without relying solely on screen size or UA.
 */
export function evaluateCapabilities(env: CapabilityEnvironment): BrowserCapabilities {
  const supportsMime = env.isTypeSupported ?? (() => env.hasMediaRecorder);

  const videoMimeTypes = env.hasMediaRecorder
    ? VIDEO_MIME_CANDIDATES.filter((m) => {
        try {
          return supportsMime(m);
        } catch {
          return false;
        }
      })
    : [];

  const audioMimeTypes = env.hasMediaRecorder
    ? AUDIO_MIME_CANDIDATES.filter((m) => {
        try {
          return supportsMime(m);
        } catch {
          return false;
        }
      })
    : [];

  const hasVideoRecorder = env.hasMediaRecorder && (videoMimeTypes.length > 0 || !env.isTypeSupported);
  const hasAudioRecorder =
    env.hasMediaRecorder && (audioMimeTypes.length > 0 || videoMimeTypes.length > 0 || !env.isTypeSupported);

  const mediaApisUsable = env.isSecureContext && env.hasMediaDevices;
  const canRecordScreen = Boolean(mediaApisUsable && env.hasGetDisplayMedia && hasVideoRecorder);
  const canRecordCamera = Boolean(mediaApisUsable && env.hasGetUserMedia && hasVideoRecorder);
  const canRecordMicrophone = Boolean(mediaApisUsable && env.hasGetUserMedia && hasAudioRecorder);
  const canRecordScreenAndCamera = Boolean(canRecordScreen && canRecordCamera);
  const canRecordAny = Boolean(canRecordScreen || canRecordCamera || canRecordMicrophone);

  const canEdit = env.hasIndexedDB;
  const canImportVideo = canEdit;
  const canImportAudio = canEdit && env.hasAudioContext;
  const canExportWebCodecs = env.hasWebCodecs;
  const canExportWebM = hasVideoRecorder;
  const canDirectToDisk = env.isSecureContext && env.hasFilePicker;

  const ua = env.userAgent ?? '';
  const isIos = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && (env.maxTouchPoints ?? 0) > 1);
  const isAndroid = /Android/i.test(ua);
  const mobilePlatform: MobilePlatform = isIos ? 'ios' : isAndroid ? 'android' : 'desktop';
  const likelyMobileDevice = mobilePlatform !== 'desktop' || ((env.maxTouchPoints ?? 0) > 1 && !canRecordScreen);

  let displayCaptureLimitationReason: string | null = null;
  if (!canRecordScreen) {
    if (!env.isSecureContext) {
      displayCaptureLimitationReason = 'Browser capture requires HTTPS (a secure context).';
    } else if (!env.hasGetDisplayMedia) {
      displayCaptureLimitationReason =
        mobilePlatform === 'ios'
          ? 'Safari on iOS/iPadOS does not allow capturing your screen from a web page. Use iOS Control Center’s built-in screen recorder and import the video here, or record your camera or voice directly.'
          : mobilePlatform === 'android'
          ? 'This mobile browser does not allow capturing your screen from a web page. Use Android’s built-in screen recorder and import the video here, or record your camera or voice directly.'
          : 'This browser does not allow capturing your screen from a web page. Use your device’s built-in screen recorder and import the video here, or record your camera directly.';
    } else if (!hasVideoRecorder) {
      displayCaptureLimitationReason =
        'MediaRecorder video encoding is unavailable in this browser.';
    }
  }

  const recommendedMode: CaptureMode | null = canRecordScreen
    ? 'screen'
    : canRecordCamera
    ? 'camera'
    : canRecordMicrophone
    ? 'audio'
    : null;

  return {
    isSecureContext: env.isSecureContext,
    canRecordScreen,
    canRecordScreenWithSystemAudio: canRecordScreen,
    canRecordCamera,
    canRecordMicrophone,
    canRecordScreenAndCamera,
    canRecordAny,
    canImportVideo,
    canImportAudio,
    canEdit,
    canExportWebCodecs,
    canExportWebM,
    canDirectToDisk,
    hasDocPip: env.hasDocPip,
    hasRegionCapture: Boolean(env.hasRegionCapture),
    hasElementCapture: Boolean(env.hasElementCapture),
    isStandalonePwa: Boolean(env.isStandalonePwa),
    videoMimeTypes: [...videoMimeTypes],
    audioMimeTypes: [...audioMimeTypes],
    recommendedMode,
    likelyMobileDevice,
    mobilePlatform,
    displayCaptureLimitationReason,
  };
}

export function getBrowserCapabilities(): BrowserCapabilities {
  return evaluateCapabilities(readBrowserEnvironment());
}

export async function queryMediaPermissionState(
  name: 'camera' | 'microphone'
): Promise<PermissionState | 'unsupported'> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return 'unsupported';
  }
  try {
    const status = await navigator.permissions.query({ name: name as PermissionName });
    return status.state;
  } catch {
    return 'unsupported';
  }
}
