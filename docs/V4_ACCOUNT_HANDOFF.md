# Framely V4 account handoff

[Rhythm-Sanghi/Framely](https://github.com/Rhythm-Sanghi/Framely) · [creative/framely-v4-handoff](https://github.com/Rhythm-Sanghi/Framely/tree/creative/framely-v4-handoff) · ₹0 · private editorial review pending.

The aim is a short, honest demonstration of browser recording and local editing. Follow Record → Refine → Export using real Studio actions, restrained violet, warm white and near black. Preserve the user's screen content and keep actions outside the picture.

The creative branch starts at **911d3f29236f0cd8262c5943ee07f02907fdf8c7**. [PR #4](https://github.com/Rhythm-Sanghi/Framely/pull/4) was open, draft and unmerged on design/framely-homepage at this exact SHA. Main was dd890ce7dfdd1084f0ec580181fa9769141f24e0. The creative branch adds a separate presentation overlay, gallery and audit sources. It leaves application, CI and production files untouched. The public repository cannot supply the private review media.

The original Windows parent is `C:\Users\Test\Documents\Framely`. The engineering checkout is video_free. The older media/framely-v4 worktree video_free-media at 0def30b has three untracked historical files in review-v4. All three are archived. Do not use that revision for fresh capture. The unrelated prunable worktree was left alone.

## Resume on the same PC

Open Framely-V4-Owner-Review/Visual-Review/index.html and issues.html from disk. Preview [47655](http://127.0.0.1:47655/). Only if the server is stopped, run from the parent folder in PowerShell:

```powershell
node .\Framely-V4-Owner-Review\Visual-Review\runtime\serve.cjs
```

In another terminal, if needed, run `npm.cmd --prefix .\Framely-Media-Studio-V4\Current start` for the pinned snapshot on 47651 and previous proposal on 47652. No dependencies need installing for the saved local builds. Export decisions from each original browser profile before switching. The new gallery uses framely.v4.visual.911d3f2.r2, independently of the older gallery.

## Restore in a new empty parent

Use authorized GitHub access. Copy the **entire private Framely-V4-Transfer folder** by a trusted private channel into this parent. Compare both ZIP hashes with the [manifest](V4_ASSET_MANIFEST.md). Use the original computer if the package is absent. Stop on any failure.

```powershell
git clone --single-branch --branch creative/framely-v4-handoff https://github.com/Rhythm-Sanghi/Framely.git Framely-V4-Handoff
git -C Framely-V4-Handoff rev-parse HEAD
git -C Framely-V4-Handoff worktree add --detach ../video_free 911d3f29236f0cd8262c5943ee07f02907fdf8c7
Get-FileHash .\Framely-V4-Transfer\Framely-private.zip, .\Framely-V4-Transfer\Campaign\Framely-private.zip
$tools = '.\Framely-V4-Handoff\creative\v4'
python -P "$tools\transfer.py" restore .\Framely-V4-Transfer
python -P "$tools\transfer.py" restore .\Framely-V4-Transfer\Campaign --campaign
node .\Framely-V4-Owner-Review\Visual-Review\runtime\serve.cjs
```

Restore validates the archive and extracted bytes. Use **verify** in place of **restore** on an existing installation. **check** validates only the ZIP entries. Restoration refuses existing destination roots. The recovered video_free-media/review-v4 is archival source only. It needs no Git metadata.

## Rebuild the proposal from committed source

In a second terminal from that parent, use a fresh Working-Review directory. The original PC already has a test rebuild. Skip prepare if reusing it. The versioned source lives in creative/v4. Copy any subsequent intended edits back to the creative branch explicitly.

```powershell
python -P .\Framely-V4-Handoff\creative\v4\prepare.py
Set-Location .\video_free
npm.cmd ci
node ..\Framely-V4-Owner-Review\Working-Review\runtime\build.mjs
node ..\Framely-V4-Owner-Review\Working-Review\runtime\serve.cjs
```

Run only one server on 47655. Stop your own previous foreground server first. Open Working-Review/index.html. The builder checks a clean exact engineering SHA, uses Vite to substitute the landing presentation in memory, and copies private media into the isolated output. Keep all output outside Git. Earlier site snapshots and review scripts have historical assumptions, including local Playwright/axe libraries in rc-review. They are unnecessary for resuming the preview.

Observed Windows tools were Git 2.56.1, Node 26.15.0, npm 11.21.3, Vite 8.4.1 and Playwright 1.65.2. Python 3.12.10 standard library suffices for restore. Optional editing and analysis used FFmpeg 9.0.2, PyAV 19.1.0, NumPy 2.5.5 and Pillow 13.0.0. Use the lockfile. No paid services required.

Read [review decisions](V4_REVIEW_DECISIONS.md) and [remaining work](V4_REMAINING_WORK.md) before making changes.
