---
name: build-task
description: >-
  End-to-end pipeline for a described task: design (explore, draft, review,
  spec) and delivery (plan, wave-parallel implementation, review (simplify +
  code-review), ship), all executed by prebuilt Workflow scripts shipped with this skill. Human
  checkpoints: open design questions, the intent confirmation and, in the spec
  and plan steps, conflicts and unresolved blocking findings, via the
  AskUserQuestion (with --headless the decide plugin decides them).
argument-hint: "[--skip-branch-check] [--headless] [task-description]"
allowed-tools: ["Read", "Write", "Edit", "Grep", "Glob", "Bash", "Workflow", "AskUserQuestion", "ToolSearch", "EnterWorktree", "Skill", "Agent", "mcp__taskflow__get-environment"]
---

# build-task

Runs the feature-development pipeline (Design → Spec → Plan → Implement → Review → Ship) for the task text, with the heavy phases
executed by Workflow scripts. All five are single-purpose scripts shipped in
the plugin's root `workflows/` directory and run by name as
`taskflow:build-task-<name>`: the design pipeline — design (explore, size and
draft in one script), spec — and the delivery pipeline — plan, implement,
ship. This skill runs two of them directly (implement, ship). Design, Spec and
Plan run through the `taskflow:design-task`, `taskflow:spec-task` and
`taskflow:plan-task` skills, which own the scripts `build-task-design` /
`build-task-spec` / `build-task-plan` and their usage references. Review is
not a script: step 4.3 runs the `taskflow:review-task` skill. One usage
reference per directly run script — parameters, exit contract, behavior —
lives beside it; read the relevant one BEFORE each invocation:

- [design-task](../design-task/SKILL.md) — step 2: prompt → explore, size and
  approved design via `build-task-design`. Hands over `explorePath`, `size`,
  `designPath` and `findings`, or ends on a `design-task:` stop line.
- [spec-task](../spec-task/SKILL.md) — step 3: approved draft → reviewed spec
  via `build-task-spec`. Hands over `path`, `size`,
  `reviewed` and `findings`, or ends on a `spec-task:` stop line.
- [plan-task](../plan-task/SKILL.md) — step 4.1: spec → checked plan via
  `build-task-plan`. Hands over `path`, `size`, `model` and
  `findings`, or ends on a `plan-task:` stop line.
- [workflows/implement.md](workflows/implement.md) — wave-parallel Implement
  (worktree/merge rules per wave size are in the reference). Exits `complete`
  (result file + per-task results) or `error` (hard stop).
- [workflows/ship.md](workflows/ship.md) — push, PR/MR create-or-update, CI
  watch with bounded fix rounds. Returns a `ship` object; ship problems are
  reportable states, not errors.

