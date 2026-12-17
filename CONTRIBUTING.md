# Contributing to Framely

Thank you for helping improve Framely. Contributions that keep Framely free, ad-free, open-source, privacy-first, and local-first are welcome.

## Core Product Principles

- **Local-First Processing:** Media recording, editing, optional AI inference, and encoding run inside the browser without mandatory cloud servers, logins, or tracking beacons.
- **No Fake Controls:** Every visible control must perform a real browser-backed operation.
- **Backward Compatibility:** Preserve stored IndexedDB (`ScreenStudioWebDB`) projects, local styles, and portable `.framely` archive compatibility.
- **Strict Budgets:** Respect `npm run check:perf` bundle and CSS limits, CSP rules in `public/_headers`, and self-hosted AI runtimes.

## Good First Contribution Areas

- **Accessibility:** Keyboard focus management, screen-reader labels, ARIA live status, high-contrast tokens, and reduced motion.
- **Browser Compatibility:** Real-device testing on Safari macOS/iOS, Firefox, and Android browsers plus capability diagnostics.
- **Documentation & Guides:** Clear task-oriented workflows, shortcut accuracy, troubleshooting steps, and accurate limitation disclosures.
- **Performance:** Lazy-loading heavy modules, WebCodecs memory handling, thumbnail/waveform efficiency, and Core Web Vitals on public pages.
- **Automated Tests & Bug Fixes:** Unit tests under `tests/unit/` and reproducible Playwright specs using synthetic fixtures (`tests/fixtures/`).

## Architecture Overview

See [`ARCHITECTURE.md`](./ARCHITECTURE.md) for module boundaries across recording (`src/engine/capture/`), compositing (`src/engine/compositor/`), export (`src/engine/export/`), local AI workers (`src/engine/ai/`, `src/workers/`), storage (`src/db/`), and Studio UI (`src/components/`).

## Development & Verification Workflow

1. Install dependencies and start the local server:
   ```bash
   npm ci
   npm run dev
   ```
2. Before opening a pull request, run the verification suite:
   ```bash
   npm run lint
   npm run typecheck
   npm run test:unit
   npm audit --audit-level=moderate
   npm run build
   npm run check:perf
   npm run test:e2e
   ```

## Community & Security

- Participation is governed by our [Code of Conduct](./CODE_OF_CONDUCT.md).
- Do not post private recordings, credentials, or sensitive reproducers in public issues. Report security vulnerabilities via [`SECURITY.md`](./SECURITY.md).
