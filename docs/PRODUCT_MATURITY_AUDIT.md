# Framely product maturity audit

Baseline 911d3f2, draft PR 4. Local Chromium, isolated sample project, system light and dark, 1440×900 and 390×844, additional 320×640 and 740×320 probes. No personal media. These are viewport and touch simulations. Evidence names refer to the local maturity-review folder next to the checkout. The gallery contains comparisons. Each before image has a matching accessibility snapshot except landscape. This is a targeted review of the candidate and recorded evidence, not a new release certification.

## Sprint 1 register at 911d3f2

A functional defect, B visual or UX defect, C accessibility or performance improvement, D optional enhancement, E previously addressed. P1 blocks a path, P2 materially impedes use, P3 polish. Ranking favors repeated interactions and low regression cost. Frequency is inferred from the steps, without usage telemetry. Effort in engineering hours includes focused checks. For palette cases open Try the demo and press Ctrl+K first unless specified.

| ID · class · priority | Area and steps | Observed evidence and impact | Expected behavior and proposed change | Risk · hours · regression |
|---|---|---|---|---|
| M01 A P1 | Studio keyboard, press End | At 1440 the selected option ends at y2833 while the list ends at 493. Enter can execute an unseen edit. See before-light-1440-end.png and aria-selected in its snapshot. | Scroll keyboard selections into view within the list only. | Low · 2 · End, Home, arrows, wrap, filter |
| M02 A P1 | Palette, Shift+Tab from search | Focus landed on a background button at all three portrait/desktop widths. Users can activate hidden controls. | Maintain a modal focus loop with one composite list and close control. | Low · 2 · Tab in both directions and restore launcher |
| M03 A P2 | Palette, Tab then Escape | Active element became BUTTON and input remained visible in all six runs. Arrow navigation also depends on input focus. | Handle Escape at the dialog and keep results out of sequential focus. | Low · 1 · Escape from each tab stop |
| M04 A P1 | Before opening palette add Overlays → Privacy Blur. Search Save Portable and press Enter | archive.cjs saw zero dialogs and no download after 700 ms. Toolbar .framely showed one dialog. CommandPalette executeItem dismisses before local confirmation can render, App unmounts it. Backup via this route stalls. No observed disclosure. | Resolved in Sprint 2. Keep warning mounted until cancel or explicit confirmation. Never bypass consent. | High · 4 · cancel, confirm once, no file before consent, clean project control |
| M05 B P2 | Palette at 320, inspect first four commands | Magic Polish Recording and Add Smart Zoom Keyframe lose distinguishing words. probe.cjs measured scrollWidth greater than clientWidth. See before-light-320-palette.png. | Wrap names, retain shortcut, remove redundant category at narrow widths. | Low · 2 · 320/390 label widths and selection |
| M06 B P2 | Studio at 740×320, open palette | List starts at 91.8 and ends at 411.8, hiding the bottom 92 px in landscape. See before-dark-740-palette.png. | Constrain dialog height and scroll results independently. | Low · 1 · short viewport and last option |
| M07 A P2 | Palette, Ctrl+E | probe.cjs found two modal dialogs with focus on Close export modal. Competing overlays obscure context. | Resolved in Sprint 2 through modal and shortcut ownership. | Medium · 3 · both opening orders, active export, Escape |
| M08 B P3 | Light Studio, open palette | Near-black panel in warm-white workspace. Compare before-light-390-palette.png with export. | Use existing surface and saved theme tokens. | Low · 1 · system and explicit preference |
| M09 C P3 | Search zzzzz | Snapshot has placeholder-derived name and plain unmatched text inside listbox. No explicit announcement region. | Provide stable search label and polite empty status outside listbox. | Low · 1 · zero matches and recovery, manual screen reader |
| M10 D P3 | Open palette by touch | ESC is static text, backdrop dismissal available. A direct exit could improve discoverability. | Make existing hint an accessible close button with a touch target. | Low · 1 · tap close and focus return |
| M11 E P3 | Recording and MP4, compare original timing fixtures | Acceptance shows changes of −1.67 and −8 ms through export. Prior lead resolved. | Preserve source timing, no fixed offset. | High · 0 · retain timing and physical gates |
| M12 E P3 | Setup, revoke camera and mic while sharing | Both hosted regressions green at 911d3f2. Prior Stop obstruction fixed. | Keep alerts clear of controls. | High · 0 · retain device loss and short take tests |

