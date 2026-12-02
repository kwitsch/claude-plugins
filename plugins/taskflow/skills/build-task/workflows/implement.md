# build-task implement script — usage reference

Delivery pipeline, phase 2 of 4: load the plan's tasks → compute waves →
verification gate baseline → per task implement, review, at most one fix →
per-wave merge for multi-task waves → final verification gate (one fix
round) → write the implement result file.

## Contents

- [Invocation](#invocation)
- [Parameters (`args` object)](#parameters-args-object)
- [Preconditions](#preconditions)
- [Result (exit contract)](#result-exit-contract)
- [Behavior notes](#behavior-notes)

## Invocation

**Primary:** `Workflow({ name: "taskflow:build-task-implement", args })`
with ONE structured `args` object — the script reads it as the global `args`.
The runtime may deliver the object as a JSON string; `decodeArgs` parses that
transparently.

**Fallback** — only when the return is `stage: 'args'` and its `error` starts
with `args global is undefined`: Read `<PLUGIN_ROOT>/workflows/build-task-implement.workflow.js`, prepend
exactly one line after the `meta` block — `const args = { … }` as a JSON object
literal — and submit the whole text via the Workflow tool's `script`
parameter, without the tool-level `args` parameter. Any other
`stage: 'args'` error means a malformed payload: fix the call.

Role agent: the merger is the plugin agent `taskflow:worktree-merger`
(`agents/`, dispatched via `agentType`, model from the script). The
plan loader, implementer, per-task reviewer, fixer, verification gate and
scribe are fully inline agents.

## Parameters (`args` object)

| Key                   | Type    | Required | Meaning                                                                                                                                                                                                                                                                                                                                                                                                               |
| :-------------------- | :------ | :------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PLAN_PATH`           | string  | yes      | Absolute path of the plan file the plan script wrote (its `planPath`)                                                                                                                                                                                                                                                                                                                                                 |
| `IMPLEMENT_PATH`      | string  | yes      | Absolute temp path of the JSON result file this script writes (`implement-<slug>.json`)                                                                                                                                                                                                                                                                                                                               |
| `BRANCH_NAME`         | string  | yes      | Current work branch (`git branch --show-current`)                                                                                                                                                                                                                                                                                                                                                                     |
| `SCRATCH_DIR`         | string  | yes      | Absolute session-scratch directory, trailing slash included (build-task's `<session scratchpad>/build-task/`) — implementers write `test-evidence-<branch slug>-task-<id>.txt` there for the reviewer; the branch slug is `BRANCH_NAME` with every character outside `[A-Za-z0-9._-]` replaced by `_`, and each run overwrites the file; the verification gate writes `gate-evidence-<branch slug>-<label>.txt` there |
| `GRAPHMIND_AVAILABLE` | boolean | no       | `false` (default). `true` ⇒ the implementers, per-task reviewers and fixers (`project` = their own checkout, `git rev-parse --show-toplevel`) get a hint to use the graphmind MCP tools (`project` as given). Requires a non-empty absolute `REPO_PATH`                                                                                                                                                               |
| `REPO_PATH`           | string  | no       | `''` (default). Absolute checkout root (`git rev-parse --show-toplevel`). **Required when `GRAPHMIND_AVAILABLE` is `true`**                                                                                                                                                                                                                                                                                           |

Guards: missing required keys, or a `PLAN_PATH`, `IMPLEMENT_PATH`,
or `SCRATCH_DIR` that is not an absolute path return
`status: 'error', stage: 'args'` before any agent is dispatched.

## Preconditions

- Work branch (`BRANCH_NAME`) checked out, `git status --porcelain` empty. On
  the `dispatch-task` path (where build-task's step 1 check was skipped via
  `--skip-branch-check`), this is guaranteed by dispatch-task's fresh
  `claude --worktree` cut and its own `git checkout -b "feature/<slug>"`.
- Worktree isolation (multi-task waves) branches from the repo's DEFAULT
  branch — the script compensates by hard-resetting each isolated implementer
  to `BRANCH_NAME` first.

## Result (exit contract)

One structured object; `status` is the discriminator. Consume only this
return. Every return after the args check carries `tasks`, `waves` and
`minorFindings`, so per-task results can be reported without reading a file.

### `status: 'complete'`

| Field           | Meaning                                                                                                                                                                                                                          |
| :-------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `implementPath` | The result file (`IMPLEMENT_PATH`): `{branch, plan, tasks, waves, taskResults, minorFindings, gate}` (`gate`: the final gate's `{status, head, checks, evidencePath}`) — read by the ship script's pr-author, never by the skill |
| `tasks`         | `[{id, title, complexity, model, status}]` — model per task from complexity (trivial→haiku, standard→haiku, complex→`opus`); `status` `done`                                                                                     |
| `waves`         | Wave layout, e.g. `[[1,2],[3]]` — file-overlap ∪ consumes→produces ∪ conservative fallback                                                                                                                                       |
| `minorFindings` | Non-blocking per-task review findings `[{id, minor: [...]}]` — pass through to the final report                                                                                                                                  |

### `status: 'error'`

| `stage`     | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Action                                                                                                                                                                                                                                                                                                                                                         |
| :---------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `args`      | Invocation malformed (missing keys, relative path) or `args global is undefined`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Fallback for `args global is undefined`; otherwise fix the call                                                                                                                                                                                                                                                                                                |
| `Implement` | The plan tasks could not be loaded (`tasks`, `waves`, `results` empty), a task failed, a merger failed or a wave merge hit a conflict (multi-task waves only), or the result file could not be written                                                                                                                                                                                                                                                                                                                                                                        | HARD STOP. Never retry the merge, never resolve conflicts, never continue on a half-implemented plan. Carries `tasks` (status `done`/`failed`/`pending`), `waves`, `results` and `minorFindings`; `results` (the per-task `taskResults`: `{id, status, branch, worktreePath, …}`) names abandoned worktrees/branches or left-behind commits for manual cleanup |
| `Gate`      | The verification gate is not green. At the baseline (before wave 1): the untouched base fails Setup, Test or Lint, the plan has no complete `## Verification toolchain`, HEAD is not on `BRANCH_NAME`, a command left untracked files, or the gate returned null twice; nothing was implemented (every task `pending`). After the last wave: still not `green` after one `fix:gate` round and `gate:recheck`, or `gate:final` blocked or null (no fix round runs then); all tasks are committed on `BRANCH_NAME` and the return also carries `gate` (failures, evidence path) | HARD STOP. Surface `error`; no review-task, no ship. Fix the base or the branch by hand; each gate run's commands and output are in `gate-evidence-<branch slug>-<label>.txt` in `SCRATCH_DIR`. Carries `tasks`, `waves`, `results` and `minorFindings`                                                                                                        |

A wave-merge conflict means the wave analysis missed a real dependency — that
is a planning defect to surface, not a git problem to solve. When only the
result file could not be written, all tasks are committed on `BRANCH_NAME`.

## Behavior notes

- One `haiku` loader agent reads `## Global Constraints` and the
  `## Machine-readable tasks` JSON block from the plan through a schema; the
  script rejects an empty list, non-numeric or duplicate ids, or a task count
  that differs from the plan's `### Task` heading count (one retry).
- Waves with more than one task: every implementer runs with
  `isolation: 'worktree'`, and the wave is merged by a separate merger agent
  (`git merge --no-ff`, task-id order, worktree cleanup before branch delete).
- Waves with exactly one task (single-task wave): the implementer runs
  non-isolated and commits directly on the work branch; no merger runs. It
  verifies branch == `BRANCH_NAME` and a clean tree itself (prompt-level guard);
  the per-task reviewer re-checks the branch and commit. A failure leaves its
  commits on the work branch for manual revert.
- The per-task review gate runs on the `haiku` alias for `trivial` and
  `standard` tasks and on the `sonnet` alias for `complex` tasks; depth comes
  from the review-task step, never from the per-task gate. The implementer runs
  on `haiku` (`opus` for `complex` tasks); the per-task fixer reuses the
  implementer's model. Loader, merger and scribe run on `haiku`; the verification gate and its fixer on `sonnet` (`MODELS.gate`).
- The result file is written by a `haiku` scribe with the Write tool (one retry,
  same method); its size is the `bytes` that `mcp__taskflow__check-file`
  answers (a tool answer is final; a separate `wc -c` runs only when the tool
  has no schema or the call is denied or errors). That size must equal the
  expected byte count (or that plus a trailing newline; one retry) — a
  truncated JSON file is never accepted.
- Verification gate, strict baseline: before wave 1 an inline agent (label
  `gate:baseline`) runs the plan's `## Verification toolchain` Setup, Test and Lint commands on the untouched work branch and records `head` as the diff base. Anything other than `green` (red, blocked, or null twice) stops the script with `stage: 'Gate'` before any task runs. Failures that already exist on the base are never allow-listed, and the baseline gets no fix round.
- Verification gate, final: after the last wave (only when no task failed) `gate:final` runs Setup, the whole test suite, Lint, the Format check of the changed files (`<files>` = `git diff --name-only --diff-filter=d <baseline head> HEAD`; format debt in untouched files never fails it) and the coverage check. Red → one `fix:gate` round (a dedicated gate fixer that fixes the failures, adds missing tests and never weakens a test or relaxes a lint, format or coverage setting) → `gate:recheck`; a `green` result that still lists failures is handled like red; `blocked` or null gets no fix round; anything other than `green` after that → `stage: 'Gate'`.
- Coverage rule: a changed behavior file counts as covered only through test lines added or changed on the branch that target it. A file with a runtime harness (`src/` module, CLI, hook, built entry) needs a test that imports it or runs it through its public entry, plus at least 80% of its changed lines when the repo has a coverage command; a shape or pin test never covers it. A file without a runtime harness (a `*.workflow.js` only the Workflow tool runs, an agent or skill asset) is covered by a shape or pin test that reads it and asserts on its content or path.
- Gate evidence: every gate run writes its commands and their full output to `gate-evidence-<branch slug>-<label>.txt` in `SCRATCH_DIR` (label `baseline`, `final` or `recheck`; each run overwrites the file). Every gate run first requires a clean tree (uncommitted changes make it `blocked`), so a restore never discards a user's edit. The gate changes no source file and commits nothing; tracked files a command modified are restored (a Test, Lint, Format check or Coverage command that modified one is a failure; Setup, which may normalize a lockfile, only names it in `detail`), and untracked files a command created are moved into `SCRATCH_DIR` and named in `detail`. Commands are the backticked text of each plan line; the note after the closing backtick is never run.