Runs inline because it invokes the Workflow tool directly — do NOT fork it.
**No Task-list integration**: the long-running work lives inside the
workflows, whose own `phase()`/`log()` output is the progress surface. This
skill only announces its steps as single plain-text lines ("Starting step N:
…") — announcements are never questions and never substitute for a step's own
required output.

> **Every decision is asked with `AskUserQuestion`:** first print the
> `content` strings as one plain-text bullet list (skip it when empty), then
> make one `AskUserQuestion` call with 1-4 questions, 2-4 options each: the
> question text, the `options` verbatim as choices, `context` (optional) as
> the question context and a header of at most 12 characters from the `id`;
> free text arrives via "Other". `DECISIONS` = `[{id, answer}]`, the picked
> option text or the "Other" text per question. Never ask in plain prose.
> When decide's headless mode is on (`--headless`, `claude -p` or `/decide:headless on`), decide denies `AskUserQuestion`: hand the questions off one per turn. Write the `content` bullets, then the question as its own last paragraph, starting with the literal `Decision needed:` (the marker decide recognizes as an open decision, even after a findings report; then the question text with its `context`, so that no two questions of a run read the same), directly followed by its options as a bullet list and nothing after it, and end the turn there. decide answers with lines `- <question>` and `  -> <answer> (decided by ...)`: match each to its `id` by the question text; the answer is an option text or free text. Any other next prompt (decide's continue prompt: nothing was decided) → take the option that best fits the task, the safe and reversible one, and go on. The call's remaining questions are handed off the same way in the following turns.
> Apart from that hand-off, a decision is never the end of the turn: the same message carries the next step (a tool call, or the skill's last line).
> **A sub-skill's return is never the end of the turn.** design-task,
> spec-task, plan-task and review-task finish inside this running
> skill: the same message that follows their last line carries the next
> step's tool call. Ending the turn there stalls a `--headless` run, because
> no user message wakes it. The only turn endings are step 5's report, a stop
> line and a headless decision hand-off (a decision's last paragraph, which
> decide answers).

`$ARGUMENTS` may start with `--skip-branch-check` and/or `--headless` (bare
boolean flags, no value, either order) — parse and strip both before
anything else; whatever remains (trimmed) is the actual task text, used
everywhere the task text is referenced below. `--skip-branch-check`
makes step 1 trust the
already-checked-out work branch and skip its clean-tree check and worktree creation
(see step 1). Callers that have already established the correct, clean work
branch — notably `dispatch-task`, which always passes it — use this to avoid
a redundant check. `--headless` switches the decide plugin's headless mode
on once, before step 1 (`Skill(skill: "decide:headless", args: "on")`; the
mode stays on after the report, `/decide:headless off` ends it, and in
`claude -p` it is always on): decide then decides every open question
without the user and the run never waits for input; where an interactive run would
ask again, a headless run stops with a report (design-task, spec-task and
plan-task have these rules for their own steps, including the design's
re-run cap and intent check).

## Plugin context

Plugin root: ${CLAUDE_PLUGIN_ROOT}

Capture the `Plugin root:` value above and pass it to the ship script
as `PLUGIN_ROOT` (step 4.4) — agents cannot read `$CLAUDE_PLUGIN_ROOT` inside a
Bash-tool subprocess, so the script builds the absolute
`bin/ship-pr.mjs` path from it and hands it to shipper. This is
a plain **pre-injection text substitution** (the same mechanism as
`${CLAUDE_SKILL_DIR}`) — resolved
before this skill body is even sent to you, no shell command runs. **Do NOT
change this back to a load-time shell injection** (the exclamation-prefixed
backtick form that ran `echo` on this variable at load time — never write
that two-character sequence anywhere in this file, even as a quoted example:
the load-time preprocessor does not respect markdown code spans, so a prose
mention executes exactly like the real thing). A worktree-isolated
`dispatch-task` run (launched with `claude --worktree ... --bg`) refuses any
load-time injection before this skill's first step runs. Empty (loaded outside any
plugin context, or an unresolved literal `${CLAUDE_PLUGIN_ROOT}` token) →
pass it through unchanged; the ship script then returns `ship.status:
'blocked'` with a detail before the shipper runs, and nothing is pushed.

The scripts live in the plugin root `workflows/` directory as
`build-task-design`, `build-task-spec`, `build-task-plan`,
`build-task-implement` and `build-task-ship` (`.workflow.js`); their role
agents (`taskflow:designer`, `taskflow:planner`, …) live in the plugin's
`agents/` and are dispatched by the scripts via `agentType` — no skill
directory is threaded through. This skill runs implement and ship itself;
`build-task-design`, `build-task-spec` and `build-task-plan` are run by the
`design-task`, `spec-task` and `plan-task` skills (steps 2, 3 and 4.1).

## Session temp files

Every pipeline file is session-only, never a repository file:

- **Directory:** `<session scratchpad>/build-task/` from your system prompt's
  scratchpad directory (create the subfolder). Pipeline files are written with the Write tool, and only the scratchpad is both outside the checkout (no worktree-isolation refusal) and skipped by the formatter hooks.
  Only when no scratchpad is provided, run `mktemp -d -t build-task-XXXXXX` once and use that: a formatter hook may then
  reformat a written file, and the scribe's byte-count check then fails the
  write. Neither available → stop and report; every
  phase needs these files.
- **`<slug>`:** the work-branch name without its `<type>/` prefix when a work
  branch is already checked out; otherwise kebab-case from
  the task text, ≤40 chars (then also names the worktree directory and
  its `feature/<slug>` branch, step 1). design-task derives the same slug with
  the same rule.
