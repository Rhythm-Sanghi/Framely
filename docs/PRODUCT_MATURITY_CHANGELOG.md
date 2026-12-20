# Product maturity changes

Base 911d3f2. Eight confirmed defects (five functional, three UX), two additional opportunities and two historical checks. Six defects fixed and both opportunities implemented. See PRODUCT_MATURITY_AUDIT.md for reproduction and PRODUCT_MATURITY_REMAINING.md for the two open defects and acceptance risks.

## Studio command palette

- M01–03. The selected command stays in view. Search and Close form a modal focus loop. Escape restores the launcher. Pointer hover remains visual, click still runs the pointed command and Enter follows keyboard selection.
- M05–06 and M08. Names wrap, category chips give way to labels on phones and the list fits short viewports. The palette uses the existing theme surface and accent.
- M09–10. Added a persistent accessible search name, a polite empty-result status and a 44 px close control in place of the static key hint.
- Runtime diff limited to src/components/common/CommandPalette.tsx. Added tests/command-palette.spec.ts. No capture, export, storage, project schema, asset or dependency changes.

## Evidence

- Local review in the sibling folder maturity-review/index.html. Twenty comparison images and baseline links. All comparison images decoded in Chromium at 390 px without document overflow. No screenshots or recordings committed. Captures show the visual pass before the hover-only follow-up.
- Chromium, light and dark. At 1440 px End moved the active bottom from 2833 to 474 px inside the list. At 740×320 the list now ends at 307 px instead of 412. Shift+Tab stayed in the dialog and Tab then Escape dismissed it. Emulated touch closed the palette and an explicit dark choice overrode system light.
- Typecheck, lint, build and performance budget passed. Initial shell 159891 bytes gzip. No performance improvement claimed.
- Playwright command-palette.spec.ts passed 6/6 on Chromium, Firefox and WebKit in both themes, four sizes per test. The first WebKit dark run caught a changing selection. Removed hover-driven selection and strengthened exact first/last assertions before retesting.
- Existing e2e.spec.ts Test 13 passed Chromium and Firefox. Windows WebKit timed out before reaching the palette on the decoded canvas prerequisite. A separate known-good MP4 object URL failed with media error 4. A WebKit controls-only probe observed Freeze and Undo change 7.6 s to 9.6 s and back. This leaves decoded WebKit playback unverified.
- No new hardware runs, broad release audit or full media pipeline reruns. See docs/RELEASE_HANDOFF.md and the existing acceptance record for prior gates.
