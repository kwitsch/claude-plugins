---
name: build
description: Take a described task through design, spec, plan, implementation, review and ship to a pull request whose CI was watched. Use it only for a request for this whole pipeline, not for a small edit or a question.
argument-hint: "<task>"
---

Task: $ARGUMENTS

If the task is empty, take it from the conversation. If there is none, say that the call is `/aidevassist:build <task>` and stop.

You drive the pipeline: call the tools and commands yourself, and start agents only for design, planning, implementation, review and fixes. Keep the order of the steps.

## Rules

- The binary is always `"$HOME/.local/bin/aidevassist"`. Input goes through a heredoc `<<'JSON'`. No command substitution: the guard of a worktree session refuses it.
- Exit 0 of a `flow` command means that there is a result: read its `status`. Exit 2 is wrong input: correct it. Exit 1 has no result: stop with the message.
- MCP tools may be deferred: load `size` and `triage` once with ToolSearch.
- `triage` and `explore` always get `root`, because after EnterWorktree their default is still the checkout the session started in. It is the absolute checkout of the session; agents of a parallel task use the worktree of that task.
- Give agents paths, ids and decisions, not content. They return the fixed lines of their role. Wait for the answers before the next step, with `run_in_background: false` where the Agent tool has that field. Start agents that work at the same time in one message.
- An agent that answers in another form is asked once for its lines, if you can continue it. One without a usable answer is started once more only if it changed nothing (same `HEAD`, clean tree); otherwise stop.
- `blocked` from the designer, the planner or a fixer (after a review, a gate or CI) stops the run; for tasks see `implement.reference.md`. After every fix `git status --porcelain` in its `ROOT` prints nothing, else stop and name the uncommitted files in the report.
- The permission mode may have refused a tool or a command. Never reach the same effect another way, also not for an agent: use the fallback this skill names for it, else stop and name the refused call.
- Never reset, stash, force-push, push to the base branch, merge the pull request or switch on auto-merge.
- A stop ends the run with the report: what is done, where the work lies (branch, commits, worktrees, run files) and what the user has to do.

## Asking

Ask with AskUserQuestion, 2 to 4 options. The run is unattended when the user said not to ask, or when the tool is missing or refused; one refused question makes the rest unattended. Then choose:

- Open design question: the first option, which is the safe, reversible one.
- Acceptance of the design: accepted if its review has no blocking finding left, else stop.
- Blocking finding of the spec or plan review that is left after the one revision: stop. Attended: ask, with stopping as one of the options.
- Review fix that contradicts the spec: keep the spec, report the finding as open.
- Conflict with the base branch: leave the branch as it is, push it, and name the conflict in the pull request and the report.

Write every such choice to `run.md` under "Assumptions" and into the report.

## Models

Pass the model with every Agent call.

| Size | designer, planner | reviewer of documents | reviewers of the branch, by perspective                   |
| ---- | ----------------- | --------------------- | --------------------------------------------------------- |
| S    | sonnet            | sonnet                | one with all                                              |
| M    | sonnet            | sonnet                | two: correctness and safety; spec, tests and simplicity   |
| L    | opus              | opus                  | three: correctness; spec and tests; safety and simplicity |
| XL   | opus              | opus                  | four: correctness; spec and tests; safety; simplicity     |

A task that is `trivial` or `standard` uses haiku for implementer and reviewer, a `complex` one opus for the implementer and sonnet for the reviewer. Reviewers of the branch and of its fixes use opus. Fixers after a gate, the review and CI use sonnet.

## Fallbacks

- Binary missing or older than 0.4.0: stop before anything is changed and name `/aidevassist:setup`. Without it there is no gate.
- No Agent tool: stop. Reviews need a second pair of eyes.
- `explore`: the agents use Grep, Glob and Read and say so.
- `size`: pick the size yourself, the larger of two that fit. For a plan task the value of the plan counts.
- `triage`: use `git status --porcelain`, and `git diff --name-only <diff base>...HEAD` for the files of the findings.
- `gh` or `glab` missing, or no remote: the branch stays local, or is pushed without a pull request. Say which.
- CI that ends in `error`, `none` or `blocked`, or stays `running`: report it as unknown, absent or unfinished, never as passed.

Name the first missing daemon tool once, with its message and `/aidevassist:setup`. List every fallback in the report. Never report a skipped check as passed.

## Step 1: preflight and branch

1. `"$HOME/.local/bin/aidevassist" version --json`: `version` is at least 0.4.0; `dev` is fine.
2. `git status --porcelain` prints nothing, else stop. The base branch is `git symbolic-ref --short refs/remotes/origin/HEAD` without `origin/`. If that fails, it is the branch that the `ref: refs/heads/…` line of `git ls-remote --symref origin HEAD` names. Without a remote or such a line it is `main`, only if that branch exists; otherwise stop. A detached `HEAD` stops the run.
3. On another branch than the base: stay there. On the base branch: derive a slug of at most 40 characters from the task. An existing branch `feature/<slug>` stops the run.
   - If `git check-ignore -q .claude/worktrees/<slug>` succeeds and EnterWorktree exists: enter a worktree with `name: <slug>`, then `git branch -m feature/<slug>`.
   - Otherwise `git switch -c feature/<slug>`, unless the project's instructions forbid work in the main checkout; then stop.