- **Files:** `explore-<slug>.md` (`EXPLORE_PATH`) and `draft-<slug>.md`
  (`DRAFT_PATH`), both written inside design-task, `spec-<slug>.md`
  (`SPEC_PATH`), `plan-<slug>.md` (`PLAN_PATH`), `implement-<slug>.json`
  (`IMPLEMENT_PATH`), `review-<slug>.json` (`REVIEW_PATH`), `pr-body-<slug>.md`
  (`PR_BODY_PATH`) — record and hand the workflows **absolute paths**, never
  inlined content. `EXPLORE_PATH` and `DRAFT_PATH` are design-task's
  `explorePath` and `designPath` hand-over values; `SPEC_PATH` and
  `PLAN_PATH` are the `path` values of spec-task and plan-task (the same `spec-<slug>.md` / `plan-<slug>.md` names, derived beside
  `DRAFT_PATH`).
  The pipeline files `explore-`/`draft-`/`spec-`/`plan-<slug>.md` and
  `implement-`/`review-<slug>.json` are always English, regardless of
  the task text's language (every agent's final-message rule plus the
  designer/spec-writer/planner rules) — they are read only by other agents
  in the pipeline, never shown to the user directly; `pr-body-<slug>.md`
  follows the repo's documentation language because it is human-facing. The skill never Reads these files,
  except `REVIEW_PATH`, which the skill writes itself in step 4.3; it
  passes their absolute paths to the workflows and uses only the structured
  returns. `SCRATCH_DIR` is this directory itself (absolute, trailing slash
  included) — passed to the implement script only.
- **Never commit them.** Durable artifacts are the branch and its commits.
  State in commit/PR descriptions when design context matters.

## Workflow invocation rules (all scripts)

1. **Probe once:** `ToolSearch(query: "select:Workflow")`. Tool absent, or a
   script is rejected with a meta/API validation error → stop and report.
   This skill deliberately has **no Agent-engine fallback** — the workflows
   are the engine.
2. **Invoke by name with `args`:** the scripts are plugin workflows in the
   plugin root `workflows/` directory, so they are auto-discovered and run
   namespaced by the plugin name. Never use `scriptPath`: the Workflow tool
   only loads a `scriptPath` it can itself read (working directory or an
   added directory), and the plugin cache is neither — the call is rejected.
   `Workflow({name: "taskflow:build-task-<name>", args})` with `<name>` =
   `implement` or `ship` (no leading `/`; design, spec and plan run through
   their skills, steps 2, 3 and 4.1), and ONE structured `args` object — the script reads it as
   the `args` global; keys and return contract are in the per-script
   reference files linked above. Structured data, so task text and user
   answers need no string escaping. The runtime may deliver the object
   serialized as a JSON string — the scripts' `decodeArgs` parses that
   transparently.
3. **Fallback — ad-hoc script with prepended args:** when a return is
   `stage: 'args'` and its `error` starts with `args global is undefined`:
   Read the script — `<Plugin root>/workflows/build-task-<name>.workflow.js` — prepend
   exactly one line after the `meta` block — `const args = { … }` as a JSON
   object literal — and send the whole text via the `script` parameter. NEVER
   pass the tool-level `args` parameter on an ad-hoc `{script}` call: the
   global arrives `undefined` there. Once the undefined-args fallback
   triggered, use it for every later script call in this invocation. Any
   other `stage: 'args'` error means a genuinely malformed payload — fix the
   call, never switch to the fallback for it.
4. **Consume only the structured return.** Never re-derive workflow state
   from transcript output; the return object is the contract. A return with
   `stage: 'args'` means the invocation itself was malformed — fix the call
   (or apply rule 3 for `args global is undefined`), do not debug the
   pipeline.

## Steps

