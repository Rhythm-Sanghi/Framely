/**
 * Lightweight runtime network-upload auditor installed once at app startup.
 * Measures actual outgoing request payload bytes across `fetch`, `XMLHttpRequest`,
 * and `navigator.sendBeacon` so the "0 B Uploaded" privacy badge reflects live
 * runtime measurements instead of static marketing text.
 */

export interface NetworkAuditSnapshot {
  uploadedBytes: number;
  uploadRequestCount: number;
  externalFetchHosts: string[];
  active: boolean;
}

const listeners = new Set<() => void>();
let snapshot: NetworkAuditSnapshot = {
  uploadedBytes: 0,
  uploadRequestCount: 0,
  externalFetchHosts: [],
  active: false,
};
let installed = false;

function emit() {
  listeners.forEach((fn) => fn());
}

function estimateBodyBytes(body: unknown): number {
  if (!body) return 0;
  if (typeof body === 'string') return new TextEncoder().encode(body).byteLength;
  if (body instanceof Blob) return body.size;
  if (body instanceof ArrayBuffer) return body.byteLength;
  if (ArrayBuffer.isView(body)) return body.byteLength;
  if (body instanceof URLSearchParams) return new TextEncoder().encode(body.toString()).byteLength;
  if (body instanceof FormData) {
    let total = 0;
    body.forEach((v) => {
      total += v instanceof Blob ? v.size : new TextEncoder().encode(String(v)).byteLength;
    });
    return total;
  }
  return 0;
}

function recordOutgoingRequest(urlStr: string, method: string, bodyBytes: number) {
  let host = '';
  try {
    const parsed = new URL(
      urlStr,
      typeof window !== 'undefined' ? window.location.origin : 'https://framely.works'
    );
    const sameOrigin = typeof window !== 'undefined' && parsed.origin === window.location.origin;
    const isLoopback = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
    if (!sameOrigin && !isLoopback && parsed.protocol.startsWith('http')) {
      host = parsed.host;
    }
  } catch {
    host = '';
  }

  const normalizedMethod = method.toUpperCase();
  const isUpload = bodyBytes > 0 && !['GET', 'HEAD', 'OPTIONS'].includes(normalizedMethod);
  const nextHosts =
    host && !snapshot.externalFetchHosts.includes(host)
      ? [...snapshot.externalFetchHosts, host]
      : snapshot.externalFetchHosts;

  if (isUpload || nextHosts !== snapshot.externalFetchHosts) {
    snapshot = {
      ...snapshot,
      uploadedBytes: snapshot.uploadedBytes + (isUpload ? bodyBytes : 0),
      uploadRequestCount: snapshot.uploadRequestCount + (isUpload ? 1 : 0),
      externalFetchHosts: nextHosts,
    };
    emit();
  }
}

export function installNetworkAudit(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  snapshot = { ...snapshot, active: true };

  if (typeof window.fetch === 'function') {
    const origFetch = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      try {
        const url =
          typeof input === 'string'
            ? input
            : input instanceof URL
            ? input.href
            : input.url;
        const method = init?.method || (input instanceof Request ? input.method : 'GET');
        const bytes = estimateBodyBytes(init?.body);
        recordOutgoingRequest(url, method, bytes);
      } catch {
        // Never block runtime fetch if audit inspection fails
      }
      return origFetch(input, init);
    };
  }

  if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    const origBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url: string | URL, data?: BodyInit | null) => {
      try {
        recordOutgoingRequest(String(url), 'POST', estimateBodyBytes(data));
      } catch {
        // Ignore audit inspection errors
      }
      return origBeacon(url, data);
    };
  }

  if (typeof XMLHttpRequest !== 'undefined') {
    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;
    const metaMap = new WeakMap<XMLHttpRequest, { method: string; url: string }>();

    XMLHttpRequest.prototype.open = function (
      method: string,
      url: string | URL,
      async?: boolean,
      username?: string | null,
      password?: string | null
    ) {
      metaMap.set(this, { method, url: String(url) });
      return origOpen.call(this, method, url, async ?? true, username, password);
    };

    XMLHttpRequest.prototype.send = function (body?: Document | XMLHttpRequestBodyInit | null) {
      const meta = metaMap.get(this);
      if (meta) {
        recordOutgoingRequest(meta.url, meta.method, estimateBodyBytes(body));
      }
      return (origSend as (this: XMLHttpRequest, b?: unknown) => void).call(this, body);
    };
  }
}

export function getNetworkAuditSnapshot(): NetworkAuditSnapshot {
  return snapshot;
}

export function subscribeNetworkAudit(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function formatAuditBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
