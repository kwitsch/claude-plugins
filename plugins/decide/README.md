# decide

Makes every turn end of the main conversation visible to you. At each turn end decide has the final answer judged: done, stopped early, blocked, or leaving a question or decision to you (with or without a `?`). An open question is put to you in Claude Code's own question dialog, with a related markdown file in a side pane, and your answer goes back to Claude. Any other turn end raises a notification. With headless mode on, decide answers open questions for you, sends an early stop back to Claude to continue, and notifies you once, when the task is done. In `claude -p` headless mode is always on.

## Install

decide needs the `jev-api` plugin (it judges the answers); Claude Code does not load decide without it.

```text
/plugin install jev-api@kwitsch-plugins
/plugin install decide@kwitsch-plugins
```

## Skill

| Skill             | What it does                                                                                                                                                                                                                      |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `decide:headless` | `/decide:headless on` or `/decide:headless off` switches headless mode for this session; without an argument it shows the mode. Survives compaction and resume; `/clear` turns it off. The turn that switches it on ends quietly. |

## How a turn end is handled

The judge is jev-api's `request` tool: one request names the state of the task (done, stopped early, open decision, blocked, information given) and the paragraph that holds an open question; a located paragraph is checked once more on its own. When jev-api gives no usable verdict (an error, more than 10 seconds, an unexpected answer), decide falls back to a plain test: a paragraph with a `?` outside code, quotes and URLs is an open question, anything else counts as done. After a jev-api timeout decide uses the fallback for one minute.

| Verdict                 | Headless off                                                                                                                     | Headless on (and `claude -p`)                                                                                                                                          |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| done, information given | "Claude finished the turn: …"                                                                                                    | "Headless task finished: …" (once); "Headless run ended, not confirmed done: …" when only the fallback judged                                                          |
| open question           | the question dialog (1 to 4 questions, 2 to 4 options each, your own words always possible), a named `.md` file in the side pane | decided for you: by jev-api when it is clearly sure, else by your advisor model (`advisorModel` setting), else by the `decide:decider` agent, then sent back to Claude |
| stopped early, blocked  | "Claude stopped before the task was done: …"                                                                                     | a prompt that tells Claude to decide what is open itself and continue                                                                                                  |

- The options of an open question are read from the answer itself (a list under the question, or "either X or Y"); otherwise a small model (Haiku) extracts them. When no options can be found: headless off notifies "Claude is waiting for your answer: …", headless on tells Claude to decide itself.
- Your answer, or the decisions, go back to Claude as the next prompt (shown as a prompt from the decide plugin).
- A dismissed question dialog closes the pane and notifies instead.
- The turn that switches headless on raises no finish notification and no continue prompt; an open question in it is still decided.
- While background work runs (a workflow, a subagent, a background shell or a monitor that the main conversation started), a turn end raises nothing, with headless on or off: decide neither judges it, nor notifies, nor sends a continue prompt. The session waits on that work, and the notification of each task or monitor event starts the next turn; the turn after the last task ended is handled as above. A task that never ends (a persistent monitor, a dev server left running in the background) keeps decide silent until it ends or is stopped with `TaskStop`.
- A turn you interrupt raises nothing; a turn that ends on an API error or a refusal notifies "Turn ended: error." or "Turn ended: refusal.".
- While headless is on, `AskUserQuestion` calls are refused with a message that tells Claude to put the question into its final answer instead.
- When decide cannot read the stored headless mode, it counts as off (in `claude -p`: on).

Notifications go through Claude Code's built-in `PushNotification` tool, at most 200 characters. When that tool reports the notification unsent or fails, decide shows it through your own notification channel instead, titled `decide`.

## When decide stops

decide stops, notifies you and waits for your next prompt when the same open question or the same early stop comes back after decide already handled it since your last prompt, or after 50 prompts in a row that decide sent itself. The notice reads "Claude is waiting for your answer: …" (headless off) or "Headless run stopped at an open question: …" (headless on). The mode stays as it is; your next prompt resets the count.

## Side pane

When the answer names an absolute path of a markdown file (`.md`, at most 1 MiB, a regular file, not a link), decide shows it in its side pane while the question dialog is open and closes the pane afterwards. Narrow terminals get no pane. Text beyond 100,000 characters is cut with a closing note.

## Limitations

- The judge sees the task you typed last (up to 1,500 characters) and the final answer (long answers are clipped), nothing else; the advisor model sees the task and the open paragraph only. The decider agent can read the repository.
- The mod tool `headless` (`mcp__decide__headless`) runs without Claude Code's permission check; it only switches the mode. decide's own `jev-api` requests are allowed where Claude Code would only ask, never over your own rules.
- Headless mode handles questions in Claude's answers only: permission dialogs, plan approvals and other prompts of Claude Code still ask you.
- The decider agent runs in the background; its decision reaches Claude as the next prompt when it finishes (decide waits up to 15 minutes, then tells Claude to decide itself), also when you typed a new prompt meanwhile.
- In `claude -p` without a push transport `PushNotification` reports `no_transport` and the fallback has no surface, so no notification is shown.
- The headless mode does not survive `/clear` or a new conversation.

## With taskflow

- `/taskflow:build-task --headless` switches this mode on for the run (taskflow declares decide as a plugin dependency); taskflow's skills then write their open questions into their final answer, which decide decides.