4. Note the checkout (`git rev-parse --show-toplevel`) and the branch.
5. The diff base is one value: `origin/<base branch>`, or the local base branch without a remote. The review diff, `triage` and the impact lens use it. It says what the pull request changes and is not the gate base.

Run files lie in `<run>` = `<scratchpad>/aidevassist-build/<slug>/`, with the scratchpad the system prompt names; without one, in the directory that `mktemp -d -t aidevassist-build-XXXXXX` prints. The slug is the branch name without its type prefix. Only copies of `design.md`, `spec.md` and `plan.md` are ever committed, and only when `build.docs_dir` has a value.

- `design.md`, `spec.md` (designer), `plan.md` (planner)
- `run.md` (you): size, checkout, branch, base branch, diff base, baseline head, gate base, coverage report, `<docs_dir>`, `<docs>` and the commit of the documents; tasks with status, commit and, in a parallel wave, `BRANCH` and `ROOT`; decisions, assumptions, fallbacks, open findings. Update it after every step, and read it again after a compaction.
- `test-<task id>.txt` (implementer), `verify-<label>.json`, `.err` and `.exit`, `pr.md` (you)

Then, with the branch or worktree entered, read `build.docs_dir` once per run, at the top of the checkout. The first command creates `<run>`:

```bash
mkdir -p "<run>"
"$HOME/.local/bin/aidevassist" config show --project . 2> "<run>/config.err" | cut -f1,2 | grep '^build\.docs_dir'; wc -c < "<run>/config.err"
```

The command names no format, because 0.4.0 knows none. The line with the key is the key, a tab and the value; the last line is the byte count of `config.err`. In this order:

1. No byte count, or not `0`: fallback. The report points to `aidevassist config show --project .`. Never read, print or quote `config.err`: its messages can hold keys and values of the project file.
2. No line with the key (so with 0.4.0), or nothing after the tab: the storing is off, which is no fallback.
3. Otherwise the value is `<docs_dir>`.

A fallback of the documents: the run goes on, they stay only in `<run>`, and the report names this with its reason.

## Step 2: design

1. Call `mcp__plugin_aidevassist_aidevassist__size` with `{"task":"<the task>"}` and use `size`. When `confident` is false, take the larger of the two most likely sizes in `probabilities`.
2. `aidevassist:designer`, mode `design`, with the task, the checkout and the path of `design.md`. It searches the code itself.
3. `aidevassist:reviewer`, mode `document`. Blocking findings go to the designer once (mode `revise`), then the reviewer checks once more.
4. Ask the open questions, at most four, and have the answers worked in. Then show the key points, with every blocking finding left after the second check, and ask for acceptance: accept, change, stop. A change goes to the designer, and you ask again.
5. Call `size` again with the key points and the goal as the task. This value counts from here on.

## Step 3: spec

The designer, mode `spec`, writes `spec.md` from the accepted `design.md` and decides nothing anew. The reviewer, mode `document`, checks it against the design: one revision, one more check. For a blocking finding that is left see "Asking".

## Step 4: plan

Keep this order:

1. `aidevassist:planner` with the checkout and the paths of `spec.md` and `plan.md`. Note its `COVERAGE_REPORT` in `run.md`.
2. Check the plan and read `status`:

   ```bash
   "$HOME/.local/bin/aidevassist" flow plan_load <<'JSON'
   {"plan":"<run>/plan.md"}
   JSON
   ```

3. `invalid`: its `findings` go to the planner for one structural correction, at most once, then `flow plan_load` again. Still `invalid`: stop.
4. The reviewer, mode `document`, checks the plan against the spec: coverage, order, tests per task.
5. Blocking findings: one review revision by the planner, at most once, then `flow plan_load` again and one more check by the reviewer. If the plan is `invalid` now, stop; there is no second structural correction. A blocking review finding that is left: ask; unattended, stop.
6. For every task call `size` with `{"task":"<title, files, consumes, produces>","scale":"step"}`, all in one message. When `confident` is true, the larger of the answer and the `complexity` of the plan counts, otherwise that of the plan. It only picks the models; do not edit the plan.

The `waves` of the last answer are the ones to run.

## Steps 5 and 6: implement and finish

Read [implement.reference.md](implement.reference.md) now and follow it. When its final gate is green, read [finish.reference.md](finish.reference.md) and follow it. Both lie beside this file. If a read is refused or fails, stop and name the absolute path of the file; never run the step from memory. Committed work stays as it is.

## Step 7: report

Size; waves and tasks with status, model and commit; gates with their checks, a `skipped` one called skipped; findings fixed and open; assumptions; fallbacks; worktrees that stay; pull request and CI. Say that merging is up to the user.

Name the place of the documents: `<docs>` with its commit, or `<run>`; also when the run stopped.