1. **Branch.** When `--skip-branch-check` was passed (flag paragraph above),
   skip the `git status --porcelain` clean check and the
   worktree creation/switch logic entirely — trust that the correct
   work branch is already checked out. Still determine `BASE_BRANCH` (short
   name from `git symbolic-ref refs/remotes/origin/HEAD`, fallback `main`) and
   capture `BRANCH_NAME`/`REPO_PATH` as in the last sentence below.
   Otherwise (flag absent): `git status --porcelain` must be empty — stray
   state → stop and report. Determine `BASE_BRANCH` once as above. If the
   current branch IS the base branch, do not cut a branch in this checkout;
   create a worktree and move the session into it: (a) Before creating
   it, `git -C "<root>" check-ignore -q ".claude/worktrees/<slug>"` must
   exit 0, where `<root>` is the path after the `worktree` keyword on the
   first line of `git worktree list --porcelain` (the main worktree —
   correct for submodules and separate git dirs too) — otherwise the
   worktree would show up as untracked in the main checkout: stop and
   report, asking the user to add `.claude/worktrees/` to the repo's
   `.gitignore`. (b) `ToolSearch(query: "select:EnterWorktree")`, then
   `EnterWorktree` with `name: "<slug>"` — never with `path` on a worktree
   made by hand: `ExitWorktree` cannot remove a worktree entered by
   `path`, so the user could not clean it up after the run. It branches
   from `worktree.baseRef`'s base (default: `origin/<BASE_BRANCH>`). Tool
   absent or the call rejected (e.g. the worktree already exists) → stop
   and report. (c) Rename its `worktree-<slug>` branch:
   `git branch -m "feature/<slug>"`; non-zero exit (branch already exists)
   → stop and report, naming the worktree path for manual cleanup. The new
   worktree has no gitignored files (`node_modules`, `.env`, build
   output): if the project's docs (root `CLAUDE.md`/README) name an install
   or setup command, run it there before step 2. The session stays in this
   worktree for the rest of the run; never call `ExitWorktree` — the user
   leaves it with `ExitWorktree` after the PR/MR is merged.
   Otherwise — including when resumed inside an existing worktree that
   already has an open PR/MR for its branch — stay on the current branch, do
   not cut a new one and do not switch elsewhere; the pipeline (and Ship's
   create-or-update, step 4) continues on it and updates that PR/MR. Either
   way — after the switch when (b) ran — capture `BRANCH_NAME` =
   `git branch --show-current` and `REPO_PATH` =
   `git rev-parse --show-toplevel` (absolute repo root) — also on the
   `--skip-branch-check` path (`dispatch-task` always passes it): the implement and ship
   scripts (step 4) fail loud with `stage:'args'` on an empty `REPO_PATH`
   whenever graphmind is available.
2. **Design.** Two sub-steps.
   1. **Tool probes.** Read the environment once:
      `ToolSearch(query: "select:mcp__taskflow__get-environment")`, then call
      `mcp__taskflow__get-environment` with no input. Its result is one JSON
      object of booleans, `ENV`. `GRAPHMIND_AVAILABLE = ENV.graphmind === true`
      (graphmind's tools are listed and this checkout is registered with
      graphmind; the tool checks both). Tool missing, a refusal, or a result
      that is not a JSON object ⇒ `GRAPHMIND_AVAILABLE = false`. An empty
      `REPO_PATH` (step 1) ⇒ `GRAPHMIND_AVAILABLE = false`. Compute this once
      per `build-task` invocation and reuse the same value
      for the step 4 calls (a value held in this running skill — never written
      to a file; no cross-run caching).
      design-task reads get-environment itself for its own script.
   2. **design-task.** Invoke
      `Skill(skill: "taskflow:design-task", args: "<task text>")` with
      the task text (what remains after the flags, not the flags themselves) as `<task text>`,
      with `--headless` prepended to `args` when this run got
      `--headless`, and follow it to its last line. design-task explores,
      sizes, writes and reviews the design, asks its own decisions and runs the intent acceptance; that acceptance is the
      pipeline's one human checkpoint on the design.
      - Hand-over values (the last line is no `design-task:` stop line) →
        `SIZE` = its `size`, `EXPLORE_PATH` = its `explorePath`,
        `DRAFT_PATH` = its `designPath`; keep its `findings`
        as the design findings and the `Size:` line design-task printed for
        the report (step 5).
        `SIZE` picks the designer model, the planner model and the review level.
        build-task passes it to spec-task, plan-task and review-task as `--size`.
      - A last line starting `design-task:` → surface
        that last line, then stop (nothing is committed yet).
3. **Spec.** Runs once, after design-task handed over its values. Invoke
   `Skill(skill: "taskflow:spec-task", args: "--size=<SIZE> <DRAFT_PATH>")`
   with step 2's `SIZE`, with `--headless` prepended to `args` when this
   run got `--headless`, and follow it to its last line.
   - Hand-over values → `SPEC_PATH` = its `path`; keep its `findings` as the
     spec findings. `"reviewed": false` → note it for the final report
     (step 5): the spec shipped without its completeness/ambiguity gate because the reviewer failed twice.
   - A last line starting `spec-task:` → surface that
     last line and `DRAFT_PATH`, then stop (nothing is committed yet).
