# V4 asset manifest

Git contains the review HTML, player, styles, Vite overlay, presentation scripts, media hashes and migration utilities under creative/v4. It retains the existing 17 campaign/reset MP4s in public/media/showcase from the engineering parent. No private recording, screenshot, font package, project, ZIP, build, credential or new video was added to Git. The old 15 s checklist option and the Meridian assets still require the local package. No LFS dependency was introduced.

## Private transfer

Under `C:\Users\Test\Documents\Framely\Framely-V4-Transfer`, each folder below has Framely-private.zip, PRIVATE.json (absolute and relative paths, byte sizes, SHA-256, dependencies) and SHA256.txt. These local ZIPs are unencrypted. Keep them private, including filenames and manifests. They are on the original disk until the owner makes a separate copy. See [restore commands](V4_ACCOUNT_HANDOFF.md).

| Folder | Files | Original bytes | ZIP SHA-256 |
|---|---:|---:|---|
| Root | 4,076 | 2,167,169,244 | dda90e39cf2f56b6dcdf286da51949d052dd259f53eda375b7bc379ee089a052 |
| Campaign | 217 | 34,863,089 | b3a9c2ebfc5409ee88b8bf64f3b080a884a5dcf95b1d1573a0cdc2e27e0b862f |

All paths below are relative to the original parent or restored equivalent. The root ZIP contains Framely-Media-Studio-V4 (665 files), its separate historic ZIP, Framely-V4-Owner-Review (3,241), Framely-Media-Studio-V3 (166) and video_free-media/review-v4 (3). Campaign contains Framely-Commercial-Studio (98) and Framely-Owner-Revisions (119). Browser storage, browser profiles, unrelated worktrees and live application databases are outside this transfer.

## Meridian sources

In Framely-Media-Studio-V4, 01-Demo-Environments/lines.html supplies the fictional dashboard. 02-Raw-Masters/meridian-v4.webm and 03-Editable-Projects/Meridian-Original-v4.framely preserve the capture. Meridian-Lines-v4.framely and Meridian-v4.srt define the editable lesson and corrected sidecar. 04-Final-Exports/Meridian-Lines-v4.mp4 is the genuine export. Keep recovery and transition variants. Use 12-Manifests/cuts.json and actions.tsv for provenance. 09-Screenshots, 10-Posters and 11-Review-Gallery preserve stills and review history.

06-Feature-Demos contains background, canvas-ratios, caption-edit, caption-style, export-preset, manual-zoom, motion-zoom, pause-resume, project-library, record-tab, recovery, split-ripple, studio-looks, track-lock and transition with suffix -v4.mp4. 07-Tutorials has the 89.33 s walkthrough. 08-Advertising holds comparison, landscape-10, portrait, square, vertical and carousel artwork. 14-Premium includes the 72 s flagship, 92.6 s tutorial, 30/15/10/6 s cuts, comparison, delivery, framing, styling, subtitles, timeline, social exports and FCPXML edit references. Preserve Social and Social-candidates.zip in the owner review.

## Skydive and adjacent campaigns

The explicit Skydive handoff is Framely-Media-Studio-V3/11-DaVinci-Preparation/SKYDIVE-HANDOFF.md. It records two native 1080p60 takes (120 s Studio and 60 s Northstar), Periwinkle template, 30 s hero edit list and zoom, Looks, ratio and split sequences. These are editorial sources. No standalone approved Skydive commercial was established. V3 also contains flagship wide/phone and picture masters, creator portrait, product walkthrough, six visual feature clips, audio cleanup pair, camera split and on-device captions. The improved Northstar 16:9 tutorial is a genuine export. The 9:16 file is a derived proxy.

Framely-Commercial-Studio holds Workflow 45 v2, Transform 15 v1, Customisation 35 v2, Style 15 portrait variants, Resolve project, FCPXML and artwork. Relink to V4 if the parent changes. Framely-Owner-Revisions holds Caption Room, Framing Room and Style studies with editable material. Their presence does not establish Skydive authorship or rights. Keep all drafts private.

[Seven current placements and source relationships](V4_REVIEW_DECISIONS.md) · [Derivative hashes](../creative/v4/media.json).
