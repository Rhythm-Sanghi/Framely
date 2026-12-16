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

class DesktopBridgeClient {
  private ws: WebSocket | null = null;
  private status: DesktopBridgeStatus = 'disconnected';
  private info: DesktopBridgeInfo | null = null;
  private lastError: string | null = null;
  private keyboardOptIn = false;
  private listeners = new Set<(snap: DesktopBridgeSnapshot) => void>();
  private cursorEvents: CursorEvent[] = [];
  private keyEvents: KeyEvent[] = [];
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingPairResolve: ((ok: boolean) => void) | null = null;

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

  async connect(pairingCode?: string, keyboardOptIn?: boolean): Promise<boolean> {
    if (typeof keyboardOptIn === 'boolean') {
      this.keyboardOptIn = keyboardOptIn;
    }

    const cleanCode = pairingCode?.trim().toUpperCase();

    if ((this.status === 'paired' || this.status === 'unpaired') && this.ws?.readyState === WebSocket.OPEN) {
      if (this.status === 'paired' && !cleanCode) {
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
    this.status = 'connecting';
    this.lastError = null;
    this.emit();

    const opened = await new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (ok: boolean, err?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (!ok) {
          this.status = 'disconnected';
          this.info = null;
          this.lastError = err ?? 'Desktop Bridge not running on ws://127.0.0.1:48123';
          this.cleanupSocket();
        }
        this.emit();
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
        try {
          socket.send(JSON.stringify({ type: 'PING' }));
        } catch {
          // Ignore send failure
        }
      };

      socket.onmessage = (ev) => {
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
            error?: string;
            cursorEvents?: CursorEvent[];
            keyEvents?: KeyEvent[];
          };

          if (data.type === 'HELLO') {
            this.status = data.paired ? 'paired' : 'unpaired';
            this.info = {
              version: data.version ?? '2.1.1',
              screenWidth: data.screenWidth ?? 1920,
              screenHeight: data.screenHeight ?? 1080,
              platform: data.platform ?? 'Desktop',
              cursorOnly: !this.keyboardOptIn,
              shortcutsCliEnabled: Boolean(data.shortcutsCliEnabled),
            };
            this.lastError = null;
            finish(true);
          } else if (data.type === 'PAIRED') {
            this.status = 'paired';
            this.info = {
              version: data.version ?? '2.1.1',
              screenWidth: data.screenWidth ?? 1920,
              screenHeight: data.screenHeight ?? 1080,
              platform: data.platform ?? 'Desktop',
              cursorOnly: Boolean(data.cursorOnly ?? true),
              shortcutsCliEnabled: Boolean(!(data.cursorOnly ?? true) || this.info?.shortcutsCliEnabled),
            };
            this.lastError = null;
            this.emit();
            this.resolvePendingPair(true);
          } else if (data.type === 'AUTH_ERROR') {
            this.status = 'unpaired';
            this.lastError = data.error ?? 'Bridge authorization failed. Check your pairing code.';
            this.emit();
            this.resolvePendingPair(false);
          } else if (data.type === 'AUTHORIZATION_REVOKED') {
            this.status = 'unpaired';
            this.emit();
          } else if (data.type === 'TELEMETRY') {
            if (Array.isArray(data.cursorEvents)) {
              this.cursorEvents.push(...data.cursorEvents);
            }
            if (Array.isArray(data.keyEvents)) {
              this.keyEvents.push(...data.keyEvents);
            }
          }
        } catch {
          // Ignore malformed frame
        }
      };

      socket.onerror = () => {
        finish(false, 'Could not reach local bridge on ws://127.0.0.1:48123.');
      };

      socket.onclose = () => {
        this.resolvePendingPair(false);
        if (!settled) {
          finish(false, 'Bridge closed connection (check allowed origin / --dev flag).');
        } else if (this.ws === socket) {
          this.status = 'disconnected';
          this.info = null;
          this.ws = null;
          this.emit();
        }
      };
    });

    if (!opened) return false;
    if (cleanCode) {
      return this.pair(cleanCode, this.keyboardOptIn);
    }
    return (this.status as DesktopBridgeStatus) === 'paired';
  }

  async pair(pairingCode: string, keyboardOptIn = this.keyboardOptIn): Promise<boolean> {
    this.keyboardOptIn = Boolean(keyboardOptIn);
    const trimmed = pairingCode.trim().toUpperCase();
    if (!trimmed) {
      this.lastError = 'Enter the pairing code printed in your bridge terminal.';
      this.emit();
      return false;
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.resolvePendingPair(false);
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        if (this.pendingPairResolve === resolveFn) {
          this.pendingPairResolve = null;
          this.lastError = 'Pairing timed out.';
          this.emit();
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
        resolve(false);
      }
    });
  }

  startCapture(): boolean {
    this.cursorEvents = [];
    this.keyEvents = [];
    if (this.status !== 'paired' || this.ws?.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.ws.send(
      JSON.stringify({
        type: 'START_CAPTURE',
        epoch: Date.now(),
        keyboardOptIn: this.keyboardOptIn,
      })
    );
    return true;
  }

  async stopCapture(): Promise<TelemetryTrack | null> {
    if (this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: 'STOP_CAPTURE' }));
        await new Promise((r) => setTimeout(r, 120));
      } catch {
        // Ignore
      }
    }
    if (this.status === 'paired') {
      this.status = 'unpaired';
      this.emit();
    }
    if (this.cursorEvents.length === 0 && this.keyEvents.length === 0) {
      return null;
    }
    return {
      source: 'desktop-bridge',
      viewportWidth: this.info?.screenWidth,
      viewportHeight: this.info?.screenHeight,
      cursorEvents: [...this.cursorEvents],
      keyEvents: [...this.keyEvents],
    };
  }

  private cleanupSocket() {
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
    this.status = 'disconnected';
    this.info = null;
    this.emit();
  }
}

export const desktopBridgeClient = new DesktopBridgeClient();
