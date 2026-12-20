# Studio backlog after Sprint 2

M04, M07 and M13–16 are resolved on the improvement branch. Keep this branch separate from draft PR 4. The 2.2 release remains NO-GO pending manual acceptance. Estimates are engineering or review time, excluding device availability and owner scheduling.

| Priority | Opportunity and impact | Effort | Risk | Recommendation |
|---|---|---|---|---|
| P0 release gate | Physical speech timing, whole-system audio, removable devices and OS privacy changes remain unapproved. Recordings need credible device evidence. | 0.5–1 day | High if skipped | Run the Windows checklist with consent and normal speech at 1×. Preserve existing source timing. No new P0 code defect confirmed. |
| P0 release gate | Mac Safari, iPhone Safari, Android Chrome and owner release decision. Emulation cannot certify permission prompts, native playback or files. | 1–2 days | High if skipped | Complete real-device capture, offline, export, reopen and playback checks before shipping. Obtain creative rights and approval for selected material before any publication. Keep V4 separate. |
| P1 | Release integration of M04 and M07. Users on the unchanged candidate can still encounter missing confirmation or competing dialogs. | 0.5–1 day | Medium | Review the isolated commits with consent, retry, shortcut and active-job tests. Include M16 for usable consent on phones. Run required CI on the chosen release commit after authorization. |
| P1 | Caption correction and cut clarity. Old inputs could show undone changes and the original icon understated the effect on video. | 2–4 h | Low to medium | Consider 28042f8 for 2.2 after editorial review. Verify screen reader wording, real touch and software keyboards, including long tokens. |
| P2 | Both aspect exports suggested the same name. Multiple downloads are hard to distinguish. | 3–6 h | Low to medium | Consider an optional aspect suffix next release. Preserve explicitly chosen names and verify queue, history and repeat downloads. |
| P2 | Short clip labels become crowded on dense projects. Users can lose context during precise edits. | 0.5–1 day | Medium | Test clearer duration and selected bounds at high density before changing timeline layout. Keep current Fit and playhead controls. |
| P3 | Wide recordings retain considerable empty area in portrait. Small text needs framing review. | 2–4 h | Low | Evaluate clearer guidance to existing crop and framing options with actual tutorials. Avoid automatic cropping by default. |
| Future | Native media memory and multi-source scalability remain unquantified. | 2–4 days | Medium | Profile repeated switches with distinct, licensed long clips and real audio. Require evidence and separate approval before cache, storage or renderer changes. |

For 2.2, keep the current compatibility, rollback and recovery gates in RELEASE_HANDOFF.md. Windows WebKit's earlier demo decode limitation remains separate from the passing controls tests. No merged release, publication, migration or production action is implied by this backlog.
