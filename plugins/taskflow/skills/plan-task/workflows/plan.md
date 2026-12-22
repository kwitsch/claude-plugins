# build-task plan script — usage reference

Delivery pipeline, phase 1 of 4: approved spec → implementation plan → plan
check → at most one revision round → recheck. The planner writes the plan
file the implement script consumes. Run by the `plan-task` skill, which owns
this reference.

## Contents

- [Invocation](#invocation)
- [Parameters (`args` object)](#parameters-args-object)
- [Preconditions](#preconditions)
- [Result (exit contract)](#result-exit-contract)
- [Behavior notes](#behavior-notes)

## Invocation

**Primary:** `Workflow({ name: "taskflow:build-task-plan", args })`
with ONE structured `args` object — the script reads it as the global `args`.
The runtime may deliver the object as a JSON string; `decodeArgs` parses that
transparently.

**Fallback** — only when the return is `stage: 'args'` and its `error` starts
with `args global is undefined`: Read `<PLUGIN_ROOT>/workflows/build-task-plan.workflow.js`, prepend
exactly one line after the `meta` block — `const args = { … }` as a JSON object
literal — and submit the whole text via the Workflow tool's `script`
parameter, without the tool-level `args` parameter. Any other
`stage: 'args'` error means a malformed payload: fix the call.

Role agent: the planner is the plugin agent `taskflow:planner` (`agents/`,
dispatched via `agentType`, model from the script). The plan
checker is a fully inline agent.

## Parameters (`args` object)

| Key                   | Type   | Required | Meaning                                                                                                                                                                                                                                    |
| :-------------------- | :----- | :------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SPEC_PATH`           | string | yes      | Absolute path of the user-approved spec file (spec-task's `path` hand-over value)                                                                                                                                                          |
| `PLAN_PATH`           | string | yes      | Absolute temp path where the planner writes the plan (session scratch, never in the repo)                                                                                                                                                  |
| `SIZE`                | string | no       | `''` (default). Task size `S` / `M` / `L` / `XL` (case-insensitive); picks the planner model                                                                                                                                               |
| `GRAPHMIND_AVAILABLE` | bool   | no       | Default `false`. `true` ⇒ the planner confirms paths/signatures via the graphmind MCP tools (`project` = `REPO_PATH`)                                                                                                                      |
| `REPO_PATH`           | string | no       | Default `''`. Absolute checkout root (`git rev-parse --show-toplevel`). **Required when `GRAPHMIND_AVAILABLE` is `true`**                                                                                                                  |
| `USER_INPUT`          | string | no       | `''` (default). Non-empty = resume: the JSON string `{"decisions": [{id, question, answer}], "findings": [...]}` with every decision so far. The planner rewrites `PLAN_PATH` in place following it; the plan checker treats it as binding |

Guards: missing required keys, a `SPEC_PATH` or `PLAN_PATH` that
is not an absolute path, or `GRAPHMIND_AVAILABLE: true` with an empty or
non-absolute `REPO_PATH` return `status: 'error', stage: 'args'` before any
agent is dispatched.

## Preconditions

- Spec approved by the user and readable by subagents.

## Result (exit contract)

One structured object; `status` is the discriminator. Consume only this return.

### `status: 'complete'`

| Field          | Meaning                                                                                                                                    |
| :------------- | :----------------------------------------------------------------------------------------------------------------------------------------- |
| `planPath`     | The plan file (`PLAN_PATH`) — contains `## Global Constraints`, `## Verification toolchain` and the `## Machine-readable tasks` JSON block |
| `plannerModel` | The model alias the planner ran on — for the final report                                                                                  |

### `status: 'user_input_required'`

| Field          | Meaning                                                                                                                                                                                       |
| :------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reason`       | `conflict`: the plan checker found spec requirements that cannot all hold (severity `conflict`); no revision round ran. `rounds_exhausted`: blocking findings survived the one revision round |
| `findings`     | `conflict`: every `conflict` and `blocking` finding `{severity, description, options?}` (`options`: 2-3 mutually exclusive resolutions). `rounds_exhausted`: the blocking findings            |
| `planPath`     | The plan as written so far                                                                                                                                                                    |
| `plannerModel` | The model alias the planner ran on                                                                                                                                                            |

Action: decide, then re-run with the same args and `USER_INPUT` = every
decision so far plus the findings that triggered the resume.

### `status: 'error'`

| `stage` | Meaning                                                                                                                                  | Action                                                                          |
| :------ | :--------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------ |
| `args`  | Invocation malformed (missing keys, relative path, graphmind flag without `REPO_PATH`) or `args global is undefined`                     | Fallback for `args global is undefined`; otherwise fix the call                 |
| `Plan`  | Planner null twice or blocked, planner failed during the revision, plan check or recheck returned null, or the planner returned no tasks | Surface `error`; nothing was implemented. Carries `planPath` and `plannerModel` |

## Behavior notes

- Planner model and effort from `SIZE`: `S` → `sonnet`/`medium`, `M` →
  `sonnet`/`high`, `L` → `opus`/`medium`, `XL` → `opus`/`high`; unset or
  unknown → `M`. There is no spec classifier: the size comes from the caller.
- The plan checker runs on the planner's model at effort `medium`: coverage, placeholders,
  consistency, the machine-readable block, conflicts and the verification toolchain (check 6). Severities:
  `blocking` (one planner revision round and a recheck; still blocking after
  it → `user_input_required` with reason `rounds_exhausted`), `conflict` (no
  revision round; returned at once as `user_input_required` with reason
  `conflict`, together with any blocking findings) and `minor` (never returned).
- Plan check 6 verifies the `## Verification toolchain` section (Setup, Test,
  Lint, Format check and Coverage, each an exact check-only command or
  `none`; the Format check carries `<files>` and skips files outside its scope), a test file and a failing-test
  step on every task that adds or changes behavior, the test kind per runtime harness
  (a file with a runtime harness needs more than a shape or pin test), and
  `**Test:** none — <reason>` only on a task without a behavior change or
  when the Test line is `none`. Its violations are `blocking`.
- The plan is written entirely in English regardless of the spec's language.
- With `GRAPHMIND_AVAILABLE: true` the planner prompt tells the planner to
  load and prefer the graphmind tools (`gm_search`, `gm_outline`, `gm_fn`,
  `project` = `REPO_PATH`) and to fall back to Read/Grep. Availability is
  probed once by the plan-task skill, never by this script.
- The planner prompt always carries the jev-api complexity hint (jev-api is a
  declared plugin dependency): a `choice` question whose answer the planner
  accepts only at `probabilities[choice] >= 0.5`
  (measured with `scripts/calibrate.ts`). A missing or refused tool means no answer;
  the planner then judges the complexity itself.
