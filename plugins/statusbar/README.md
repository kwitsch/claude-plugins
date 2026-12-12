# statusbar

Keeps Claude Code's status line current while long work runs: the folder, the git branch, the context use and the 5-hour and 7-day quota, refreshed after every turn and at least every 10 seconds, so hour-long workflows that complete no turn still show the current 5-hour quota. With the CodeRabbit CLI installed it also shows how many included CodeRabbit reviews are left. While the smart-compact plugin is installed the context figure is left out, because smart-compact already acts on it.

## What it shows

The line `📂 <folder> | 🌳 ⎇ <branch> | 🗃️ <context>% | 🕔 <5-hour>% | 🗓️ <7-day>%`, with `🐇 <reviews left>` at the right edge. It is always one row. The `🗃️ <context>%` segment is omitted while smart-compact is installed (its `compact` tool is registered).

- Folder: inside a git repository the name of the main checkout's directory, also from a subdirectory and from a linked worktree, so it stays the same when you switch into a worktree; outside git the last part of the session's directory, in red.
- Branch: the checked-out branch (`feature/x` stays whole); a detached HEAD shows the first 7 characters of its commit hash; no branch segment outside git. Prefixed with 🌳 when the session's directory lies in a linked worktree (`git worktree add`); main checkouts and submodules show no 🌳.
- Context: green up to 60 %, yellow up to 80 %, red above; `0%` without colour while Claude Code has no figure yet. Omitted while smart-compact is installed (its `compact` tool is registered); when smart-compact starts later the figure disappears at the next refresh, within about 10 seconds.
- 5-hour quota: green below 80 %, yellow from 80 %, red from 90 %; `0%` without colour while there is no figure.
- 7-day quota: green below 80 %, yellow from 80 %, red from 90 %; `0%` without colour while Claude Code reports none. After `/clear` the line is redrawn at once.
- CodeRabbit: `🐇 N`, the included reviews CodeRabbit still allows (`includedReviews.remaining` of `coderabbit usage --agent`), right-aligned at the edge of the status line; red when it is 0.

Percentages are rounded half to even (60.5 % shows 60 %). A field's colour applies to its text.

## How it works

You keep your own `statusLine` command in your settings; this plugin does not read or change your settings. Once the plugin has computed its first line, it replaces the text your command printed with its own line, so the line appears once. Until then your command's output shows unchanged. Without a `statusLine` entry in your settings the line still shows.

The main checkout is found from the `.git` files: a linked worktree's `.git` file points to its git directory, whose `commondir` file names the main repository.

For the CodeRabbit figure the plugin looks for `coderabbit` in the absolute directories of your `PATH` and in `~/.local/bin` when a session starts. In interactive sessions it runs `coderabbit usage --agent` in the session's directory when the session starts, then after a turn or a usage update, at most once every 60 seconds (4-second timeout), and keeps the answer for the repository (its linked worktrees and subdirectories share it). A refused, timed-out or unstartable run is retried after 5 minutes; a run that exits with an error or prints no readable figure keeps the previous figure and is retried after 60 seconds. Switching into another repository drops the figure and asks again at the next turn.

## Limits

- The branch is read from the `.git` files, not by running git: `GIT_DIR` / `GIT_WORK_TREE` overrides, `core.worktree` and checked-out refs outside `refs/heads/` are not followed.
- A detached HEAD always shows 7 hash characters, even where git would print more to stay unique.
- It only draws where Claude Code has a status line (the terminal); other surfaces are unchanged.
- The CodeRabbit figure is asked for at session start and then only after turns and usage updates: an idle session does not ask again until its next turn; a switch into another repository (or between directories outside git) shows no figure until the next turn.
- No CodeRabbit figure without the `coderabbit` binary, in `claude -p` (no status line there). Only the number of included reviews left is shown; the other fields of the usage output are never shown.
- No options: disable the plugin to get your command's own line back.
