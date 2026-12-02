// ─────────────────────────────────────────────────────────────────────────────
// build-task-implement.workflow.js — build-task delivery pipeline, phase 2 of 4
//
//   Load plan tasks → waves → verification gate baseline (setup, tests, lint
//   must be green) → per task: implement, review, at most one fix → per-wave
//   merge (multi-task waves only) → final verification gate (one fix round,
//   recheck) → persist the result file
//
// Reads the plan written by build-task-plan.workflow.js (PLAN_PATH) through one loader
// agent and writes the result to IMPLEMENT_PATH (read later by the pr-author
// of build-task-ship.workflow.js). Wave rules:
//   - A wave with more than one task: every implementer runs in its own
//     worktree (isolation:'worktree') and a SEPARATE merge agent merges the
//     wave into the work branch (git merge --no-ff, task-id order).
//   - A wave with exactly one task: the implementer commits directly on the
//     work branch; no merge step.
//   - A failed task or a wave-merge conflict is a hard stop.
// Worktree isolation branches from the DEFAULT branch (worktree.baseRef), not
// the work branch → every isolated implementer hard-resets to BRANCH_NAME first
// thing (see the implementer prompt).
//
// Exits (every return after the args check carries tasks, waves, minorFindings):
//   'complete' — { status, implementPath, tasks, waves, minorFindings }
//   'error'    — { status, stage: 'args', error }
//              | { status, stage: 'Implement', error, tasks, waves, results, minorFindings }
//              | { status, stage: 'Gate', error, tasks, waves, results, minorFindings, gate? }
//
// Args: { PLAN_PATH, IMPLEMENT_PATH, BRANCH_NAME, SCRATCH_DIR }
//   PLAN_PATH      — absolute path of the plan file (read by loader/implementers)
//   IMPLEMENT_PATH — absolute path of the JSON result file this script writes
//   BRANCH_NAME    — current work branch (`git branch --show-current`)
//   SCRATCH_DIR    — absolute session-scratch directory, trailing slash
//                    included; implementers write test-evidence-<branch slug>-task-<id>.txt
//                    there (overwritten per run) for the per-task reviewer to read back;
//                    the verification gate writes gate-evidence-<branch slug>-<label>.txt.
//
// Invocation contract:
//   - PRIMARY: the plugin workflow `build-task-implement` (by name, namespaced by the plugin, args)
//     with ONE JSON object as args — the script reads it as the global `args`.
//   - FALLBACK (decodeArgs reports "args global is undefined"): prepend
//     EXACTLY ONE line right after the meta block: `const args = { … }`
//     (JSON literal) and submit the text via `script` without the tool-level
//     `args` parameter.
//   - No clock reads, randomness or FS in the script.
//
// Models: implementer/fixer haiku (opus for complex tasks), per-task reviewer
// haiku (sonnet for complex tasks), loader, merger and scribe haiku; the
// verification gate and its fixer sonnet (MODELS.gate).
// ─────────────────────────────────────────────────────────────────────────────

export const meta = {
  name: "build-task-implement",
  description: "Plan file → wave-parallel implementation (worktrees + per-wave merge for multi-task waves, direct commits for single-task waves) → result file",
  phases: [
    { title: "Implement", detail: "Waves; multi-task waves use one worktree per task and a per-wave merge, single-task waves commit directly; review/fix per task" },
    { title: "Gate", detail: "Strict baseline before wave 1 (setup, tests, lint must be green); after the last wave: setup, full tests, lint, format check of the changed files, coverage of the changed source files; one fix round" },
  ],
};

// ── Inputs via the `args` global (decoder with fail-fast guard) ─────────────
function decodeArgs(required, defaults) {
  let a = typeof args === "undefined" ? null : args;
  // The runtime delivers args as a JSON STRING instead of an object depending
  // on the invocation path (observed for named invocation) — parse
  // tolerantly, including double-encoded; only genuinely unusable input
  // fails hard.
  for (let i = 0; typeof a === "string" && i < 2; i++) {
    try {
      a = JSON.parse(a);
    } catch (e) {
      return { __error: "args arrived as a non-JSON string (\"" + a.slice(0, 120) + "\") — pass ONE JSON object with keys: " + required.join(", ") };
    }
  }
  if (typeof a !== "object" || a === null || Array.isArray(a)) {
    const kind = a === null ? (typeof args === "undefined" ? "undefined" : "null") : Array.isArray(a) ? "an array" : typeof a;
    return {
      __error: "args global is "
        + kind
        + " — invoke this as a saved/plugin workflow WITH a JSON object as input, or prepend `const args = {…}` to the script text; the ad-hoc {script, args} tool-call shape does not thread args.",
    };
  }
  const missing = required.filter((k) => a[k] == null || a[k] === "");
  if (missing.length) return { __error: "missing required args: " + missing.join(", ") + " (got keys: " + Object.keys(a).join(", ") + ")" };
  return { ...defaults, ...a };
}
const A = decodeArgs(["PLAN_PATH", "IMPLEMENT_PATH", "BRANCH_NAME", "SCRATCH_DIR"], {});
if (A.__error) return { status: "error", stage: "args", error: A.__error };
const { PLAN_PATH, IMPLEMENT_PATH, BRANCH_NAME, SCRATCH_DIR } = A;
for (const [k, v] of [["PLAN_PATH", PLAN_PATH], ["IMPLEMENT_PATH", IMPLEMENT_PATH], ["SCRATCH_DIR", SCRATCH_DIR]]) {
  if (typeof v !== "string" || !v.startsWith("/")) return { status: "error", stage: "args", error: k + " must be an absolute path" };
}

