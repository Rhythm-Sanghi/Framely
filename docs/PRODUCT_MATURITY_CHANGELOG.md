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

## Sprint 2 · Studio reliability

Started at 615c3e1 on improve/framely-product-maturity.

- 255ac5b M04. App supplies the palette through a workspace slot. CommandPalette delegates to EditorWorkspace instead of running a second archive path. The existing explicit disclosure survives palette dismissal. Project-scoped confirmation and an in-flight guard protect selection changes, double activation and late results. No archive format change. Failed downloads retain confirmation for retry.
- 4a4021b M07. useKeyboardShortcuts guards editor shortcuts during modal loading, active dialogs and text editing. EditorWorkspace allows typing in portrait mode and mounts the disclosure synchronously. ExportModal ignores Escape during active work. Explicit close and cancellation remain available.
- 28042f8 M13–15. TranscriptPanel wraps long tokens, updates the editor on committed word changes and moves the cut action out of the hover area. Select the word to expose the action. No change to the cut algorithm.
- f4dd63b M16. ArchiveDisclosureDialog aligns narrow actions and increases phone tap areas. Regression coverage for all four commits is in tests/studio-reliability.spec.ts.

### Verification record

Local maturity-s2/index.html includes theme and viewport controls, a five-step interaction walkthrough, edit screenshots and decoded comparisons. The gallery loaded at 1440 and 390 px. All evidence used isolated demo or simulated input. No screenshot, export or personal material committed.

- Baseline red2.log and red.log reproduced M04 and M07. The initial M04 harness matched two blur buttons, then failed on the intended missing warning after selecting the specific add control. Before screenshots recorded two dialogs. After screenshots recorded one.
- M04 and M07 passed together in Chromium. Simulated a failed download followed by retry. The switch.cjs development probe replaced a demo project with a different disposable ID while consent was open, verified fresh consent for the second title and cleared the project. Zero downloads. The production-build tests cover cancellation, focus, rapid activation, restoration and navigation away.
- At the M07 checkpoint workflows.log recorded 17 Chromium passes spanning camera, editor, captions, Library, cleanup and export. The later caption test passed in all three engines (captest.log). On the final app, final.log recorded 9 Chromium passes including command palette and Local AI regression coverage. cross.log recorded 6 additional Firefox/WebKit passes for archive consent, shortcuts and narrow touch cancellation. These selections overlap and are not a full release suite.
- Lint, typecheck, 81 unit tests, production build and performance budget passed. Shell 159919 bytes gzip. No release CI claim, device testing or production change.

### Measurements

Headless Chromium on Windows, 1440×900, worker blocked. Local scripts edit.cjs and long.cjs run against the built preview. Use separate temporary profiles. Demo startup measures click through the first media-ready canvas. Reopen measures clicking the project card through the same indicator. Each row is one session with three reopens. Keyboard timings cover 16 alternating left/right inputs through two animation frames including automation overhead. They are not decoded-frame latency. Heap is CDP used JS heap after forced collection, excluding GPU, native media and most process costs.

| Session | Demo startup | Reopen ms | Median key interval | JS heap MiB, initial → edited → last reopen |
|---|---:|---|---:|---|
| 21 clips, 47.1 s | 1386 ms | 462, 556, 604 | 44.5 ms | 5.3 → 7.1 → 7.3 |
| 96 clips, 255.7 s | 843 ms | 340, 326, 340 | 33 ms | 5.3 → 7.6 → 7.7 |

Different concurrent workloads and caches prevent a speed comparison. Both sessions reuse source media. Results do not establish long-session leak freedom. The 96-clip case tests edit density, not hundreds of distinct files.

The export.cjs probe imported feature-manual-zoom-cursor.mp4, corrected an SRT word, applied a backdrop and exported twice. Draft 30 fps files decoded to 1280×720 and 720×1280, 5.6 s each. Download took 23.0 and 17.4 seconds respectively including browser automation. Mean absolute RGB difference at displayed 0.4 s after normalizing each preview and decoded frame to 96×96 was 1.17 and 0.87 on a 0–255 scale. This is a spot check with a rounded timecode, not a quality threshold. Existing timestamp work remains closed.

### Independent main update

At final verification, origin/main was 9e51e16 and GitHub reported PRs 4 and 5 merged at that commit. The public bundle identified v2.2.0. This does not establish the exact Worker revision or approval status. The improvement branch shares ancestor 911d3f2 with main. Neither sprint has been integrated into main. Only the improvement branch was pushed during this work. Treat any 2.2 recommendation as follow-up patch scope.

## Sprint 3 · Studio experience

Compared 0592261 with fb99390 on improve/framely-studio-experience. Earlier sprint counts above are historical. PR 6 remains independent.

- 662fa28 resolves M17. Automatic names follow the actual output. A 720p portrait MP4, audio and subtitle queue produced Meridian-Lines-9x16-720p.mp4, Meridian-Lines-audio.wav and Meridian-Lines.srt. An explicit 東京 final.png produced 東京-final.png. Filesystem normalization still applies. Matching extensions are stripped once, Unicode stems are bounded and device names protected. GIFs use pixel dimensions. Batch and quick thumbnail workflows retain their established identifiers.
- 539d9c9 resolves M18 and addresses M19. The compact landscape workspace keeps controls beside the canvas. Frame explains Fit, Fill, Center and manual adjustments without changing stored transforms.
- fb99390 resolves M20 and M21. Clip targets follow duration, narrow clips support double-click zoom, accessible labels remain available, and the ruler adapts to density. Wheel and slider limits agree.

No database, recording, encoding or rendering changes. For local review open ../maturity-s3/index.html next to the checkout. The gallery and private integration plan remain outside Git. Hosted review is available through the [Studio preview](https://improve-framely-studio-experience-framely.rhythmsanghi06.workers.dev/).
