# Resume Framely V4

Continue my Framely website creative work at ₹0. Treat this as a private owner review. Start with the existing candidate and avoid a new development audit. The public repository is https://github.com/Rhythm-Sanghi/Framely. From the original parent C:\Users\Test\Documents\Framely inspect existing worktrees and Git status first. Reuse Framely-V4-Handoff if present and clean, verify its branch and compare HEAD with the remote. Otherwise in a fresh parent run:

```powershell
git clone --single-branch --branch creative/framely-v4-handoff https://github.com/Rhythm-Sanghi/Framely.git Framely-V4-Handoff
git -C Framely-V4-Handoff rev-parse HEAD
git -C Framely-V4-Handoff ls-remote origin refs/heads/creative/framely-v4-handoff
```

Read docs/V4_ACCOUNT_HANDOFF.md, docs/V4_ASSET_MANIFEST.md, docs/V4_REVIEW_DECISIONS.md and docs/V4_REMAINING_WORK.md in that checkout. Engineering stays at 911d3f29236f0cd8262c5943ee07f02907fdf8c7 on design/framely-homepage, draft PR #4. Confirm its status read-only. Do not use the older media worktree for new capture or change the engineering candidate.

On the same PC, run the following from the parent. Skip starting a second server if 47655 already works.

```powershell
python -P .\Framely-V4-Handoff\creative\v4\transfer.py verify .\Framely-V4-Transfer
python -P .\Framely-V4-Handoff\creative\v4\transfer.py verify .\Framely-V4-Transfer\Campaign --campaign
node .\Framely-V4-Owner-Review\Visual-Review\runtime\serve.cjs
```

On a different computer obtain the private Framely-V4-Transfer folder from me, compare both hashes to the manifest and follow the fresh restore and detached worktree commands in V4_ACCOUNT_HANDOFF.md. Restore only into empty locations. Git contains the player and gallery code but does not contain the new footage or screenshots. Never overwrite, delete, relocate or publish recordings, source projects or earlier creative work. Export current review decisions from the original browser profile when possible. Keep them private.

Open http://127.0.0.1:47655/ and Framely-V4-Owner-Review/Visual-Review/index.html and issues.html. The 12.5 s Meridian hero, six silent features, matched demo, shared rounded player, edge fixes, lazy loading, timed mobile cues and browser checks are complete. Prioritize physical Safari and Android acceptance, phone legibility, fullscreen, actual edge defects and the 7.5 s Museum cut. Use saved evidence and check only new findings. Preserve Skydive sources, commercial drafts and alternate versions.

Obtain my explicit placement and rights decisions for each selected file before preparing final integration. Coordinate with engineering on a separate branch, retain rollback assets and run targeted checks. My website approval and release authorization are still pending. Do not modify PR #4, merge, deploy, publish, spend money, or change recording/export internals. Report material blockers and next decisions concisely.
