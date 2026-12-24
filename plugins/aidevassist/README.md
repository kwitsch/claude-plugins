# aidevassist

Connects Claude Code to the local `aidevassist` daemon.

## Requirements

- The `aidevassist` binary 0.4.0 or newer at `~/.local/bin/aidevassist`, installed with the install script of [kwitsch/aidevassist](https://github.com/kwitsch/aidevassist).
- Linux with a systemd user manager.

## What it adds

- MCP server `aidevassist` (started as `aidevassist mcp`).
- The skill `/aidevassist:setup`: checks the installation, explains the main configuration keys and changes one on request.
- The skill `/aidevassist:explore <question>`: answers a question about the code with the tool `explore`, reading only the places it returns.
- The skill `/aidevassist:build <task>`: takes a task through design, spec, plan, implementation and review to a pull request and watches its CI. It asks about open design questions and for the acceptance of the design, and it never merges. When the configuration key `build.docs_dir` names a directory relative to the repository root, it also commits copies of `design.md`, `spec.md` and `plan.md` below it; empty, the default, means off. The key needs an `aidevassist` binary newer than 0.4.0.
- The subagent `aidevassist:scout`: answers such a question outside the main conversation, read-only and on a small model, and returns a conclusion with locations.
- Four subagents that only `/aidevassist:build` uses: `aidevassist:designer` writes the design and the spec, `aidevassist:planner` the plan, `aidevassist:implementer` implements one task or fixes findings, and `aidevassist:reviewer` reviews without changing anything.
- A hook for the tool `advise` (a second opinion from a stronger model, off by default): it tells the daemon which session and model ask. The hook runs only for that tool.
- A hint at the start of a session when that binary is missing or older than the plugin needs.
- A hint, once per session, that the tool `explore` answers a search across the repository in one call. Claude gets it with the result of its first broad search (`rg`, `grep -r`, `find`, Grep, Glob) or when an exploring subagent starts. No search is blocked or changed.
- A commit check, off by default; see below.

## Commit check

Switch it on with the plugin option `commitCheck` (`/config`, default off). After each `git commit` by Claude it asks the decision model whether the message describes the diff. Only when the model rejects the message, Claude gets a note with the hash of the commit; the commit itself stays as it is.

- **What is sent:** the commit message (up to 2,000 characters) and the diff, together at most 8,000 characters, to the decision backend configured for the daemon, one decision per commit. Of a longer diff each file gets an equal share; with more than about 15 files only the first ones are sent.
- **Time:** the command waits for the answer, normally about 2 seconds. Reading the commit gives up after 3 seconds, the question after 8; with the decision backend `claude_p` a decision can take longer, and the check is then skipped.
- **Not checked:** commits whose output does not show git's summary line, for example with `git commit -q`, merge commits, and commits in another repository.
- **Failures:** without a daemon, with an older binary or after a timeout the check is skipped with a line in the debug log. The line never contains text of the commit; run `aidevassist cli gate` by hand for the full error.
