# statusbar

Keeps Claude Code's status line current while long work runs: the folder, the git branch, the context use and the 5-hour and 7-day quota, refreshed after every turn and at least every 10 seconds, so hour-long workflows that complete no turn still show the current 5-hour quota. It also hides Claude Code's permission-mode and "esc to interrupt" hint line. With the CodeRabbit CLI installed it also shows how many included CodeRabbit reviews are left.

## What it shows

Each field sits in its own rounded outlined box: `📂 <folder>`, `🌳 ⎇ <branch>`, `🗃️ <context>%`, `🕔 <5-hour>%` and `🗓️ <7-day>%`, with a `🐇 <reviews left>` box at the right edge. Where the boxes do not fit, the plain line `📂 <folder> | 🌳 ⎇ <branch> | 🗃️ <context>% | 🕔 <5-hour>% | 🗓️ <7-day>%` shows instead, with `🐇 <reviews left>` at the right edge.

- Folder: inside a git repository the name of the main checkout's directory, also from a subdirectory and from a linked worktree, so it stays the same when you switch into a worktree; outside git the last part of the session's directory, in red.
- Branch: the checked-out branch (`feature/x` stays whole); a detached HEAD shows the first 7 characters of its commit hash; no branch segment outside git. Prefixed with 🌳 when the session's directory lies in a linked worktree (`git worktree add`); main checkouts and submodules show no 🌳.
- Context: green up to 60 %, yellow up to 80 %, red above; `0%` without colour while Claude Code has no figure yet.
- 5-hour quota: green below 80 %, yellow from 80 %, red from 90 %; `0%` without colour while there is no figure.
- 7-day quota: green below 80 %, yellow from 80 %, red from 90 %; `0%` without colour while Claude Code reports none. After `/clear` the line is redrawn at once.
- CodeRabbit: `🐇 N`, the included reviews CodeRabbit still allows (`includedReviews.remaining` of `coderabbit usage --agent`), right-aligned at the edge of the status line; red when it is 0.

Percentages are rounded half to even (60.5 % shows 60 %). A field's colour applies to both its text and its box border.

## What it hides

The dim hint line Claude Code draws under the prompt (the permission mode such as `auto mode on (shift+tab to cycle)`, `esc to interrupt`, `? for shortcuts` and the pills beside them, e.g. the PR number) is not drawn once the plugin has answered; it can show briefly at session start until the plugin's first answer arrives. Shift+tab still cycles the permission mode, but the active mode is no longer shown there.

## How it works

You keep your own `statusLine` command in your settings; this plugin does not read or change your settings. Once the plugin has computed its first line, it replaces the text your command printed with its own line, so the line appears once. Until then your command's output shows unchanged. Without a `statusLine` entry in your settings the line still shows.

The boxes take 3 rows instead of 1 and need a line wide enough for all of them in one row. When Claude Code has fewer than 3 rows to spare for the status line, or the line is too narrow, the plugin draws the plain one-row line instead. The boxed row is the plugin's own: it replaces whatever the rest of the StatusLine hook chain would draw.

The main checkout is found from the `.git` files: a linked worktree's `.git` file points to its git directory, whose `commondir` file names the main repository.

For the CodeRabbit figure the plugin looks for `coderabbit` in the absolute directories of your `PATH` and in `~/.local/bin` when a session starts. In interactive sessions it runs `coderabbit usage --agent` in the session's directory when the session starts, then after a turn or a usage update, at most once every 60 seconds (4-second timeout), and keeps the answer for the repository (its linked worktrees and subdirectories share it). A refused, timed-out or unstartable run is retried after 5 minutes; a run that exits with an error or prints no readable figure keeps the previous figure and is retried after 60 seconds. Switching into another repository drops the figure and asks again at the next turn.

## Limits

- The branch is read from the `.git` files, not by running git: `GIT_DIR` / `GIT_WORK_TREE` overrides, `core.worktree` and checked-out refs outside `refs/heads/` are not followed.
- A detached HEAD always shows 7 hash characters, even where git would print more to stay unique.
- It only draws where Claude Code has a status line (the terminal); other surfaces are unchanged.
- A short view (fewer than 3 rows to spare, e.g. fullscreen with a task list) or a narrow terminal gets the plain line instead of the boxes. Wide characters (CJK, emoji) count double in the width check, so a long CJK folder or branch name switches to the plain line sooner.
- The CodeRabbit figure is asked for at session start and then only after turns and usage updates: an idle session does not ask again until its next turn; a switch into another repository (or between directories outside git) shows no figure until the next turn.
- No CodeRabbit figure without the `coderabbit` binary, in `claude -p` (no status line there). Only the number of included reviews left is shown; the other fields of the usage output are never shown.
- Claude Code's notification-bar warnings, e.g. "Couldn't install your organization's plugin marketplace", cannot be hidden by a plugin: fix the marketplace configuration or see `/plugin`.
- No options: disable the plugin to get your command's own line and the hint line back.