// Fixed roles; the per-task implementer/reviewer scale with the task's complexity.
// Tool availability is detected once in build-task/SKILL.md and threaded in
// (taskflow/.claude/rules/workflows.md, "Conditional graphmind path"); a hint is appended only when it was found.
const REPO = typeof A.REPO_PATH === "string" ? A.REPO_PATH.trim() : "";
const wantGraphmind = A.GRAPHMIND_AVAILABLE === true || A.GRAPHMIND_AVAILABLE === "true";
const USE_GRAPHMIND = wantGraphmind && REPO.startsWith("/");
if (wantGraphmind && !USE_GRAPHMIND) {
  return { status: "error", stage: "args", error: "GRAPHMIND_AVAILABLE=true requires a non-empty absolute REPO_PATH" };
}
const gmHint = (purpose, project) =>
  USE_GRAPHMIND
    ? `\n\nHint: graphmind indexes this repository. Optionally load its tools with ToolSearch(query: "select:mcp__graphmind__gm_search,mcp__graphmind__gm_outline,mcp__graphmind__gm_fn,mcp__graphmind__gm_deps") and use them ${purpose} rather than broad Grep/Read; pass project: ${project} on every call. Fall back to Read/Grep when a call errors or returns nothing.`
    : "";

const MODELS = {
  loader: "haiku", // copies the task block out of the plan file through a schema
  merger: "haiku", // pure git command sequence, no judgment load
  scribe: "haiku", // writes the result file byte for byte
  gate: "sonnet", // verification gate: judges coverage of changed lines; its fixer writes tests across tasks
};
// Per-task diff review: sonnet only for complex tasks; depth comes from the combined Review phase.
const TASK_REVIEW_MODEL = { trivial: "haiku", standard: "haiku", complex: "sonnet" };
const reviewModel = (t) => TASK_REVIEW_MODEL[t.complexity] || "haiku";
const implModel = (t) => (t.complexity === "complex" ? "opus" : "haiku");

// Role file, read by the dispatched merger itself (never inlined here).

// Prepended to every prompt below: these agents run headless inside a
// Workflow, so any prose between tool calls is wasted tokens no one reads.
const NO_NARRATION = "No narrative text between tool calls — call tools silently and speak only in your final message (the report or structured output). Write that final message in English, whatever the language of the task or its inputs; commit messages are not covered.";

// Appended to the implementer, reviewer, fixer and gate prompts: the worktree-isolation
// guard refuses these Bash shapes, and a refused command fails again on repeat.
const BASH_SHAPE_HINT = "Bash commands: the worktree-isolation guard refuses $(...), ${!var}, git -C and a cd to a computed path before git, and repeating a refused command fails the same way. Run plain commands with literal absolute paths; put a multi-step script into a file in " + SCRATCH_DIR + " with the Write tool and run it with one plain command.";

