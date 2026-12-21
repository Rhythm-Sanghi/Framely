# Studio backlog after Sprint 3

This section supersedes the estimates and candidate state below. Release review starts from main 9e51e16, then PR 6 at 0592261 and the three Studio commits through fb99390. Keep the reviews independent.

**Confirmed and fixed on the Studio branch.** M17 export ambiguity and queue consistency, M18 landscape occlusion, M20 overlapping clip targets and M21 inconsistent zoom bounds. M19 framing guidance also shipped in preview. Earlier privacy and keyboard fixes are inherited. No new P0 defect reproduced. A single Library readiness timeout passed on retry and remains a reliability observation.

| Rank | Remaining work | Acceptance evidence |
|---|---|---|
| 1 · Physical release gate | Real speech, capture permissions, device removal, system audio, native playback and downloads | Complete the Windows, Mac Safari, iPhone Safari and Android Chrome checks below. Include thumb trimming, rotation, software keyboard and screen reader checks. |
| 2 · 2.2.1 | Review privacy consent, keyboard isolation, correction state, landscape and filenames first. Include timeline changes only after real touch verification. | Run release CI on the chosen combined commit, test older archives, cancel and recovery, and get owner approval. Retain rollback. |
| 3 · Usability | Very short clips remain small finger targets and long edits can outrun Fit. | Compare a touch zoom affordance with current controls on the 96-cut fixture. Check horizontal scrolling, snap feedback, waveform legibility and drag precision before expanding scope. |
| 4 · Usability | Confirm portrait captions and webcam clearance, long unbroken words, mixed scripts, active words and source gain. | Compare real exports to preview at each aspect. Listen at matched levels before suggesting clipping feedback or cleanup changes. |
| 5 · Reliability | Repeat Library readiness and profile an hour of distinct long sources, undo and exports. | Hold cache and workload constant. Track decoder lifetime, GPU memory and history separately. Require a reproducible trend before tuning. |
| 6 · Future | Evaluate opt-in per-aspect layouts and long timeline navigation. | Validate a prototype with creators and preserve existing project defaults. Defer schema or pipeline changes. |

Meridian is an independent publication decision. Keep the old campaign until rights, editable archive contents and the final player pass private review. See PRODUCT_MATURITY_AUDIT.md for production hashes and test limitations.

## Historical backlog after Sprint 2

M04, M07 and M13–16 are resolved on the improvement branch. Final read-only verification found an independent release change. GitHub reports PRs 4 and 5 merged at 9e51e16. The public JS bundle identifies Framely v2.2.0. The current main tree has the same src and tests as 911d3f2, plus creative review files and documentation elsewhere. Neither maturity sprint is on main. Treat the previous NO-GO as an acceptance record, not a current deployment status. No new device or rights sign-off was supplied. Verify live behavior and deployment provenance with the owner before any follow-up release. Estimates are engineering or review time, excluding device availability and owner scheduling.

| Priority | Opportunity and impact | Effort | Risk | Recommendation |
|---|---|---|---|---|
| P0 release gate | Physical speech timing, whole-system audio, removable devices and OS privacy changes remain unapproved. Recordings need credible device evidence. | 0.5–1 day | High if skipped | Run the Windows checklist with consent and normal speech at 1×. Preserve existing source timing. No new P0 code defect confirmed. |
| P0 release gate | Mac Safari, iPhone Safari, Android Chrome and owner release decision. Emulation cannot certify permission prompts, native playback or files. | 1–2 days | High if skipped | Complete real-device capture, offline, export, reopen and playback checks before shipping. Obtain creative rights and approval for selected material before any publication. Keep V4 separate. |
| P1 | Release integration of M04 and M07. Users on the unchanged candidate can still encounter missing confirmation or competing dialogs. | 0.5–1 day | Medium | Review the isolated commits with consent, retry, shortcut and active-job tests. Include M16 for usable consent on phones. Run required CI on the chosen release commit after authorization. |
| P1 | Caption correction and cut clarity. Old inputs could show undone changes and the original icon understated the effect on video. | 2–4 h | Low to medium | Consider 28042f8 for a 2.2.x patch after editorial review. Verify screen reader wording, real touch and software keyboards, including long tokens. |
| P2 | Both aspect exports suggested the same name. Multiple downloads are hard to distinguish. | 3–6 h | Low to medium | Consider an optional aspect suffix next release. Preserve explicitly chosen names and verify queue, history and repeat downloads. |
| P2 | Short clip labels become crowded on dense projects. Users can lose context during precise edits. | 0.5–1 day | Medium | Test clearer duration and selected bounds at high density before changing timeline layout. Keep current Fit and playhead controls. |
| P3 | Wide recordings retain considerable empty area in portrait. Small text needs framing review. | 2–4 h | Low | Evaluate clearer guidance to existing crop and framing options with actual tutorials. Avoid automatic cropping by default. |
| Future | Native media memory and multi-source scalability remain unquantified. | 2–4 days | Medium | Profile repeated switches with distinct, licensed long clips and real audio. Require evidence and separate approval before cache, storage or renderer changes. |

For a 2.2.x patch, keep the current compatibility, rollback and recovery gates in RELEASE_HANDOFF.md. Windows WebKit's earlier demo decode limitation remains separate from the passing controls tests. Review the full branch from merge base 911d3f2, including Sprint 1. Preserve the creative files already on main. No production action is authorized by this backlog.
