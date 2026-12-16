import type { CursorEvent, KeyEvent, TelemetryTrack } from '../../types/telemetry';

export type DesktopBridgeStatus = 'disconnected' | 'connecting' | 'unpaired' | 'paired';

export interface DesktopBridgeInfo {
  version: string;
  screenWidth: number;
  screenHeight: number;
  platform: string;
  cursorOnly: boolean;
  shortcutsCliEnabled: boolean;
}

export interface DesktopBridgeSnapshot {
  status: DesktopBridgeStatus;
  info: DesktopBridgeInfo | null;
  lastError: string | null;
  keyboardOptIn: boolean;
}

const BRIDGE_WS_URL = 'ws://127.0.0.1:48123';
const STOP_FINALIZE_TIMEOUT_MS = 120;

export class DesktopBridgeClient {
  private ws: WebSocket | null = null;
  private connectionId = 0;
  private status: DesktopBridgeStatus = 'disconnected';
  private info: DesktopBridgeInfo | null = null;
  private lastError: string | null = null;
  private keyboardOptIn = false;
  private leaseExpiresAtMs: number | null = null;
  private captureActive = false;
  private captureSessionId = 0;
  private finalizingSessionId: number | null = null;
  private finalizedSessionId: number | null = null;
  private captureKeyboardAuthorized = false;
  private listeners = new Set<(snap: DesktopBridgeSnapshot) => void>();
  private cursorEvents: CursorEvent[] = [];
  private keyEvents: KeyEvent[] = [];
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingPairResolve: ((ok: boolean) => void) | null = null;
  private pendingStopResolve: (() => void) | null = null;

  getSnapshot(): DesktopBridgeSnapshot {
    return {
      status: this.status,
      info: this.info,
      lastError: this.lastError,
      keyboardOptIn: this.keyboardOptIn,
    };
  }

  subscribe(fn: (snap: DesktopBridgeSnapshot) => void): () => void {
    this.listeners.add(fn);
    fn(this.getSnapshot());
    return () => {
      this.listeners.delete(fn);
    };
  }

  setKeyboardOptIn(enabled: boolean): void {
    this.keyboardOptIn = Boolean(enabled);
    if (!this.keyboardOptIn) {
      this.captureKeyboardAuthorized = false;
    }
    this.emit();
  }

  private emit() {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }

  private resolvePendingPair(ok: boolean) {
    if (this.pendingPairResolve) {
      const fn = this.pendingPairResolve;
      this.pendingPairResolve = null;
      fn(ok);
    }
  }

  private resolvePendingStop() {
    if (this.pendingStopResolve) {
      const fn = this.pendingStopResolve;
      this.pendingStopResolve = null;
      fn();
    }
  }

  private clearTelemetryBuffers() {
    this.cursorEvents = [];
    this.keyEvents = [];
  }

  private resetCaptureState(clearBuffers: boolean) {
    this.captureActive = false;
    this.captureKeyboardAuthorized = false;
    this.finalizingSessionId = null;
    this.finalizedSessionId = null;
    this.captureSessionId += 1;
    if (clearBuffers) {
      this.clearTelemetryBuffers();
    }
    this.resolvePendingStop();
  }

  private revokeAuthorization(err?: string, nextStatus: DesktopBridgeStatus = 'unpaired', clearBuffers = true) {
    this.status = nextStatus;
    this.leaseExpiresAtMs = null;
    if (nextStatus === 'disconnected') {
      this.info = null;
    } else if (this.info) {
      this.info = { ...this.info, cursorOnly: true };
    }
    if (err !== undefined) {
      this.lastError = err;
    }
    this.resetCaptureState(clearBuffers);
    this.emit();
  }