// ── Schemas ──────────────────────────────────────────────────────────────────
const TASK_ITEM = {
  type: "object",
  required: ["id", "title", "files", "consumes", "produces", "complexity"],
  properties: {
    id: { type: "number" },
    title: { type: "string" },
    files: { type: "array", items: { type: "string" } },
    consumes: { type: "array", items: { type: "string" } },
    produces: { type: "array", items: { type: "string" } },
    complexity: { enum: ["trivial", "standard", "complex"], description: "copied verbatim from the plan task; selects the implementing model" },
  },
};
const PLAN_STATE = {
  type: "object",
  required: ["constraints", "tasks", "taskHeadings"],
  properties: {
    constraints: { type: "string", description: "the plan's ## Global Constraints, verbatim" },
    tasks: { type: "array", items: TASK_ITEM },
    taskHeadings: { type: "number", description: "output of grep -c '^### Task ' on the plan file" },
  },
};
const IMPL_RESULT = {
  type: "object",
  required: ["status", "commitHash", "branch", "worktreePath", "testEvidencePath", "deviations"],
  properties: {
    status: { enum: ["done", "blocked"] },
    commitHash: { type: "string" },
    branch: { type: "string" }, // self-reported from its own worktree
    worktreePath: { type: "string" }, // ditto — never derived from tool side-channels
    testEvidencePath: { type: "string" },
    deviations: { type: "string" },
  },
};
const VERDICT = {
  type: "object",
  required: ["approved", "findings"],
  properties: {
    approved: { type: "boolean" },
    findings: {
      type: "array",
      items: {
        type: "object",
        required: ["severity", "description", "file"],
        properties: {
          severity: { enum: ["critical", "important", "minor"] },
          description: { type: "string" },
          file: { type: "string" },
        },
      },
    },
  },
};
const MERGE_RESULT = {
  type: "object",
  required: ["results", "worktreeRoot"],
  properties: {
    worktreeRoot: { type: "string" }, // self-reported `git rev-parse --show-toplevel` — a wrong cwd surfaces loudly, not silently
    results: {
      type: "array",
      items: {
        type: "object",
        required: ["id", "status"],
        properties: {
          id: {},
          status: { enum: ["merged", "conflict"] },
          detail: { type: "string" },
        },
      },
    },
  },
};
const GATE_RESULT = {
  type: "object",
  required: ["status", "head", "worktreeRoot", "evidencePath", "checks", "failures"],
  properties: {
    status: { enum: ["green", "red", "blocked"] },
    head: { type: "string" }, // `git rev-parse HEAD` output, self-reported
    worktreeRoot: { type: "string" }, // `git rev-parse --show-toplevel` output
    evidencePath: { type: "string" },
    detail: { type: "string" }, // reason for blocked; tree-cleanup notes
    checks: {
      type: "array",
      items: {
        type: "object",
        required: ["name", "command", "result"],
        properties: {
          name: { enum: ["setup", "test", "lint", "format", "coverage"] },
          command: { type: "string" },
          exitCode: { type: "integer" },
          result: { enum: ["pass", "fail", "skipped"] },
        },
      },
    },
    failures: {
      type: "array",
      items: {
        type: "object",
        required: ["check", "description", "file"],
        properties: {
          check: { enum: ["setup", "test", "lint", "format", "coverage"] },
          description: { type: "string" }, // failing test name, "<rule>: <message>" at <line>, "not formatted", "<uncovered line ranges>", or the missing test kind
          file: { type: "string" },
        },
      },
    },
  },
};
const WRITE_RESULT = {
  type: "object",
  required: ["status"],
  properties: { status: { enum: ["written", "blocked"] }, detail: { type: "string" }, bytes: { type: "integer" } },
};

// ═════════════════════════════════════════════════════════════════════════════
// IMPLEMENT  (waves; worktree + merger only for multi-task waves)
// ═════════════════════════════════════════════════════════════════════════════
phase("Implement");

// ── Load the plan's constraints and task list (the script has no FS access) ──
const loadPlanPrompt = `${NO_NARRATION}

You are a read-only plan loader. Read the plan file at ${PLAN_PATH} and return
structured output only:
- constraints: the '## Global Constraints' section verbatim (the text under
  that heading, up to the next '## ' heading).
- tasks: the JSON array in the fenced block under the '## Machine-readable
  tasks' heading, verbatim — every object, every field, no edits, no reordering.
- taskHeadings: the number printed by \`grep -c '^### Task ' "${PLAN_PATH}"\`
  (run it with Bash).
Change nothing on disk.`;
// A mis-copied block is caught structurally: non-empty, numeric unique ids, and
// as many entries as the plan has '### Task ' headings.
const validPlan = (p) =>
  !!p
  && typeof p.constraints === "string"
  && Array.isArray(p.tasks)
  && p.tasks.length > 0
  && p.tasks.every((t) => t && typeof t.id === "number")
  && new Set(p.tasks.map((t) => t.id)).size === p.tasks.length
  && p.tasks.length === p.taskHeadings;
const loadOpts = { label: "load-plan", phase: "Implement", schema: PLAN_STATE, model: MODELS.loader };
let loaded = await agent(loadPlanPrompt, loadOpts);
if (!validPlan(loaded)) loaded = await agent(loadPlanPrompt, { ...loadOpts, label: "load-plan:retry" });
if (!validPlan(loaded)) {
  return { status: "error", stage: "Implement", error: "could not load the plan tasks from PLAN_PATH", tasks: [], waves: [], results: [], minorFindings: [] };
}
const tasks = loaded.tasks;
const constraints = loaded.constraints;
log("Plan loaded: " + tasks.length + " task(s) — " + tasks.map((t) => t.id + ":" + (t.complexity || "standard")).join(", "));

