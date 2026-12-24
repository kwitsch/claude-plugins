---
name: setup
description: Check the aidevassist installation, explain its main configuration keys and change them on request. Use it when the user wants to set up, check, repair or configure aidevassist, when its tools fail or its daemon is unreachable, or to switch the tool advise on or off.
argument-hint: "[<key> <value>]"
---

Request: $ARGUMENTS

Without a request, check and report only. Set a key only when the user named the key and the value; remove one only when the user asked for it. Do not use AskUserQuestion: write what you need to know and end your turn.

Never ask for a token, and never read or print a token file. The user writes the token to a file in their own terminal, runs `chmod 600` on it and tells you only its absolute path.

Call the binary as `"$HOME/.local/bin/aidevassist"`, the path the plugin uses.

## Check

1. `version`. If the binary is missing or older than 0.4.0, tell the user to run this in a terminal, and stop:
   `curl -fsSL https://github.com/kwitsch/aidevassist/releases/latest/download/install.sh | bash`
2. `config check`. Each line is a finding:
   - `missing`: the key needs a value from the user. Go on.
   - `invalid`: the daemon does not start with this key. Report it with its reason and stop, unless the request corrects it.
   - Exit 1: the file cannot be read or is not valid TOML. The user corrects the named line in an editor. Stop.
3. `doctor`. Report `fail` and `warn` lines with the fix they name and sum up the rest in one line; `skip` is not an error.
4. If `systemctl --user is-active aidevassist.socket` does not report `active`, or `doctor` fails on `socket` or `health` (the socket file stays after systemd stops the unit): run `systemctl --user reset-failed aidevassist.service aidevassist.socket` and ignore its failure, then `systemctl --user enable --now aidevassist.socket`, and repeat `doctor`.

## Main keys

`config show` prints key, value and source. Report these keys:

| Key                                       | Meaning                                                                                                                                                                                                                                                                                 |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `decide.backend`                          | who scores hits and answers gates: `typesafe` (the endpoint `decide.url`) or `claude_p` (a small Claude model)                                                                                                                                                                          |
| `decide.url`, `decide.token_file`         | decision endpoint, and the file with its token if it needs one                                                                                                                                                                                                                          |
| `loop.backend`                            | who runs `summarize`, `draft` and `run_task`: `claude_p` (Claude), `external`, which sends the task and the named files to `llm.url`, or `route` (no model: the session does the work itself)                                                                                           |
| `llm.url`, `llm.models`, `llm.token_file` | external model endpoint, its models (comma-separated), and the file with its token                                                                                                                                                                                                      |
| `data_classes.c2`, `data_classes.c3`      | paths (patterns, comma-separated) whose content goes to this machine and Claude only (c2), or is never sent or shown (c3). A new value replaces the list, so follow "Change". `config unset` empties c2 and returns c3 to its built-in list of secret files; name that before you do it |
| `advise.mode`                             | second opinion from a stronger model: `off` (default), `brief` (it reads the repository itself) or `full` (it gets the whole conversation, which can cost far more)                                                                                                                     |

If `advise.mode` is `off`, offer `brief` in one sentence and say that every call costs quota.

## Change

Before you set `data_classes.c2` or `data_classes.c3`: show the current list from `config show`, name each pattern that the new value would drop, and offer the value that keeps the current patterns and adds the new ones. c3 starts with a built-in list that protects secret files such as `.env`, `*.pem` and SSH keys. Set a value that drops patterns only after the user confirmed it.

1. `config set <key> '<value>'` or `config unset <key>`. The value always goes in single quotes, so that the shell does not expand a pattern into file names. Both rewrite the file; comments in it are lost. After `config set`, compare the stored value in `config show` with the request (not for `*.token_file`).
2. `systemctl --user try-reload-or-restart aidevassist.service`
3. Repeat steps 2 to 4 of "Check" and report the result. These checks contact no endpoint and read no token file. After a change of a `decide.*`, `llm.*` or `loop.backend` key, say that the endpoint itself is not tested and point to the `cli` checks at <https://github.com/kwitsch/aidevassist/blob/main/docs/local-stack.md#configure-and-verify>. `external` also needs `llm.url` and `llm.models`.
4. After a change of `advise.mode`, say that it takes effect in a new Claude Code session.

If a command is refused or fails, give the user the command and the reason. Do not report the step as done.
