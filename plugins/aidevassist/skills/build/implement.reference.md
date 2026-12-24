# Implement: baseline, waves, final gate

## Running a gate

A test suite can take longer than a Bash call, so every gate runs in the background. First remove the files of an earlier run with this label, in a foreground call of its own that has ended before the gate starts:

```bash
rm -f <run>/verify-baseline.json <run>/verify-baseline.err <run>/verify-baseline.exit
```

Then start the gate in the background, from the checkout:

```bash
"$HOME/.local/bin/aidevassist" flow verify > <run>/verify-baseline.json 2> <run>/verify-baseline.err <<'JSON'
{"plan":"<run>/plan.md","branch":"<branch>","label":"baseline"}
JSON
echo "$?" > <run>/verify-baseline.exit
```

Wait in the foreground for the `.exit` file, in calls of at most ten minutes, and do not end your turn: in `claude -p` that ends the run. Then read `.exit`, `.err` and the `status` in `.json`. Nobody edits the checkout during a gate. If there is no `.exit` after 60 minutes and no process runs any more, stop and report the gate as not run.

Later gates use the labels `final-1`, `final-2` and so on, a new one each time. They remove the files of their label first as well, and add `"base":"<gate base>"` and, if the planner named a report, `"coverage_report":"<path>"`.

## Gate base

The gate applies the format check and the coverage rule to everything changed since `base`. The gate base is the baseline head for every gate before the base branch is merged into the work branch. From that merge on it is the merged base commit, so that files others changed do not count as changes of this run. `run.md` holds the current value as a full commit id. It is not the diff base.

## Procedure

### 1. Baseline

Run it before the first task. Only `green` goes on; its `head` is the baseline head and the first gate base. `red` or `blocked` stops the run: nothing was implemented, and the base or a toolchain command is wrong.

### 2. Documents

Only when step 1 of the skill gave a `<docs_dir>`; skip this section when the storing is off or its reading was a fallback. It runs after the `green` baseline and before the first task. The gate base stays the baseline head, and every agent and `flow` command goes on with the paths in `<run>`. `<docs>` is `<docs_dir>/<name>`. All commands run at the top of the checkout, without command substitution.

A document that changed after its last review is checked once more before the storing, by `aidevassist:reviewer` in mode `document` with the model for documents, only for a secret, a private address or an absolute path as its role names them. When such a finding is open for any of the three documents, store none of them: a fallback without a clean-up. Do not ask the user again and do not revise the document because of this check.

1. The base name is the slug with `-` in place of every character outside `A-Za-z0-9._-`. `<name>` is the first of `<base>`, `<base>-2`, `<base>-3` and so on for which `ls -d -- <docs_dir>/<candidate>` fails: a file, a directory and a symbolic link, also a dangling one, all count as taken.
2. Directly before step 3 check the three paths:

   ```bash
   git check-ignore -q -- <docs>/design.md; echo "$?"
   git check-ignore -q -- <docs>/spec.md; echo "$?"
   git check-ignore -q -- <docs>/plan.md; echo "$?"
   ```

   All three print `1`. `0` means ignored, `128` a path behind a symbolic link or in a submodule. Anything but three times `1` is a fallback without a clean-up, because nothing was created.
3. `mkdir -p <docs_dir> && mkdir <docs>`. The second `mkdir` has no `-p`, so it fails when `<docs>` exists. A failure is a fallback without a clean-up.
4. Copy the three files by name, never the directory:

   ```bash
   cp "<run>/design.md" "<run>/spec.md" "<run>/plan.md" <docs>/ && git add -- <docs>/design.md <docs>/spec.md <docs>/plan.md
   ```

5. Run the `Format check` command of the plan with these three paths in place of `<files>`; skip this when the line is `none`. If it fails, format the three copies with the formatter of the repository, repeat the `git add` and run the check once more. It must pass then.
6. Make one commit with exactly these three files, its message by the conventions of the repository. Never bypass hooks.
7. `git status --porcelain` prints nothing, else stop and name the files. Write `<docs>` and the full commit id to `run.md`.

Only when step 4, 5 or 6 fails or is refused, clean up. This removes only `<docs>`, which step 3 created:

```bash
git rm -rfq --cached --ignore-unmatch -- <docs>
rm -rf -- <docs>
```

Then `git status --porcelain` prints nothing: that is a fallback, without the note of step 7 in `run.md`. Anything else stops the run. A command that the permission mode refuses counts as failed; never reach the same effect another way.

### 3. Waves

Take the waves in their order. A wave with one task runs in the checkout. A wave with more tasks runs in parallel only when both are true:

- `git rev-parse --path-format=absolute --git-dir` and `git rev-parse --path-format=absolute --git-common-dir` print the same path: the session is not in a linked worktree.
- `git check-ignore -q .claude/worktrees/x` succeeds.

Otherwise its tasks run one after the other in the checkout, in the order of their ids.

### 4. Tasks

Start `aidevassist:implementer` in mode `task` with the plan path, the task id, the evidence file `<run>/test-<task id>.txt` and its place. Before it starts, note the full id of the head as the `START` of the task; for a parallel wave that is the head when the wave starts.

- `direct`, for a single task and for tasks one after the other: also give the work branch as `BRANCH` and your checkout as `ROOT`. These two are the `BRANCH` and `ROOT` of the task.
- `isolated`, for a parallel wave: the Agent call has `isolation: "worktree"`. Also give the name of the work branch, the full id of its head when the wave starts (the same for the whole wave) and the setup commands of the plan. Give no `ROOT`. The `BRANCH` and `ROOT` of the task are the ones it returns. An answer without `BRANCH`, `ROOT` and `COMMIT`, or with the work branch or your checkout in them, counts as `blocked`.

Write `START`, `BRANCH`, `ROOT` and `COMMIT` of each task to `run.md`. Then:

1. `aidevassist:reviewer` in mode `task` gets the plan path, the task id, the evidence file and the `BRANCH`, `ROOT`, `START` and `COMMIT` of the task; for a parallel task that is never your own branch or checkout.
2. Blocking findings go to an implementer in mode `fix`, place `direct`, with the same `BRANCH` and `ROOT` and the evidence file. Start it without `isolation`: it continues in the existing worktree, a new one would lack the commit.
3. After the fix the reviewer checks again in mode `task`, with the same `START` and the new `COMMIT`. There is one such round.

An isolated implementer without any answer may be started once more. It gets a new worktree; the first one is left and named in the report.

A `blocked` task, or a blocking finding after that round, is a hard stop. In a parallel wave let the running siblings finish, but merge nothing of the wave. All branches and worktrees stay and are named in the report.

### 5. Merge of a parallel wave

When all its tasks are approved, merge from your checkout, in the order of the ids. Each entry takes the task id and the `BRANCH` and `ROOT` that its implementer returned:

```bash
"$HOME/.local/bin/aidevassist" flow merge <<'JSON'
{"target":"<work branch>","entries":[{"id":1,"branch":"<BRANCH>","worktree":"<ROOT>"}]}
JSON
```

Only `status` `merged` goes on. `conflict`, `failed` and `blocked` stop the run. A conflict means that the plan missed a dependency; never resolve it here. Report a `cleanup` that is not empty.

### 6. Final gate

Run a gate with the gate base, which is still the baseline head. When it is `red`, start one implementer in mode `fix`, place `direct`, with `failures`, the path in `evidence`, the work branch as `BRANCH` and your checkout as `ROOT`, then run a new gate. Still not `green`, or `blocked`: stop.