// Deterministic wave assignment — identical algorithm to the skill: file
// overlap ∪ consumes→produces ∪ conservative fallback for empty/unresolvable
// entries (serialize, never guess independence).
function normalizeFile(entry) {
  return entry.replace(/\s*\([^)]*\)\s*$/, "").trim();
}
function computeWaves(tasksIn) {
  const sorted = [...tasksIn].sort((a, b) => Number(a.id) - Number(b.id));
  const waveOf = {};
  const filesOf = {};
  const producesOf = {};
  const waves = [];
  for (const t of sorted) {
    filesOf[t.id] = new Set((t.files || []).map(normalizeFile));
    producesOf[t.id] = new Set(t.produces || []);
  }
  for (const t of sorted) {
    const consumes = new Set(t.consumes || []);
    let ambiguous = !t.files || !t.files.length || t.consumes == null || t.produces == null;
    const deps = new Set();
    for (const other of sorted) {
      if (Number(other.id) >= Number(t.id)) continue; // backward-only invariant
      let edge = false;
      for (const f of filesOf[other.id]) if (filesOf[t.id].has(f)) edge = true;
      for (const c of consumes) if (producesOf[other.id].has(c)) edge = true;
      if (edge) deps.add(other.id);
    }
    for (const c of consumes) {
      const matched = sorted.some((o) => Number(o.id) < Number(t.id) && producesOf[o.id].has(c));
      if (!matched) ambiguous = true;
    }
    if (ambiguous) { for (const other of sorted) if (Number(other.id) < Number(t.id)) deps.add(other.id); }
    let w = 1;
    for (const d of deps) w = Math.max(w, waveOf[d] + 1);
    waveOf[t.id] = w;
    waves[w - 1] = waves[w - 1] || [];
    waves[w - 1].push(t.id);
  }
  return waves;
}
const waves = computeWaves(tasks);
log("Wave plan: " + waves.map((w, i) => i + 1 + ":[" + w.join(",") + "]").join(" "));

// Per-task test-evidence file: the branch slug in the name because SCRATCH_DIR is shared by every
// build-task run of the session, t.id so parallel-wave tasks never collide (runTask runs concurrently
// via parallel()). Sanitize only the interpolated parts — never the whole path, which would mangle
// SCRATCH_DIR's separators.
if (typeof BRANCH_NAME !== "string") return { status: "error", stage: "args", error: "BRANCH_NAME must be a string" };
const BRANCH_SLUG = BRANCH_NAME.replace(/[^A-Za-z0-9._-]/g, "_");
const tevPathFor = (t) => SCRATCH_DIR + "test-evidence-" + BRANCH_SLUG + "-task-" + String(t.id).replace(/[^A-Za-z0-9._-]/g, "_") + ".txt";
// Gate evidence per run label (baseline, final, recheck); same tee convention as tevPathFor.
const gateEvidencePath = (label) => SCRATCH_DIR + "gate-evidence-" + BRANCH_SLUG + "-" + label + ".txt";
const GM_IMPL = (purpose) => gmHint(purpose, "<absolute path of your current checkout: `git rev-parse --show-toplevel`>");
const implementerPrompt = (t, isolated) =>
  `${NO_NARRATION}${GM_IMPL("to find the callers, signatures and related code of what you change")}

You are the implementer for exactly one plan
task, ${
    isolated
      ? `running in your own isolated git worktree.
FIRST, before anything else: run \`git reset --hard ${BRANCH_NAME}\`. Your
worktree was branched from the repo's default branch, not ${BRANCH_NAME} —
skipping this means working from a stale base missing every earlier wave's
merged work.`
      : `working directly on branch ${BRANCH_NAME} in the current checkout (single-task wave: no worktree, no merge step).
FIRST, before anything else: run \`git branch --show-current\` and \`git status --porcelain\`; if the branch is not ${BRANCH_NAME} or the status output is non-empty, change nothing and return status blocked with the reason in deviations. Never run \`git reset\`, \`git stash\`, \`git checkout\`/\`git switch\`, or create a branch or worktree. Commit onto ${BRANCH_NAME} and leave the working tree clean (\`git status --porcelain\` empty) before returning.`
  }
Plan file: ${PLAN_PATH} — Read it; execute ONLY task ${t.id} (${t.title}).
Global constraints (binding): ${constraints}
Work test-first: write the task's failing test, watch it fail, implement
minimally, watch it pass, run the task's verification commands. Commit the task
as ONE commit following the repo's commit conventions (no co-author trailers,
no generated-with footers). Touch nothing outside the task's scope.
Write every test/verification command you run and its full output to the
absolute file ${tevPathFor(t)} via Bash redirection: the first command overwrites it
(\`{ echo "\$ <cmd>"; <cmd>; } 2>&1 | tee "<path>"\`, which drops any earlier run's content), every later command appends (\`... | tee -a "<path>"\`); never write it with the Write tool.
${BASH_SHAPE_HINT}
Before returning, run \`git branch --show-current\`,
\`git rev-parse --show-toplevel\`, and \`git rev-parse HEAD\` and report their
exact output, set testEvidencePath to that same absolute path, and report any
deviation from the plan inline in deviations. Return through the structured
output schema.`;

const reviewerPrompt = (t, implReport, isolated) =>
  `${NO_NARRATION}${GM_IMPL("to check callers and signatures of what the task touched")}

You are a read-only reviewer for one
plan task. Plan file: ${PLAN_PATH} — Read it; review ONLY task ${t.id}
(${t.title}).
Implementer report: ${implReport}
The commit lives on the branch named in the report — read it with
\`git show <branch>\` / \`git log <branch>\` (refs are shared across worktrees;
no checkout needed).${
    isolated
      ? ""
      : `
This task ran directly on the work branch: reject unless the report's branch is
exactly ${BRANCH_NAME}, the task's commit is on it (\`git log ${BRANCH_NAME}\`), and
\`git status --porcelain\` is empty.`
  }
