# Framely 2.2 review handoff

Framely records, edits and exports in the browser. Keep media local, preserve IndexedDB and project compatibility, and use the existing React/Vite stack. Work continues on **design/framely-homepage**, [draft PR #4](https://github.com/Rhythm-Sanghi/Framely/pull/4) into main. Keep it in draft until the owner reviews playback and approves publication.

## Recovered state

- Started at dc797db, clean index and working tree, no stash. Fetched origin/main dd890ce and confirmed it is an ancestor. Local main is stale. No premium-homepage ref.
- Release work through 2a3dac8, homepage and Studio through 6498821, Setup/Export babf62d, public pages aeedf51 and Project Library dc797db were already integrated. Prior 18-test results are in ../library-review.
- Actions 50515361095 failed six Chromium cases. The redesign moved diagnostics into Resources, changed the demo entry and replaced text branding with an SVG.

## Changes and verification

- aaba8e7 and c40b710 restore navigation names and test the visible menu, demo and wordmark. All six previously failing cases passed locally in a 12-test run.
- 734521a centralizes UI accents in public/accents.css. Original B03-R3.1 Periwinkle symbol and app icon confirm #596FC9. Light and dark text variants preserve contrast. Creative styles and the compositor are unchanged.
- 21472e1 adds the Studio edit below. 15 targeted Chromium checks passed for homepage, theme continuity, recording setup and library. fb0f0be and a48b436 cover panel values, keyboard shortcuts and visible labels. 4486afe corrects storage, recovery and recording instructions.
- npm run lint, npm run typecheck, npm run test:unit (78 passed), npm run build and npm run check:perf passed. Candidate shell is 159,068 bytes gzip. Local axe checks covered home, video controls, Setup, Support, Studio, Export, empty/populated library, menu and Docs across both themes. Screens reviewed from 320 through 1920 px.
- The first preview at 2dee394 returned HTTP 200 to byte-range requests. Chromium buffered the full clip but seeking reset to zero. The fix fetches the 998,914-byte clip only on demand, plays a local object URL and revokes it on unmount. The renamed desktop poster avoids an older service worker media cache entry.
- The isolated follow-up build passed 18 Chromium checks, Firefox/WebKit smoke (4) and Firefox archive handling (1). The full local Chromium run started before the player fixes and finished with 135 passed. The one WebKit-only case passed separately. Both Whisper models returned zero word errors on the JFK fixture. The 198.29 MB 4K export passed repeat-download integrity and cleanup.
- d78b20b passed Actions 50523650972. A subsequent full playback check found that Windows WebKit rejects blob MP4s despite decoding the same asset over HTTP. The player retries a rejected local URL once using the public asset. Matching the initial picture fallback to the viewport also avoids a second poster on WebKit phones. All 21 cases passed with npx playwright test tests/hero-comparison.spec.ts --project=chromium --project=firefox --project=webkit. The two simulated network cases isolate Playwright routes from service-worker caching. Test offline replay separately with the worker active.
- Preview page navigation to missing URLs showed the branded 404 with security headers in all three engines. Background fetches for missing resources returned plain 404s on the Workers preview. Production served the branded page for both.
- Use [PR checks](https://github.com/Rhythm-Sanghi/Framely/pull/4/checks) and the PR description for the current full runs, skips and preview URL. Local evidence in ../rc-review includes chromium.log, rc-audit.log, smoke.log, fox.log, rc-target.log, screenshots and the review index. Keep evidence outside Git.
- On this Windows workstation set PLAYWRIGHT_BROWSERS_PATH to the Test profile's AppData/Local/ms-playwright. Build before npm run test:e2e. For real speech checks set RUN_REAL_AI_GATE=1 and FRAMELY_REAL_SPEECH_WAV to the absolute path of ../handoff-v2.2.0/fixtures/jfk.wav. Smoke with npx playwright test -g "Test 1:|Test 41:" --project=firefox --project=webkit and npx playwright test -g "Test 21:" --project=firefox.

## Showcase

The public demo source public/media/showcase/reset/review-queue-raw-wide.mp4 was imported into Studio. Applied Periwinkle and Tutorial, added a 1.8x zoom, compared Product Demo, restored Tutorial and exported a real 1080p30 MP4. The edited 15-second silent preview uses 11.4 seconds of Studio and 3.6 seconds of its export. See ../rc-review/produce.cjs, frames/list.txt and queue.mp4. Only the 1280x720 H.264 derivative and two WebP posters ship under public/media/showcase/campaign. Playback is opt-in.

../Framely-Media-Studio-V3 has three templates under 03-Master-Showcase-Templates, two 1080p60 masters under 04-Raw-Master-Recordings and a genuine Northstar landscape export under 16-New-Improved-Assets. The portrait file is a proxy. Do not pair Northstar with the unrelated Studio project. ../rc-review/result.mp4 tests the editable Periwinkle template and shows an overly tight zoom. Keep V3, advertising, raw captures and unapproved audio off the public branch.

## Independent acceptance after be0507b

- 3e03fce fixes lost voice notes after Stop, destructive failed recovery, dangling media after cleanup failure, stale voiceover targets and continued recording after a mic or storage failure. Project, media and chunk removal now share one transaction. No schema change. Unreadable chunks require explicit discard.
- 1748a75 handles Windows WebKit pausing during automatic rewind and queues the latest scrub while a seek is pending. Explicit pauses and reduced-motion changes stay respected.
- b8325a3 preserves the last open-ended WebM cluster. A short screen-plus-camera capture previously saved only 256 bytes for the camera. Tests now compare the final media block itself in single- and multi-cluster files. Check the inset through the end of both normal and recovered exports. Missing frames in older saved blobs require an intact original or backup.
- 2345bde aligns the accessible timeline name with visible clip duration, playback speed and frame-loading status. Recheck Studio with filmstrips loading in both themes.
- d6d66c2 prevents deriving video cues from dependent frames. Chromium and Firefox stalled after the first second of a fresh screen recording. Verify the visible source clock after seeking, including after pause and recovery. A stalled seek now produces an export error instead of silently reusing a frame. Existing stored media is never rewritten.
- Seven new Chromium recording cases and all 24 cross-browser homepage cases passed. The loop regression passed three consecutive WebKit runs. Run `npx playwright test tests/recording-durability.spec.ts --project=chromium` and `npx playwright test tests/hero-comparison.spec.ts --project=chromium --project=firefox --project=webkit` after building. Lint, types, 79 unit tests, dependency audit and performance checks passed. Updated gzip shell is 159,518 bytes.
- In a disposable origin a project created by dd890ce retained identical media, zoom, pending chunks and OPFS data after updating to 2.2. Tested capture, pause, edit, captions, export, reload, portrait re-export and browser-restart recovery. Real Chrome shared a generated tab with audio and finalized on tab closure. Actual camera and mic received a short local stream check only. Check physical A/V sync, device changes, whole-system audio, Safari and mobile hardware before approval.
- Use the [draft PR](https://github.com/Rhythm-Sanghi/Framely/pull/4) for the final head, checks and preview. Local evidence and manual checklist are in ../rc-review/ACCEPTANCE.md and ../rc-review/acceptance/. Use disposable media. Keep personal recordings and test profiles out of Git.

## Recording and timing integration after 0def30b

- Keep PR #4 in draft. Integrate on design/framely-homepage. Release/v2.2.0 at 2a3dac8 is already an ancestor. The separate media/framely-v4 checkout at 0def30b has local gallery work. Leave it there. No V4 asset has publication approval.
- 26d8c59 preserves the six application files left by the V4 lab in the design checkout. Web Audio now restores each WebM's own late audio start. Single native inputs bypass a second audio graph. Stop drains pending data and collects final telemetry concurrently. Never apply a fixed capture offset.
- a362517 samples video at each output interval's midpoint without moving encoder timestamps. In 75 matched comparisons on ten synthetic exports the worst audio-to-picture change was 22.67 ms at 30 fps and 13 ms at 60 fps. The source can still have latency. Check paired flashes and sounds on actual equipment before release.
- 46e3860 verifies a decoded frame, warns about black starts during drain, awaits final voice data and releases shared tracks once. 966c149 checks the chosen browser tab presents a frame before capture. Retest static tabs with and without audio, immediate Stop, 0.5/1/2/3/5/10 seconds and reopen. A project appearing in the library alone is insufficient. Inspect decoded media.
- 5caa611 separates loading and speed text for speech control. f6587e7 keeps a static tab on the timeline through Stop. A two-second regression saved only 924 ms before the fix. Test a changing prefix and a still tail, then decode the exported file. The eight recording tests include the two-second regression.
- Local build, types, lint, 81 unit tests and the shell budget passed. Final build measured 159,533 bytes gzip. The earlier double-close case failed three times before the fix and passed three times afterward. The multi-aspect batch test passed again. Use PR checks for exact-head counts and 4K60 stress. See the local acceptance report and existing TEST_LEDGER.md for observed limits.
- Cloudflare required sign-in. Record the live Workers version before release. Physical device, Safari, sync and creative approval remain gates. The creative team should test in a separate clean checkout of the reviewed application commit, export from copies, compare pulse timing and keep masters and placement decisions separate.

## Rollback and smoke checks

Final acceptance after fa6e0bd keeps the creative worktree on its existing baseline. No V4 assets are approved. Stop now checks for visible pixels on the first frame and samples later frames for dark openings. If the primary picture is unconfirmed, keep the original parts in Projects and offer a backup. Recovery requires an explicit choice for black samples. Cancel leaves chunks intact. Inputs still cut off at Stop. The edit no longer pads immediate takes to 500 ms. Test black, empty, intentionally dark and short visible recordings with tests/recording-durability.spec.ts and the local acceptance fixtures.

Authenticated Wrangler reported production version `1e2b5bee-575f-4450-a5de-dc1647e3c7b9` at 100% on 20 December 2026. Recheck with `wrangler deployments status --name framely` before any approved change. The database version is unchanged. Preserve 2.2 project archives and origin storage, and avoid editing newer projects in 2.1.1 during rollback. Reopen them in the compatible build after restoration. See ../rc-review/ACCEPTANCE.md for final checks and device limits.

The 2.1.1 source baseline is `dd890ce7dfdd1084f0ec580181fa9769141f24e0`, [successful Workers check](https://github.com/Rhythm-Sanghi/Framely/runs/153342966989), build `8aa83e67-59a0-48c8-92cc-7f3aa9d80144`. Before any merge, confirm main still matches and record the active production version ID from Workers deployments. The build ID cannot be used as a version ID. After explicit approval prefer a merge commit to preserve the reviewed history. Watch the main build. If production regresses, restore that recorded working version through Workers with authorization, then revert the merge via a reviewed PR. Preserve browser storage. Check a previously used browser as well as a fresh profile for a stale service worker.

After release or rollback run these read-only smoke checks. Expect HTTPS apex redirects, 200 pages, a branded 404, security headers, production canonicals and no preview noindex on indexable pages.

```powershell
curl.exe -sSI http://framely.works/
curl.exe -sSI https://www.framely.works/
foreach ($route in @('', 'docs/', 'privacy/', 'sitemap.xml', 'framely-missing-check')) {
  curl.exe -sS -D - -o NUL "https://framely.works/$route"
}
curl.exe -sS https://framely.works/ | Select-String 'canonical|robots|assets/index-'
```

Open the demo, play and seek the showcase, export a short MP4, reopen a disposable saved project, then check offline reload. Stop if a project disappears or an export fails.

## Release gates

The Windows acceptance pass used the integrated webcam, Realtek mic and an isolated Chrome tab with sound. Revoking both device permissions exposed overlapping alerts that intercepted Stop. Recording alerts now sit above the controls. Test both disconnect notices together without dismissing them. The 2.2 → 2.1.1 → 2.2 rehearsal preserved project records, pending chunks, media and OPFS. Only lastOpenedAt changed on reopening. Physical unplug, whole-desktop audio, perceptual sync and Safari/mobile sign-off still need owner testing. See the existing acceptance report for measurements and the PR for the final CI revision.

1. Check the latest commit, clean status, Actions verify, OPFS stress and cross-browser jobs. Review the Workers preview, noindex, static routes, offline update and exports. Cloudflare builds the Vite dist directory via wrangler.jsonc. Confirm live rollback target before release.
2. Owner to review the showcase at normal speed, media permissions and physical-device capture, mic, camera and A/V sync. A longer narrated walkthrough and genuine webcam demos need consented sources. No advertising approval.
3. Do not merge, tag or deploy production before explicit owner approval. After approval follow the existing main workflow and verify apex HTTPS, WWW redirects, headers, canonical URLs, 404 and runtime. Baseline HSTS max-age=300. No account or DNS changes needed.