  private isSessionAuthorized(now = Date.now()): boolean {
    if (this.status !== 'paired' || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    if (this.leaseExpiresAtMs !== null && now > this.leaseExpiresAtMs) {
      this.revokeAuthorization('Desktop Bridge capture lease expired. Re-pair to continue.', 'unpaired', true);
      return false;
    }
    return true;
  }

  async connect(pairingCode?: string, keyboardOptIn?: boolean): Promise<boolean> {
    if (typeof keyboardOptIn === 'boolean') {
      this.setKeyboardOptIn(keyboardOptIn);
    }

    const cleanCode = pairingCode?.trim().toUpperCase();

    if ((this.status === 'paired' || this.status === 'unpaired') && this.ws?.readyState === WebSocket.OPEN) {
      if (this.status === 'paired' && !cleanCode && this.isSessionAuthorized()) {
        return true;
      }
      if (cleanCode) {
        return this.pair(cleanCode, this.keyboardOptIn);
      }
      return false;
    }

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.cleanupSocket();
    this.resetCaptureState(true);
    this.leaseExpiresAtMs = null;
    this.info = null;
    this.status = 'connecting';
    this.lastError = null;
    this.emit();

    const opened = await new Promise<boolean>((resolve) => {
      let settled = false;
      const connId = ++this.connectionId;
      const finish = (ok: boolean, err?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (!ok && connId === this.connectionId) {
          this.cleanupSocket();
          this.revokeAuthorization(
            err ?? 'Desktop Bridge not running on ws://127.0.0.1:48123',
            'disconnected',
            true
          );
        }
        resolve(ok);
      };

      let socket: WebSocket;
      try {
        socket = new WebSocket(BRIDGE_WS_URL);
      } catch {
        finish(false, 'WebSocket connection blocked or unavailable');
        return;
      }

      const timeout = setTimeout(() => {
        finish(false, 'Connection timed out — start framely_bridge.py locally first.');
      }, 2500);

      this.ws = socket;

      socket.onopen = () => {
        if (connId !== this.connectionId || this.ws !== socket) return;
        try {
          socket.send(JSON.stringify({ type: 'PING' }));
        } catch {
          // Ignore send failure
        }
      };

      socket.onmessage = (ev) => {
        if (connId !== this.connectionId || this.ws !== socket) return;
        try {
          const data = JSON.parse(String(ev.data)) as {
            type?: string;
            version?: string;
            screenWidth?: number;
            screenHeight?: number;
            platform?: string;
            paired?: boolean;
            cursorOnly?: boolean;
            shortcutsCliEnabled?: boolean;
            leaseExpiresInSec?: number;
            error?: string;
            cursorEvents?: CursorEvent[];
            keyEvents?: KeyEvent[];
          };

          if (data.type === 'HELLO') {
            this.status = 'unpaired';
            this.leaseExpiresAtMs = null;
            this.resetCaptureState(true);
            this.info = {
              version: data.version ?? '2.1.1',
              screenWidth: data.screenWidth ?? 1920,
              screenHeight: data.screenHeight ?? 1080,
              platform: data.platform ?? 'Desktop',
              cursorOnly: true,
              shortcutsCliEnabled: data.shortcutsCliEnabled === true,
            };
            this.lastError = null;
            this.emit();
            finish(true);
          } else if (data.type === 'PAIRED') {
            const leaseSec =
              typeof data.leaseExpiresInSec === 'number' && Number.isFinite(data.leaseExpiresInSec)
                ? data.leaseExpiresInSec
                : null;
            if (leaseSec !== null && leaseSec <= 0) {
              this.revokeAuthorization('Desktop Bridge capture lease expired. Re-pair to continue.', 'unpaired', true);
              this.resolvePendingPair(false);
              return;
            }
            const cliAllowsShortcuts = this.info?.shortcutsCliEnabled === true;
            const bridgeCursorOnly = data.cursorOnly === false && cliAllowsShortcuts ? false : true;
            this.status = 'paired';
            this.leaseExpiresAtMs = leaseSec !== null ? Date.now() + leaseSec * 1000 : null;
            this.resetCaptureState(true);
            this.info = {
              version: data.version ?? '2.1.1',
              screenWidth: data.screenWidth ?? 1920,
              screenHeight: data.screenHeight ?? 1080,
              platform: data.platform ?? 'Desktop',
              cursorOnly: bridgeCursorOnly,
              shortcutsCliEnabled: cliAllowsShortcuts,
            };
            this.lastError = null;
            this.emit();
            this.resolvePendingPair(true);
          } else if (data.type === 'AUTH_ERROR') {
            this.revokeAuthorization(
              data.error ?? 'Bridge authorization failed. Check your pairing code.',
              'unpaired',
              true
            );
            this.resolvePendingPair(false);
          } else if (data.type === 'AUTHORIZATION_REVOKED') {
            if (this.finalizingSessionId !== null && this.finalizingSessionId === this.captureSessionId) {
              // Normal STOP_CAPTURE completion: bridge already delivered final TELEMETRY before revoking.
              // Keep buffered events for stopCapture() to snapshot and clear, while rejecting any further frames.
              this.finalizedSessionId = this.finalizingSessionId;
              this.status = 'unpaired';
              this.leaseExpiresAtMs = null;
              this.captureActive = false;
              this.captureKeyboardAuthorized = false;
              this.finalizingSessionId = null;
              this.captureSessionId += 1;
              if (this.info) {
                this.info = { ...this.info, cursorOnly: true };
              }
              this.emit();
              this.resolvePendingStop();
            } else {
              this.revokeAuthorization(undefined, 'unpaired', true);
            }
          } else if (data.type === 'TELEMETRY') {
            if (!this.captureActive || !this.isSessionAuthorized()) {
              return;
            }
            if (Array.isArray(data.cursorEvents)) {
              this.cursorEvents.push(...data.cursorEvents);
            }
            if (
              this.captureKeyboardAuthorized &&
              this.keyboardOptIn &&
              this.info?.cursorOnly === false &&
              Array.isArray(data.keyEvents)
            ) {
              this.keyEvents.push(...data.keyEvents);
            }
          }
        } catch {
          // Ignore malformed frame
        }
      };

      socket.onerror = () => {
        if (connId !== this.connectionId || this.ws !== socket) return;
        finish(false, 'Could not reach local bridge on ws://127.0.0.1:48123.');
      };

      socket.onclose = () => {
        if (connId !== this.connectionId || this.ws !== socket) return;
        this.resolvePendingPair(false);
        if (!settled) {
          finish(false, 'Bridge closed connection (check allowed origin / --dev flag).');
        } else {
          this.ws = null;
          this.revokeAuthorization(undefined, 'disconnected', true);
        }
      };
    });

    if (!opened) return false;
    if (cleanCode) {
      return this.pair(cleanCode, this.keyboardOptIn);
    }
    return this.isSessionAuthorized();
  }

  async pair(pairingCode: string, keyboardOptIn = this.keyboardOptIn): Promise<boolean> {
    this.setKeyboardOptIn(keyboardOptIn);
    const trimmed = pairingCode.trim().toUpperCase();
    if (!trimmed) {
      this.revokeAuthorization('Enter the pairing code printed in your bridge terminal.', 'unpaired', true);
      return false;
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.revokeAuthorization(undefined, 'disconnected', true);
      return false;
    }
    this.resetCaptureState(true);
    this.resolvePendingPair(false);
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        if (this.pendingPairResolve === resolveFn) {
          this.pendingPairResolve = null;
          this.revokeAuthorization('Pairing timed out.', 'unpaired', true);
          resolve(false);
        }
      }, 2500);
      const resolveFn = (ok: boolean) => {
        clearTimeout(timer);
        resolve(ok);
      };
      this.pendingPairResolve = resolveFn;
      try {
        this.ws!.send(
          JSON.stringify({
            type: 'PAIR',
            token: trimmed,
            keyboardOptIn: this.keyboardOptIn,
          })
        );
      } catch {
        this.pendingPairResolve = null;
        clearTimeout(timer);
        this.revokeAuthorization('Failed to send pairing request.', 'unpaired', true);
        resolve(false);
      }
    });
  }

  startCapture(): boolean {
    this.resetCaptureState(true);
    if (!this.isSessionAuthorized()) {
      return false;
    }
    try {
      this.ws!.send(
        JSON.stringify({
          type: 'START_CAPTURE',
          epoch: Date.now(),
          keyboardOptIn: this.keyboardOptIn,
        })
      );
    } catch {
      this.revokeAuthorization('Could not start Desktop Bridge capture.', 'unpaired', true);
      return false;
    }
    this.captureActive = true;
    this.captureKeyboardAuthorized = Boolean(
      this.keyboardOptIn && this.info !== null && this.info.cursorOnly === false
    );
    return true;
  }

  cancelCapture(): void {
    const canNotifyStop = this.captureActive && this.isSessionAuthorized();
    if (canNotifyStop && this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: 'STOP_CAPTURE' }));
      } catch {
        // Ignore
      }
    }
    if (this.status === 'paired') {
      this.revokeAuthorization(undefined, 'unpaired', true);
    } else {
      this.resetCaptureState(true);
    }
  }

  async stopCapture(): Promise<TelemetryTrack | null> {
    if (!this.captureActive || !this.isSessionAuthorized()) {
      this.resetCaptureState(true);
      return null;
    }

    const sessionId = this.captureSessionId;
    const keyboardAuthorizedForSession = this.captureKeyboardAuthorized;
    this.finalizingSessionId = sessionId;
    this.finalizedSessionId = null;

    await new Promise<void>((resolve) => {
      let done = false;
      const finishWait = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (this.pendingStopResolve === finishWait) {
          this.pendingStopResolve = null;
        }
        resolve();
      };
      const timer = setTimeout(finishWait, STOP_FINALIZE_TIMEOUT_MS);
      this.pendingStopResolve = finishWait;

      try {
        this.ws!.send(JSON.stringify({ type: 'STOP_CAPTURE' }));
      } catch {
        finishWait();
      }
    });

    // If capture was aborted/reset externally during stop wait, discard stale buffers.
    const completedNormally =
      this.finalizingSessionId === sessionId || this.finalizedSessionId === sessionId;

    if (!completedNormally) {
      this.resetCaptureState(true);
      return null;
    }

    const cursorEvents = [...this.cursorEvents];
    const keyEvents = keyboardAuthorizedForSession ? [...this.keyEvents] : [];
    const viewportWidth = this.info?.screenWidth;
    const viewportHeight = this.info?.screenHeight;

    this.clearTelemetryBuffers();
    this.captureActive = false;
    this.captureKeyboardAuthorized = false;
    this.finalizingSessionId = null;
    this.finalizedSessionId = null;
    if (this.captureSessionId === sessionId) {
      this.captureSessionId += 1;
    }
    if (this.status === 'paired') {
      this.status = 'unpaired';
      this.leaseExpiresAtMs = null;
      if (this.info) {
        this.info = { ...this.info, cursorOnly: true };
      }
      this.emit();
    }

    if (cursorEvents.length === 0 && keyEvents.length === 0) {
      return null;
    }

    return {
      source: 'desktop-bridge',
      viewportWidth,
      viewportHeight,
      cursorEvents,
      keyEvents,
    };
  }

  private cleanupSocket() {
    this.connectionId += 1;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
  }

  disconnect() {
    this.resolvePendingPair(false);
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.cleanupSocket();
    this.revokeAuthorization(undefined, 'disconnected', true);
  }
}

export const desktopBridgeClient = new DesktopBridgeClient();