Check spec/plan compliance against the task text and these
global constraints, then correctness: ${constraints}
The test evidence is in the file named by testEvidencePath in the report — use
the Read tool on it if you need it; do not re-run the tests the implementer
already ran.
${BASH_SHAPE_HINT}
Return your verdict through the structured output schema.`;

const fixerPrompt = (t, findings, worktreePath, branch) =>
  `${NO_NARRATION}${GM_IMPL("to find the code the findings point at and its callers")}

You are the fixer
for one reviewed plan task. You are on branch ${branch} at ${worktreePath} — run
your commands there; do not create a new worktree or branch, and do not switch
branches. A
standalone \`cd\` does NOT persist to your next Bash call — chain
\`cd "${worktreePath}" && ...\` into every single command, or every command
after the first silently runs in your default checkout.
Plan file: ${PLAN_PATH}, task ${t.id} (${t.title}).
Apply exactly these findings — nothing else — then commit (repo conventions,
no co-author trailers): ${JSON.stringify(findings)}
Never delete, skip or weaken a test, and never relax a lint, format or coverage setting, to make a check pass.
${BASH_SHAPE_HINT}
Return: STATUS: done|blocked, commit hash, what changed.`;

const mergerPrompt = (approved) =>
  `Merge target branch: ${BRANCH_NAME}
Approved task branches — merge in exactly this order, one at a time:
${JSON.stringify(approved)}
(each entry is {id, branch, worktreePath}). Procedure, cleanup order, conflict
protocol, and toplevel self-report per your role definition.
Return through the structured output schema — one entry per task attempted.`;

// Verification gate. baseline === null selects baseline mode (setup, test and lint on the untouched branch; format
// check skipped). Otherwise final mode against the baseline result: changed-files format check plus coverage.
// baseline.head is read only inside the final-mode branch, which is built only when baseline is set.
const gatePrompt = (label, baseline) =>
  `${NO_NARRATION}

You are the verification gate for branch ${BRANCH_NAME}. Change no source file and commit nothing.
1. Branch check. Run \`git branch --show-current\`; any output other than ${BRANCH_NAME} → return status blocked with the reason in detail. Report the output of \`git rev-parse HEAD\` as head and the output of \`git rev-parse --show-toplevel\` as worktreeRoot. Also run \`git status --porcelain\`; any output means uncommitted changes (step 7 restores files on the assumption that the tree started clean), so return status blocked with the paths in detail.
2. Read the toolchain. Read the '## Verification toolchain' section of ${PLAN_PATH}. If the section or any of its five lines (Setup, Test, Lint, Format check, Coverage) is missing, return status blocked with the reason in detail.
3. Run the checks from the checkout root, each exactly as written apart from the <files> substitution, running only the text inside the backticks (the note after the closing backtick is never run; Setup may hold several backticked commands, run in order): Setup first unless it is none, then Test, Lint and Format check.
- Evidence: write each command and its full output to ${gateEvidencePath(label)} via tee. The first command overwrites the file (\`{ echo "\$ <cmd>"; <cmd>; echo "exit=\$?"; } 2>&1 | tee "<path>"\`), every later command appends (\`... | tee -a "<path>"\`); never write it with the Write tool.
- Exit codes: read each one from its exit=<n> line, or put the command into a script file in ${SCRATCH_DIR} (written with the Write tool) that prints exit=<n>.
- Run every check command with the Bash tool's maximum timeout. A command that is killed by the timeout prints no exit=<n> line: record it as a fail with 'timed out' in its description.
- A Setup, Test, Lint or Format check line that is none becomes a check with result skipped.
- A Setup failure is a setup check with result fail; record every later check as skipped.
- The format check scope follows step 4.
4. Mode.${
    baseline
      ? ` Final mode; the diff base is ${baseline.head}.