## Coverage and design assessment

- Homepage, marketing, first use and privacy. Inspected home, tools, compatibility and privacy in both themes. Static directory pages came from the built HTML because Vite dev returns a fallback on these routes. The hero separates playback from starting a capture. Projects offers record, import and demo paths when empty. Demo banners distinguish retaining a copy. Compatibility distinguishes mobile limits. Local storage guidance includes eviction and backups. No new security or data handling claims.
- Setup and recovery. Inspected mode selection, mic, camera, system audio, countdown and fixed phone action. Reviewed RELEASE_HANDOFF, codex9 TEST_LEDGER and rc-review ACCEPTANCE for real Windows input, tab capture, pause, first picture, transactional saves and recoverable black-only recordings. No new hardware run.
- Studio. Opened sample, inspected Styles, timeline, playhead, edit boundaries, aspect presets and Export. Used touch emulation to select Frame, Zoom, Audio and Captions at desktop width and inspected reflow. Sample has one zoom and a transcript. Inspector controls group crop, speech and mix separately. Existing ledger supplies precision, word alignment, automatic zoom, cleanup, aspect layout and rendered output evidence. No independent word accuracy, DSP or render benchmark. Keyboard access across these tools is why the shared command surface ranks highly.
- Performance and error paths. Prior shell 159851 bytes gzip, 684.45 MiB OPFS and cleanup evidence, deferred showcase and interrupted-recording recovery reviewed. No fresh memory profile or inferred leak. Empty search and privacy backup tested directly. Product surfaces generally share the same visual language except M08.
- Creative. Reviewed V4 account migration, manifest, decisions and remaining work at 4ea8dbc. The proposed 12.5 s Meridian story and six silent selectors are separate from the engineering hero. Keep Record → Refine → Export, external controls and demo continuity subject to owner review of the 7.5 s transition, rights, hashes and device playback. No overlay integration or private asset inspection.

## Sprint 2 focused Studio review

Base 615c3e1. The owner approved M04 and M07. Both now pass. This review used disposable browser profiles, repository media, generated subtitles and simulated capture. Evidence paths below are relative to the local maturity-s2 folder beside the checkout. The gallery and recordings stay outside Git.

| ID · class · severity | Reproduction and observed impact | Expected behavior and correction | Risk · estimate · verification |
|---|---|---|---|
| M04 A P1 | Add Privacy Blur, Ctrl+K, Save Portable, Enter. red2.log shows missing original-media warning. App removed the palette and its pending state. | EditorWorkspace now owns one disclosure, bound to project ID. Cancel before packaging, ignore duplicate starts and discard stale completions. | Medium · 4 h · palette, toolbar, mosaic, retry, cancellation, reimport and project transition |
| M07 A P2 | Ctrl+K then Ctrl+E produced two dialogs in both themes. Global shortcuts ran before dialog and field checks. | Give blocking dialogs and text input priority, including lazy modal state. Escape leaves a running job alone. Explicit cancellation still works. | Medium · 3 h · both orders, repeated shortcuts, help, backup, title, captions, export, Tab, Escape |
| M13 A P2 | Edit an imported token, press Enter then Ctrl+Z. undocap.log shows the chip reverted but the uncontrolled editor retained the 2026 suffix. A later blur could restore stale text. | Reset the word field when its committed value changes. | Low · 1 h · correction, Undo, Redo in three engines |
| M14 B P2 | Import an unbroken workshop name and select it. At 390 px a 501 px line overflowed a 364 px transcript and displaced the action. At desktop 472 px overflowed 269 px. | Allow long tokens to wrap locally. after.log shows 364/364 and 269/269. | Low · 1 h · both themes and widths, unbroken token regression |
| M15 B P2 | Tap a transcript word. A 22×10 px trash button announced Delete word. Its hover title mentioned cutting video. Activation shortened 7.6 s to 5.8 s. | Select the word first and use a visible Cut from video action beside Merge Next. Same underlying cut and Undo. The action measured 124×36 px. | Low · 1 h · touch and keyboard, cut and undo, editing alone |
| M16 B P3 | At 320 px the archive buttons were 28 px high. Cancel extended 15 px left of the content edge. See compact-light.png. | Stack the pair below 360 px. Both now start at x37 with 246×44 px targets at 320. | Low · 1 h · compact consent test with touch, both themes inspected |

### Creator session

