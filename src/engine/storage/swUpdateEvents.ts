export const SW_UPDATE_EVENT = 'framely:sw-update-ready';

let pendingWaitingSw: ServiceWorker | null = null;

if (typeof window !== 'undefined') {
  window.addEventListener(SW_UPDATE_EVENT, (ev: Event) => {
    const worker = (ev as CustomEvent<ServiceWorker | null>).detail;
    if (worker) {
      pendingWaitingSw = worker;
    }
  });
}

export function getPendingSwUpdate(): ServiceWorker | null {
  return pendingWaitingSw;
}