- Format check: replace <files> with the literal paths that \`git diff -z --name-only --diff-filter=d ${baseline.head} HEAD\` prints (NUL-delimited, so unusual paths are not C-quoted; pass each path as one literal argument; all changed, non-deleted files); the Format check command itself skips files outside its scope. An empty list makes the format check skipped. Put a long command into a script file in ${SCRATCH_DIR} (Write tool). A Format check command without <files> runs as written.
- Coverage check, after the format check. Scope: start from \`git diff -z --name-only --diff-filter=d ${baseline.head} HEAD\` and keep only files that define behavior: code, and prompt assets a host executes (for example src/** modules; in a Claude Code plugin also workflow scripts and agent or skill assets). Exclude tests, docs (README, CLAUDE.md, wiki, .claude/rules), config, lockfiles, generated output, and the files of a plan task that carries a **Test:** none — <reason> line and has no behavior change. A **Test:** none line never drops from the scope the files of a task that adds or changes behavior in a repo with a test framework; those files stay in scope and are judged by the coverage rule. When the Test line is none, record the coverage check as skipped. When only the Coverage line is none, the coverage check still applies, judged by the rule below without the Coverage command.
Coverage rule. A file in the coverage scope counts as covered only through test lines added or changed on the branch that target this file. Read them with git diff ${baseline.head} HEAD -- <test file> for each test file in the diff. A test file whose added or changed lines only touch assertions on other files covers nothing here.
- A file with a runtime harness is code a test can import or run: a src/ module, a CLI, a hook, a built entry. It is covered when the added or changed test lines call code the test imports from this file, or run it through its public entry (its CLI, its hook or the built output). When the Coverage line is not none, run the Coverage command too: at least 80% of the file's added or changed executable lines (git diff -U0 ${baseline.head} HEAD -- <file>) must be covered. A test that only reads the file as text and asserts on strings in it (a shape or pin test) never covers a file with a runtime harness.
- A file without a runtime harness is a script that only an external host runs (such as a *.workflow.js that only the Workflow tool runs) or a prompt asset (an agent or skill markdown file). It is covered when the added or changed test lines import it, run it, or read it and assert on its content or path (a shape or pin test). The Coverage command's report does not apply to it.
Each in-scope file that is not covered is one coverage failure; its description names the uncovered line ranges or the missing test kind.
The Coverage command's output goes to the evidence file like every other command's.`
      : ` Baseline mode: record the format check as skipped (no file changed yet) and run no coverage check.`
  }
5. Report failures: each failing check adds one failures entry (check, description, file) per failing test, lint finding, unformatted file, uncovered file or setup error.
6. Status: green only when every check that applies ran with result pass and failures is empty; otherwise red. A check does not apply when its line is none (for the coverage check: when the Test line is none), or when it is the format check in baseline mode or with an empty file list; in final mode the coverage check otherwise applies.
7. Leave the tree as found: run \`git status --porcelain\`; restore every tracked file a command modified (the tree was clean at the start, so any change is a command's) with \`git restore -- <path>\` and name it in detail. When the command that modified it was not Setup (Setup may normalize a lockfile or regenerate a file), also add a failures entry (check: that command's check name, description: 'modified a tracked file', file: the path), so the status is red. Never delete untracked, non-ignored files a command created: move each one into ${SCRATCH_DIR} (keep its relative path, create the directories) and name it in detail; this does not change the status.
8. Return through the structured output schema, with evidencePath set to ${gateEvidencePath(label)}.
${BASH_SHAPE_HINT}`;

// Dedicated fixer for the gate's failures (not a per-task fixer): fix the failing checks, add missing tests, commit.
const gateFixerPrompt = (failures) =>
  `${NO_NARRATION}

You are the verification gate fixer for branch ${BRANCH_NAME}. Work in the current checkout; verify with \`git branch --show-current\` that it is ${BRANCH_NAME}.
Plan file: ${PLAN_PATH} (its '## Verification toolchain' section names the checks).
Fix exactly these gate failures — nothing else: ${JSON.stringify(failures)}
- A failing test, lint or format finding: fix the code.
- A coverage failure: add the missing test, of the kind its description names, for the listed file.
Never delete, skip or weaken a test, and never relax a lint, format or coverage setting, to make a check pass.
Commit when done (repo conventions, no co-author trailers); leave no uncommitted change.
${BASH_SHAPE_HINT}
Return: STATUS: done|blocked, commit hash, what changed.`;

// One gate run: dispatch plus one retry on null. Every run reports under the Gate phase.
async function runGate(label, baseline) {
  const opts = { label: "gate:" + label, phase: "Gate", schema: GATE_RESULT, model: MODELS.gate };
  let g = await agent(gatePrompt(label, baseline), opts);
  if (g === null) g = await agent(gatePrompt(label, baseline), { ...opts, label: opts.label + ":retry" });
  return g;
}
// The gate's failures as "check file: description" items, or its detail when it reported none.
const gateSummary = (g) => (g.failures && g.failures.length ? g.failures.map((f) => f.check + " " + f.file + ": " + f.description).join("; ") : g.detail || "no failures reported");