- Recording, import and persistence. Created a fake-camera clip, exported and restored the archive. Imported the existing manual-zoom fixture through the file input and built a captioned edit. A second session used Keep a copy, Sandstone Warmth, 6.5% padding, a shadow adjustment and a manual zoom changed to 1.9×. Tested resets, Looks, undo and aspect-specific webcam placement separately. The demo is clearly marked and its copy action matters for persistence.
- Timeline. Playback shuttle and two splits produced three clips. A right-edge drag shortened 7.6 to 7.4 s. Reordering changed first-clip width from 105 to 196 px. Shift+Delete shortened the edit to 6.7 s. Undid and redid twice, duplicated selected ranges, zoomed, scrolled to the playhead, fit the timeline, saved and reopened. Lock, ripple, transition progression and key stepping have targeted coverage. Many short clips leave little room for labels. No claim of subframe accuracy, complete snap-point coverage or drift measurement.
- Workspace. Compared the 1440 px inspector and touch sheet at 390 px in both themes. The preview remains the primary desktop surface. The mobile sheet covers part of the image while editing. Tested alternate viewport controls, keyboard focus and narrow warnings. No new decoration, global restyling or panel rearrangement.
- Captions and motion. Imported short and long SRT cues, corrected words, checked selection, active highlighting, merge and split, cut and Undo. A sample at the displayed 0.4 s shows the corrected word Set highlighted in both exported aspects. Manual zoom and automatic suggestion paths were exercised separately. The 9:16 sample retains an entire wide screen with small interface text. This is a composition trade-off. No general claim about every language, overlap or easing boundary.
- Audio. Exercised Strong enhancement, A/B bypass, noise-floor diagnostics and the deterministic DSP fixture. The generated signal cannot establish natural speech quality, physical lip sync, analog clipping or every mixed-source balance. No timing or DSP changes.
- Library. Checked pinning, search, sort, long titles, keyboard return, duplication, delete confirmation and archive restore. Saved duration survived repeated reopen. Prior acceptance covers interrupted recording recovery. No new exhaustive thumbnail or storage-pressure audit.
- Export. Exercised cancellation and retry, queue snapshots, history, aspect changes, exact image sizes, MP4 decode and privacy mask rendering. Compared the same imported edit at 720p Draft, 30 fps in both aspects. The names matched across aspects. Save to distinct paths to distinguish deliverables. Completion and downloads were observed. Progress percentages were not calibrated against remaining wall time.

## Sprint 3 · release reconciliation

