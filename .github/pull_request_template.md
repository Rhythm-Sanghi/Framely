## Summary

<!-- Explain what this pull request changes and why. -->

## Local-First & Product Principles Checklist

- [ ] Core recording, editing, and export remain free, ad-free, account-free, and watermark-free.
- [ ] Zero hidden telemetry, third-party analytics trackers, or external media uploads introduced.
- [ ] Browser capability checks degrade gracefully (no unsupported promises or silent failures).
- [ ] Existing IndexedDB projects and `.framely` portable archives remain backward compatible.

## Verification

- [ ] `npm run lint` passes
- [ ] `npm run typecheck` passes
- [ ] `npm run test:unit` passes
- [ ] `npm run build && npm run check:perf` passes within budgets
- [ ] Relevant Playwright tests added or updated and verified
