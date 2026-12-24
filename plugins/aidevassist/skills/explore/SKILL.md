---
name: explore
description: Answer a question about the code of this repository with one call of the aidevassist tool explore, then read only the places it returns. Use it to find where something is defined, used or done, how it works, or what a change would touch.
argument-hint: "<question>"
---

Question: $ARGUMENTS

If the question is empty, take it from the conversation; if there is none, say how to call this skill and stop.

1. Call `mcp__plugin_aidevassist_aidevassist__explore` once, with the whole question as `task`. The daemon plans the searches. Pass `lenses` yourself only when you know the exact symbol or text, or when the tool says that lenses are required. Pass `root` only when you work in another working tree than the session: the absolute path of its top level.
2. The answer holds places (`path`, `line`), never source text. Each `path` is relative to `root` (default: the repository root of the session): Read needs `<root>/<path>`. Read those places with `offset` and `limit`, the ones that match the question best first, and stop when the question is answered. `more` of an outline names the declarations of that file that are not in its evidence, as `name:line`: read them the same way.
3. If a result has `next: "refine"` or is truncated and the answer is still open, call the tool once more with narrower `lenses`; not for an outline whose `more` names the rest (a list that ends with `…` was cut). For `gaps` and unresolved results, use Grep on exactly what is missing. If you passed a `root`, give Grep and Glob `path: <root>`.
4. Answer with the conclusion first, then the places as `path:line`, then what stayed open. Change no files.

If the tool is missing or fails, say so with its message, name `/aidevassist:setup`, and answer the question with Grep and Read, in the same `root`.