4. **Deliver.** Four sub-steps. Plan runs the `taskflow:plan-task` skill.
   Implement and Ship: read the reference, run the script (invocation rules
   above), branch on `status`. Review runs the `taskflow:review-task` skill.
   Paths come from the temp directory above.
   1. **Plan.** Invoke
      `Skill(skill: "taskflow:plan-task", args: "--size=<SIZE> <SPEC_PATH>")`
      with step 2's `SIZE`, with `--headless` prepended to `args` when
      this run got `--headless`, and follow it to its last line.
      Hand-over values → `PLAN_PATH` = its `path`; keep its `model` as
      `plannerModel` and its `findings` (accepted blocking findings, usually
      empty) as the plan findings. A last line starting `plan-task:` → surface
      that last line, then stop.
   2. **Implement.** Run the implement script with args
      `{PLAN_PATH, IMPLEMENT_PATH, BRANCH_NAME, SCRATCH_DIR, GRAPHMIND_AVAILABLE, REPO_PATH}`
      (`SCRATCH_DIR` is the session-temp directory from "Session temp files"
      above, trailing slash included — implementers write their test-evidence
      files there for the per-task reviewer). `complete` → keep `tasks`,
      `waves` and the implement `minorFindings`. The implement script starts
      and ends with the verification gate: a base that is not green (setup,
      tests or lint) stops it before any task runs, and a `Gate` error (still
      not green after one fix round; a blocked or null final gate stops without one) stops the pipeline before Review under
      the one error rule below.
   3. **Review.** Invoke
      `Skill(skill: "taskflow:review-task", args: "--size=<SIZE> --spec=<SPEC_PATH> <BASE_BRANCH>")`
      with step 2's `SIZE` and step 3's spec path, with `--headless` prepended to `args` when
      this run got `--headless`; follow it to its report, then continue here.
      review-task commits pending changes and runs its stage workflow over
      `<BASE_BRANCH>...HEAD` (simplify, read-only review jobs, organize with a
      spec check, fix with rereview), asks about every fix that would contradict the spec itself,
      commits each stage's edits and prints `Size:`, the line
      `Review level: <level> (size <X>)` (it owns the size → level table) and
      an `Environment:` line. review-task stopped on an error (branch guard,
      commit failure, a workflow error), refused with `review-task: HEAD is on
      ..., not <BRANCH_NAME>` (HEAD off the work branch), or its report says the code-review
      job failed → surface its message and stop (no `REVIEW_PATH`, no Ship). Then Write `REVIEW_PATH`
      (English) with the Write tool:
      `{"size": "<SIZE>", "level": "<level>", "commits": ["<hash> <subject>", ...], "summary": "<stage summary from the report, incl. unresolved findings and the spec decisions>"}`
      — `commits` from the report's `git log --oneline` list. When
      review-task stopped with "no changes to review", write
      `"level": "none"`, `"commits": []` and that sentence as `summary`.
      Keep the `Review level:` line, the commits and the summary for step 5.
   4. **Ship.** Skip this sub-step when the user asked not to open a PR/MR
      (the task text or a later message says so) — there is no ship arg
      for it; step 5 then reports "PR/MR skipped at the user's request".
      Otherwise run the ship script with args
      `{SPEC_PATH, PLAN_PATH, IMPLEMENT_PATH, REVIEW_PATH, PR_BODY_PATH, BRANCH_NAME, BASE_BRANCH, PLUGIN_ROOT, GRAPHMIND_AVAILABLE, REPO_PATH}`.
      It pushes, creates or updates the PR/MR and watches CI with bounded fix
      rounds; keep the returned `ship` object (url, CI outcome). Ship problems
      are reportable `ship.status` values, not errors.

   The one error rule for the script sub-steps (Implement, Ship; Plan follows 4.1's stop line): **any
   `status: "error"` (any stage) → surface `stage`, `error` and the returned
   `tasks`/`results`, then stop.** Stop means stop: a failed
   task or wave-merge conflict is a hard stop — never retry the merge, never
   resolve a conflict, and never continue on a half-implemented plan (the
   implement return's `results` are the per-task `taskResults` and name any
   abandoned worktrees/branches or left-behind commits for manual cleanup).
5. **Report.** Terminal step. Report one short summary: the `Size:` line
   design-task printed, the planner model (`plannerModel`, the `model` of
   plan-task's hand-over values), wave layout and
   per-task results (id, model, status — `waves` and `tasks` from the
   implement return), the `Review level:` line, the review commits and the
   review summary (step 4.3), the collected minor findings (the implement
   return's `minorFindings`, design — the `findings` of design-task's
   hand-over values — and spec — the `findings` of spec-task's hand-over values),
   the plan findings
   (the `findings` of plan-task's hand-over values: blocking findings the user
   accepted), and the `ship` outcome from the ship
   return (PR/MR url, CI status; on `ci_failed`/`blocked` state plainly what
   the human must pick up) — or "PR/MR skipped at the user's request".
   Merging the PR/MR is not this skill's job.
