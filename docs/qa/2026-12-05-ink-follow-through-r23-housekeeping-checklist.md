# Ink follow-through, R23, housekeeping — QA checklist

R23 of `docs/superpowers/specs/2026-12-05-ink-follow-through-prd.md`: the
fluid-simulation caches and the old merged branches. Both were the owner's
to decide (the rest of Q11), and both were decided on 2026-12-06. No code
changed. Neither thing is in the repository's files: the caches are
gitignored and the branches were on GitHub. This records what was there,
what was done, and how to undo it.

**How it was done (2026-12-06).**

- **Looked at first.** Every folder under `.cache/ink/` was sized and its
  files counted by kind. Every branch on GitHub was checked against `main`
  and against its pull request.
- **Put to the owner** as two questions, each with what was found and a
  recommendation. Both recommendations were taken: move the fluid caches to
  the trash and keep the current renders; delete all eight branches.
- **The caches were moved to the system trash** with `gio trash`, not
  deleted.
- **The branches were deleted** with one `git push origin --delete`, after
  checking that none had moved since it was looked at.

## 1. The ink cache

The PRD says `.cache/ink/` "holds about 1.3 GB of fluid-simulation caches
... nothing reads them". It held two things.

| | Size | Files | What it is |
|---|---|---|---|
| Fluid caches, eight places | 1,310 MB | 1,269 | The first approach, ink simulated in water: `.vdb` and `.uni` caches and the frames rendered from them. Nothing reads them: the simulation was taken out of `ink_flipbooks.py` when the ink became brushed strokes. |
| Per-cell renders, 30 folders | 15 MB | 487 | One PNG per cell of each clip in use, written by `scripts/blender/ink_flipbooks.py` on its way to the packed sheets in `public/fx/ink/`. The game does not read them; a rebuild would write them again. |

The eight places: `bloom-final-soft` (267 MB), `bloom-mid` (186 MB),
`splat-draft` (17 MB), `splat-mid` (53 MB), `splat-final` (310 MB),
`splat-final-smooth` (190 MB), `floor-mid` (36 MB), and `floor-final/cache`
(258 MB). `floor-final/frames` is the floor clip in use and stays.

| Check | Expected | Observed | Result |
|---|---|---|---|
| The owner's go-ahead (R23, Q11) | Asked before anything moves | Asked with the two kinds told apart; answer: trash the fluid caches, keep the renders. | PASS |
| Only the fluid caches went | No `.vdb` or `.uni` left; the renders untouched | 0 `.vdb` or `.uni` files left. The 487 kept PNGs have the SHA-256 hashes they had before, and they are all that is left: 30 folders, 14.6 MB. | PASS |
| Nothing was deleted | In the trash, restorable | Eight entries in the system trash, 1,310.3 MB, each with its original path recorded. The trash was empty before. | PASS |
| The game is unaffected | `public/fx/ink/` unchanged | All 44 files identical by hash, 3,589,506 bytes. | PASS |
| Still gitignored | No change to `git status` | Clean. | PASS |

## 2. The branches

| Branch | Last commit | Pull request | In `main`? |
|---|---|---|---|
| `claude/affectionate-bhaskara-92e0eb` | `c049f75` | #9, merged | Entirely |
| `feat/revenge-pool` | `6ed30b3` | #7, merged | Entirely |
| `feat/the-lapse` | `0635ec8` | #5, merged | Entirely |
| `fix/dev-server-boot` | `d61a55c` | #4, merged | Entirely |
| `visual-second-pass-followups` | `3eff523` | #2 and #3, merged | Entirely |
| `worktree-feat+answer-flanks` | `55dac89` | #8, merged | Entirely |
| `worktree-feat+revenge-round-cap` | `e251e6a` | #6, merged | Entirely |
| `worktree-visual-identity-second-pass` | `dc5a655` | #1, merged | All but one commit |

**The one commit.** `dc5a655` is the merge commit of pull request #2, which
merged `visual-second-pass-followups` into this branch 21 minutes after the
branch itself had been merged into `main` by #1. The same follow-ups went
into `main` five minutes later by #3. Both of `dc5a655`'s parents
(`441f913`, `3eff523`) are in `main`, and its tree is exactly the tree a
clean merge of the two gives. It holds nothing `main` lacks.

| Check | Expected | Observed | Result |
|---|---|---|---|
| The owner's go-ahead (R23, Q11) | Asked before anything is deleted | Asked with the eighth branch's extra commit explained; answer: delete all eight. | PASS |
| No branch had moved | Tips as first checked | All eight tips the same immediately before deleting. No pull request was open. | PASS |
| Deleted | Only `main` and this work's branch on GitHub | `git ls-remote --heads origin` showed `main` alone before this branch was pushed. | PASS |
| No work lost | Every change in `main` | Seven tips are ancestors of `main`. The eighth is the merge commit above. | PASS |
| No local branch or worktree left behind | None | The only local branch was `main`, and the only worktree the main one. | PASS |

## 3. To undo

- **A cache folder:** restore it from the trash in the file manager, or
  `gio trash --restore trash:///<name>`. Each goes back to the path it
  came from. The one named `cache` belongs in `.cache/ink/floor-final/`.
- **A branch:** the *Restore branch* button on its merged pull request, or
  `git push origin <commit>:refs/heads/<name>` with a commit from the
  table. GitHub keeps each pull request's head (`refs/pull/N/head`). For
  `worktree-visual-identity-second-pass` that head is `441f913`, the
  commit before the merge commit.

## 4. What this leaves

- **The disk space is not back yet.** The caches are in the trash. The
  1.3 GB is freed when the owner empties it; nothing else was in it.
- **`.cache/proof/`** is 199 MB of proof captures from this work, also
  gitignored. R23 does not name it and it was not touched.
- **`dc5a655` is no longer on any branch.** GitHub may collect it in time.
  It is still in this machine's clone.

## 5. Gates

| Gate | Result |
|---|---|
| `npm run check` | 99 files, 1,105 tests pass. No code changed. |
| Ink assets under `public/fx/ink/` | 3,589,506 bytes, unchanged; the limit is 4 MB. |
| End-to-end, frame timing, effects matrix | Not re-run: nothing that runs changed. The PRD and this document. |