// Per-task loop: implement (isolated only in multi-task waves) → review → at most one fix → re-review.
async function runTask(t, isolated) {
  const model = implModel(t);
  const implOpts = { label: "task:" + t.id + ":" + model, phase: "Implement", ...(isolated ? { isolation: "worktree" } : {}), schema: IMPL_RESULT, model };
  let impl = await agent(implementerPrompt(t, isolated), implOpts);
  if (impl === null) impl = await agent(implementerPrompt(t, isolated), { ...implOpts, label: implOpts.label + ":retry" });
  if (impl === null) return { id: t.id, status: "failed", reason: "implementer returned null twice" };
  if (impl.status === "blocked") {
    return { id: t.id, status: "failed", reason: "implementer blocked: " + impl.deviations, branch: impl.branch, worktreePath: impl.worktreePath };
  }
  const implReport = JSON.stringify(impl);
  const revOpts = { label: "review:" + t.id, phase: "Implement", schema: VERDICT, model: reviewModel(t) };
  let review = await agent(reviewerPrompt(t, implReport, isolated), revOpts);
  if (review === null) review = await agent(reviewerPrompt(t, implReport, isolated), { ...revOpts, label: "review:" + t.id + ":retry" });
  if (review && !review.approved) {
    const blocking = review.findings.filter((f) => f.severity !== "minor");
    if (blocking.length) {
      const fix = await agent(fixerPrompt(t, blocking, impl.worktreePath, impl.branch), { label: "fix:" + t.id, phase: "Implement", model });
      const reReport = "Post-fix re-review. Branch: "
        + impl.branch
        + " — the fix commit is the LATEST commit on that branch (run `git log "
        + impl.branch
        + " -1`); diff that too, not only the original commit. "
        + "Original report: "
        + implReport
        + ". Fix report: "
        + fix;
      const reOpts = { ...revOpts, label: "re-review:" + t.id };
      review = await agent(reviewerPrompt(t, reReport, isolated), reOpts);
      if (review === null) review = await agent(reviewerPrompt(t, reReport, isolated), { ...reOpts, label: reOpts.label + ":retry" });
    }
  }
  const blockingLeft = !review || (!review.approved && review.findings.some((f) => f.severity !== "minor"));
  if (blockingLeft) return { id: t.id, status: "failed", review, branch: impl.branch, worktreePath: impl.worktreePath };
  return {
    id: t.id,
    status: "done",
    branch: impl.branch,
    worktreePath: impl.worktreePath,
    minor: (review.findings || []).filter((f) => f.severity === "minor"),
  };
}

const results = [];
const minorLedger = [];
let implementFailed = false;

// Strict baseline: the untouched branch must pass setup, tests and lint before any task runs; no failure is allow-listed.
const baseline = await runGate("baseline", null);
const gateOk = (g) => g && g.status === "green" && g.failures.length === 0 && !g.checks.some((c) => c.result === "fail");
if (!gateOk(baseline) || !/^[0-9a-f]{40}$/.test(baseline.head)) {
  return { status: "error", stage: "Gate", error: "verification gate baseline " + (baseline ? baseline.status + ": " + gateSummary(baseline) : "returned null twice") + " — the base is not green, or a toolchain command of the plan is wrong (check the evidence file); nothing was implemented", tasks: tasks.map((t) => ({ id: t.id, title: t.title, complexity: t.complexity, model: implModel(t), status: "pending" })), waves, results, minorFindings: minorLedger };
}
log("Gate baseline green at " + baseline.head);

for (let i = 0; i < waves.length; i++) {
  const waveIds = waves[i];
  const waveTasks = waveIds.map((id) => tasks.find((t) => Number(t.id) === Number(id)));
  const isolated = waveTasks.length > 1;
  log(
    "Wave "
      + (i + 1)
      + "/"
      + waves.length
      + ": dispatching "
      + waveTasks.length
      + " task(s) "
      + (isolated ? "in isolated worktrees" : "directly on " + BRANCH_NAME)
      + " (ids "
      + waveIds.join(", ")
      + "; models "
      + waveTasks.map((t) => implModel(t)).join(", ")
      + ")",
  );

  // Isolated + parallel() only when >1 (barrier, thunks — never started promises); a single task commits directly on BRANCH_NAME.
  const waveResults = isolated ? await parallel(waveTasks.map((t) => () => runTask(t, true))) : [await runTask(waveTasks[0], false)];
  results.push(...waveResults);

  // Merge-back only for multi-task waves, through the separate merge agent; a single-task wave already committed on BRANCH_NAME.
  const approved = waveResults.filter((r) => r && r.status === "done").map((r) => ({ id: r.id, branch: r.branch, worktreePath: r.worktreePath }));
  for (const r of waveResults) if (r && r.minor && r.minor.length) minorLedger.push({ id: r.id, minor: r.minor });

  if (isolated && approved.length) {
    const mOpts = { label: "merge:wave" + (i + 1), phase: "Implement", schema: MERGE_RESULT, model: MODELS.merger, agentType: "taskflow:worktree-merger" };
    let merge = await agent(mergerPrompt(approved), mOpts);
    if (merge === null) merge = await agent(mergerPrompt(approved), { ...mOpts, label: mOpts.label + ":retry" });
    if (merge === null) {
      results.push({ id: "merge:wave" + (i + 1), status: "failed", reason: "merger returned null twice" });
      implementFailed = true;
    } else {
      log("Wave " + (i + 1) + " merge ran in: " + merge.worktreeRoot);
      const conflicts = (merge.results || []).filter((r) => r.status === "conflict");
      if (conflicts.length) {
        // Hard stop: a conflict means the wave analysis missed a real
        // dependency — never resolve it, never continue.
        results.push({ id: "merge:wave" + (i + 1), status: "failed", reason: JSON.stringify(conflicts) });
        implementFailed = true;
      }
    }
  }
  // Partial wave: approved siblings were already merged above; stop after that.
  if (implementFailed || waveResults.some((r) => !r || r.status === "failed")) {
    implementFailed = true;
    break;
  }
}

