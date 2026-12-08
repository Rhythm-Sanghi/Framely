import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';
import { SW_UPDATE_EVENT } from './components/common/PwaUpdateToast';
import { StudioErrorBoundary } from './components/common/StudioErrorBoundary';
import { installNetworkAudit } from './engine/storage/networkAudit';

installNetworkAudit();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        const notifyWaiting = (sw: ServiceWorker | null) => {
          if (sw) {
            window.dispatchEvent(new CustomEvent(SW_UPDATE_EVENT, { detail: sw }));
          }
        };
        if (reg.waiting) notifyWaiting(reg.waiting);
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              notifyWaiting(installing);
            }
          });
        });
      })
      .catch(() => {});
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StudioErrorBoundary>
      <App />
    </StudioErrorBoundary>
  </StrictMode>
);
