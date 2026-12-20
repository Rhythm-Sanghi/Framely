import { StrictMode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';
import { SW_UPDATE_EVENT } from './engine/storage/swUpdateEvents';
import { StudioErrorBoundary } from './components/common/StudioErrorBoundary';
import { installNetworkAudit } from './engine/storage/networkAudit';

installNetworkAudit();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        const notifyWaiting = (sw: ServiceWorker | null) => {
          // A first install can briefly be waiting before claiming the page.
          if (sw && reg.active && reg.active !== sw && sw.state === 'installed') {
            window.dispatchEvent(new CustomEvent(SW_UPDATE_EVENT, { detail: sw }));
          }
        };
        if (reg.waiting) notifyWaiting(reg.waiting);
        const observeInstall = () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              notifyWaiting(installing);
            }
          });
        };
        reg.addEventListener('updatefound', observeInstall);
        observeInstall();
      })
      .catch(() => {});
  });
}

// Commit the chosen theme before the render-blocking entry releases first paint.
const root = createRoot(document.getElementById('root')!);
flushSync(() => {
  root.render(
    <StrictMode>
      <StudioErrorBoundary>
        <App />
      </StudioErrorBoundary>
    </StrictMode>
  );
});