// Per-task view for the skill's report and the result file; a task that never
// started (pipeline stopped in an earlier wave) stays 'pending'.
const statusOf = (id) => {
  const r = results.find((x) => x && Number(x.id) === Number(id));
  return r ? r.status : "pending";
};
const taskList = tasks.map((t) => ({ id: t.id, title: t.title, complexity: t.complexity, model: implModel(t), status: statusOf(t.id) }));

if (implementFailed) {
  return { status: "error", stage: "Implement", error: "task failure or wave-merge conflict — pipeline stopped before Review; do not open a PR on a half-implemented plan", tasks: taskList, waves, results, minorFindings: minorLedger };
}

// ── Final verification gate (merged branch, before Review): one fix round, then a recheck ──
phase("Gate");
let gate = await runGate("final", baseline);
let fixRan = false;
// A "green" result that still lists failures or failed checks is inconsistent: handle it like red.
if (gate && gate.status !== "blocked" && !gateOk(gate)) {
  fixRan = true;
  const fix = await agent(gateFixerPrompt(gate.failures.length ? gate.failures : gate.checks.filter((c) => c.result === "fail")), { label: "fix:gate", phase: "Gate", model: MODELS.gate });
  log("Gate fix round: " + fix);
  // A blocked fixer may have left changes uncommitted; a recheck on that dirty tree could pass at a HEAD that still fails.
  if (/STATUS:\s*blocked/i.test(String(fix))) gate = { ...gate, status: "blocked" };
  else gate = await runGate("recheck", baseline);
}
if (!gateOk(gate)) {
  return { status: "error", stage: "Gate", error: "verification gate " + (gate ? gate.status : "returned null twice") + (fixRan ? " after one fix round" : " (no fix round ran)") + ": " + (gate ? gateSummary(gate) : "no result") + " — all tasks are committed on " + BRANCH_NAME + "; pipeline stopped before Review", tasks: taskList, waves, results, minorFindings: minorLedger, gate };
}
log("Gate green at " + gate.head);

// ── Persist the result (read later by the pr-author of the ship script) ─────
// The scribe writes with the Write tool (one retry, same method: the
// worktree-isolation guard checks Bash command text, not Write). Its size comes
// from mcp__taskflow__check-file (a tool answer is final; `wc -c` only when the
// tool has no schema or the call fails) and must equal the expected UTF-8 byte
// count or one more (a trailing newline): a truncated JSON file would break the
// pr-author's read, so no other tolerance.
async function persist(path, obj) {
  const text = JSON.stringify(obj, null, 2);
  const expectedBytes = encodeURIComponent(text).replace(/%[0-9A-F]{2}/g, "x").length;
  const prompt = `${NO_NARRATION}\n\nWrite the text between the BEGIN/END markers below to ${path} (create/overwrite), byte for byte — no edits, no summary, markers excluded — with the Write tool (absolute path; if the file already exists, Read it first, Write refuses to overwrite an unread file). Then load the tool with ToolSearch(query: "select:mcp__taskflow__check-file") and call mcp__taskflow__check-file with path = ${path}; return structured output: status "written" plus bytes = its bytes, exactly as answered (also when exists is false or the number looks wrong; never re-check an answer). Only if ToolSearch returns no schema for the tool or the call is denied or errors, run \`wc -c < "${path}"\` as a separate command and return that number as bytes. Return "blocked" + detail if the write failed.\n<<<BEGIN>>>\n${text}\n<<<END>>>`;
  const isIntact = (w) => w && w.status === "written" && (w.bytes === expectedBytes || w.bytes === expectedBytes + 1);
  const opts = { label: "persist", phase: "Implement", schema: WRITE_RESULT, model: MODELS.scribe };
  let written = await agent(prompt, opts);
  if (!isIntact(written)) written = await agent(prompt, { ...opts, label: "persist:retry" });
  return !!isIntact(written);
}

const persisted = await persist(IMPLEMENT_PATH, { branch: BRANCH_NAME, plan: PLAN_PATH, tasks: taskList, waves, taskResults: results, minorFindings: minorLedger, gate: { status: gate.status, head: gate.head, checks: gate.checks, evidencePath: gate.evidencePath } });
if (!persisted) {
  return { status: "error", stage: "Implement", error: "could not write IMPLEMENT_PATH — all tasks are committed on " + BRANCH_NAME, tasks: taskList, waves, results, minorFindings: minorLedger };
}
log("Exit: implement result written to " + IMPLEMENT_PATH);
return { status: "complete", implementPath: IMPLEMENT_PATH, tasks: taskList, waves, minorFindings: minorLedger };
