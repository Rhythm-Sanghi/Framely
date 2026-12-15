# Contributing to Framely

Contributions that keep Framely free, ad-free, open-source, privacy-first, and local-first are welcome.

## Project Principles

- Zero mandatory accounts, subscriptions, paid APIs, or telemetry beacons.
- Every visible interactive control must perform a real operation backed by browser APIs.
- Preserve existing project backward compatibility in IndexedDB and `.framely` archives.

## Local Workflow

1. Install dependencies using the lockfile:
   ```bash
   npm ci
   npm run dev
   ```
2. Before opening a pull request, run the verification suite:
   ```bash
   npm run lint
   npm run typecheck
   npm run test:unit
   npm run build
   npm run test:e2e
   ```

## Reporting Security Issues

Do not post private recordings, tokens, or exploit scripts targeting live users in public issues. See [`SECURITY.md`](./SECURITY.md).