After 7ec3eff, creative handoff 4ea8dbc and the PR 5 merge at 9e51e16 reached the maturity branch through 0592261. No src or tests delta in that interval. PRs 4 and 5 merged. [PR 6](https://github.com/Rhythm-Sanghi/Framely/pull/6) was open, ready for review, clean and mergeable with 11 commits, 12 files, +536/−200. Actions 50671232570 and 50671228906 passed all six jobs, including OPFS and browser checks. Workers preview passed. The four worktrees were inspected. Existing untracked creative review material was left in place.

The public v2.2.0 bundle at framely.works and the immutable 6f45ac4f Worker URL both served index-BxJZ154_.js, SHA-256 19f1db4f8380fe5e79aa723d9937abf9bd74567f85a6bbf3049cc6a15aad9fee. The main check for 9e51e16 links build b0f9baf6-bddd-4e32-9e00-73a468d25b58 to Worker 6f45ac4f-ef8e-4d69-86ce-1ff2de9954f9. Wrangler returned authentication error 10000 for deployment status. The bundle matches, but active traffic allocation remains unverified.

### Production placements

All five homepage MP4 hashes match the prior public campaign files. SHA-256 prefixes below identify the inspected responses. The creator route also matches the older file. Merging the creative package supplied review material without wiring the selected media into production.

| Intended | Live placement | Hash prefix |
|---|---|---|
| Meridian focus, 12.5 s | studio-edit.mp4, 15 s, manifest current | 4f82ee2761b6 |
| Auto-Zoom | feature-manual-zoom-cursor.mp4 | acb052094b0c |
| Captions | feature-caption-edit.mp4 | 2a6c9ee8f19c |
| Studio Looks | feature-layout.mp4, camera split | 2aa7b7cd6b0f |
| Timeline trim and Export lesson | Neither has its own demo | — |
| Formats | feature-reframing.mp4 | 29d7ee1c9479 |
| Creator aspect example | feature-aspect-ratios.mp4 | 4f22525bf61b |

Try the demo still opens Publish a Framely release clip. The existing hero has 18 px rounding and a new-tab action during playback. The shared V4 player, revised edge treatment and fullscreen strip are absent. A simulated phone without screen sharing received built-in recorder and import guidance plus Copy desktop link. Keep media acceptance separate from product release.

### Reproductions and review

- M17. Exporting two shapes suggested one title. Queue audio and subtitle paths could rebuild a name independently. The hosted PR 6 demo showed the bare title, while the new preview suggested Publish-a-Framely-release-clip-16x9-1080p. Two different shapes now require zero manual filename edits. Identical settings may still repeat names.
- M18. At 844 × 390, the rail pushed a 142 × 80 preview down to y=334 behind the timeline. Now 317 × 178 at y=130.5. The 1366 × 768 canvas stayed 567 × 319. Also inspected 640 × 400 and 390 × 844, both themes. Compact viewport coverage approximates zoom.
- M19 is a guidance opportunity. On a wide tutorial, fitting preserves content with margins and filling may cut out details. Center retains scale. Reviewed 16:9, 9:16, 1:1 and 4:5. Check captions, webcam and zoom focus independently after a crop. No automatic composition change.
- M20. From Home split the sample after 8 and 21 more right-arrow steps. Select all clips and duplicate five times, then Fit. The first two intervals needed 5.33 and 14 px but each occupied 22 px. The first center hit the next trim handle. Both centers now select their own clip. Narrow clips expose duration and a zoom shortcut. Fit still bottoms out at 20 px/s, so long edits require scrolling.
- M21. Modified wheel zoom previously clamped at 25–240 while the slider allowed 20–360. They now share the slider range. Ruler labels use 1, 2 or 5 second spacing and minute notation. No independent evidence for changing playhead, snapping, waveform or track behavior.

### Workflows and verification

Disposable demo cuts, simulated camera, privacy overlays, custom framing and reload, multi-format batch and cancel, archive rollback, palette focus, consent, Library search, sort, pin, rename, duplication, deletion and archive return were exercised. Reviewed sample entry and existing storage and recovery affordances. No new onboarding step. Caption search, multilingual SRT import, correction, undo and redo passed targeted checks. Synthetic mic voiceover, Strong comparison, volume and mute were exercised. Both 5.6 s downloads decoded with audio RMS 0.15745 at 1280 × 720 and 720 × 1280. This checks signal presence only. Natural speech, long multilingual wrapping, precise word timing and hardware behavior need human review.

Lint, typecheck, build, 82 unit tests and performance budget passed. Initial shell 159941 bytes gzip. An interrupted Chromium selection recorded 14 passes and a Library readiness timeout. A follow-up selection passed 16 including the retry in 4.8 s and an extra responsive case. Total 30 distinct Chromium passes plus 7 Firefox and 7 WebKit control regressions. No skips in these completed selections. This was targeted coverage. [Actions 50672341197](https://github.com/Rhythm-Sanghi/Framely/actions/runs/50672341197) and the Workers preview passed at fb99390. Local gallery checks decoded 20 pairs at two widths and loaded both videos.

### Windows memory sample

An initial concurrent attempt timed out. The isolated run used separate projects for caption edit, manual zoom and camera layout. Browser process IDs came from CDP, private bytes and working sets from Windows. Heap is the page after requested garbage collection. GPU process private bytes are included in private totals. Values in MiB except live page object URL count.

| Checkpoint | Private | Working set | GPU private | JS | URLs |
|---|---:|---:|---:|---:|---:|
| Start | 90 | 252 | 20 | 3.1 | 0 |
| Wide export | 232 | 1048 | 23 | 7.8 | 1 |
| Portrait export | 235 | 1048 | 22 | 7.9 | 1 |
| Library | 184 | 1016 | 22 | 7.9 | 0 |
| Switch round 1 | 196 | 1062 | 22 | 8.2 | 0 |
| Switch round 2 | 202 | 1066 | 22 | 8.4 | 0 |
| Switch round 3 | 198 | 1064 | 21 | 8.5 | 0 |
| Idle | 198 | 1001 | 21 | 8.5 | 0 |

Each warm round opened all three projects, played briefly and returned to Library. Working sets can double count shared pages. Process counts changed from four to five. Decoder allocations, VRAM, worker URLs and undo history were not isolated. The short run establishes neither a leak nor a speedup. No cleanup policy changed.
