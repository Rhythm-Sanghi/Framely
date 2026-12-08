import type { CursorEvent, KeyEvent, TelemetryTrack } from '../../types/telemetry';

export type DesktopBridgeStatus = 'disconnected' | 'connecting' | 'connected';

export interface DesktopBridgeInfo {
  version: string;
  screenWidth: number;
  screenHeight: number;
  platform: string;
}

export interface DesktopBridgeSnapshot {
  status: DesktopBridgeStatus;
  info: DesktopBridgeInfo | null;
  lastError: string | null;
}

const BRIDGE_WS_URL = 'ws://127.0.0.1:48123';

class DesktopBridgeClient {
  private ws: WebSocket | null = null;
  private status: DesktopBridgeStatus = 'disconnected';
  private info: DesktopBridgeInfo | null = null;
  private lastError: string | null = null;
  private listeners = new Set<(snap: DesktopBridgeSnapshot) => void>();
  private cursorEvents: CursorEvent[] = [];
  private keyEvents: KeyEvent[] = [];
  private manualDisconnect = false;
  private hasInitiatedConnect = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  getSnapshot(): DesktopBridgeSnapshot {
    return {
      status: this.status,
      info: this.info,
      lastError: this.lastError,
    };
  }

  subscribe(fn: (snap: DesktopBridgeSnapshot) => void): () => void {
    this.listeners.add(fn);
    fn(this.getSnapshot());
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }

  async connect(isRetry = false): Promise<boolean> {
    if (this.status === 'connected' && this.ws?.readyState === WebSocket.OPEN) {
      return true;
    }
    this.manualDisconnect = false;
    this.hasInitiatedConnect = true;
    if (!isRetry) {
      this.reconnectAttempts = 0;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.cleanupSocket();
    this.status = 'connecting';
    this.lastError = null;
    this.emit();

    return new Promise<boolean>((resolve) => {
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
        finish(false, 'Connection timed out — start framely_bridge.py first.');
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
            cursorEvents?: CursorEvent[];
            keyEvents?: KeyEvent[];
          };

          if (data.type === 'HELLO') {
            this.status = 'connected';
            this.reconnectAttempts = 0;
            this.info = {
              version: data.version ?? '1.0.0',
              screenWidth: data.screenWidth ?? 1920,
              screenHeight: data.screenHeight ?? 1080,
              platform: data.platform ?? 'Desktop',
            };
            this.lastError = null;
            finish(true);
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
        if (!settled) {
          finish(false, 'Bridge closed before completing handshake.');
        } else if (this.ws === socket) {
          this.status = 'disconnected';
          this.info = null;
          this.ws = null;
          this.emit();
          if (
            this.hasInitiatedConnect &&
            !this.manualDisconnect &&
            this.reconnectAttempts < 3
          ) {
            const delayMs = 800 * Math.pow(2, this.reconnectAttempts);
            this.reconnectAttempts += 1;
            this.reconnectTimer = setTimeout(() => {
              void this.connect(true);
            }, delayMs);
          }
        }
      };
    });
  }

  startCapture(): boolean {
    this.cursorEvents = [];
    this.keyEvents = [];
    if (this.status !== 'connected' || this.ws?.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.ws.send(JSON.stringify({ type: 'START_CAPTURE', epoch: Date.now() }));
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
    this.manualDisconnect = true;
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
