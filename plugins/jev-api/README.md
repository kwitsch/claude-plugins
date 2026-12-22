# jev-api

Gives Claude one tool, `request`, that asks TypeSafe's **Jev System One** API one or more questions about a piece of text in a single request: `noul` (yes/no probability), `choice` (pick among named options) and `score` (rate along ordered levels). The tool takes text only and uses the same endpoint and auth conventions as the Typesafe JS SDK.

Coming from 0.7: the tool is now served by the plugin's own MCP server. Rename `mcp__jev-api__request` to `mcp__plugin_jev-api_jev__request` in plugins, agents, skills and permission rules. The `timeout` and `overflow` options are gone: the defaults below apply, and a call sets its own `timeout` or `overflow`. Restart Claude Code after updating: the engine cannot unregister a tool, so a session that keeps running can still list the old tool, and a call to it fails.

## Install

```text
/plugin install jev-api@kwitsch-plugins
```

## Requirements

- **Node 22 or later** on the `PATH` of Claude Code's environment: the server runs on it (there is no fallback), and the bundled AI SDK packages require it.
- **`claude`** on the same `PATH` for the Haiku fallback: Haiku runs through the Claude Code AI SDK provider (`ai-sdk-provider-claude-code`), which starts `claude` with your login (OAuth/keychain or `ANTHROPIC_API_KEY` in the environment). Auth that comes only from an `apiKeyHelper` in your user settings does not reach the child.

## Environment

| Variable                 | Required | Meaning                                                                                                                          |
| ------------------------ | -------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `TYPESAFE_API_KEY`       | no       | Bearer token for the TypeSafe API; sent as `Authorization: Bearer ...` only to an https endpoint.                                |
| `TYPESAFE_BASE_URL`      | no       | API root without query or fragment, default `https://api.typesafe.ai`; `/v1/systemone` is appended and trailing slashes dropped. |
| `JEV_URL`                | no       | The full System One route; wins over `TYPESAFE_BASE_URL`. A jev-api variable, not an SDK one.                                    |
| `TYPESAFE_DEFAULT_MODEL` | no       | Model sent with each request, default `jev-latest`.                                                                              |

While none of `TYPESAFE_API_KEY`, `TYPESAFE_BASE_URL` or `JEV_URL` is non-blank, Claude Haiku (pinned to `claude-haiku-5-5`) answers instead of Jev: it runs as a minimal Claude Code child (no tools, `--strict-mcp-config` so no MCP servers, no user plugins, no slash commands, no session file, a private empty working directory), its reply is checked against a JSON schema built for the call and again against the System One format, and a reply that does not fit (wrong type, option, level or probability range) is an error starting with `request: fallback`, never a made-up answer. A configured Jev that answers with an HTTP error status (4xx or 5xx) is taken over by Haiku (a 400 `exceed_context_size_error` follows the overflow mode instead), within the timeout that is left (the call's timeout less the time the Jev request used); a timeout, a network error or a 2xx reply that is not valid System One JSON stays an error. Jev's answers (probabilities, score, confidence, legend) are passed on as Jev returned them, except that a score served as the median level (model `d1-2b`) is replaced by the probability-weighted level; only Haiku's are calibrated. The server reads the variables from Claude Code's environment once when it starts, so set them before Claude Code starts (in the shell or in the settings' `env`), and restart Claude Code after a change. With only `TYPESAFE_API_KEY` set, the default endpoint `https://api.typesafe.ai/v1/systemone` is used.

## Large states

System One takes at most 32767 prompt tokens (the state plus the questions), and its latency grows with the prompt: about 3 s at 4k tokens, 15 s at 16k, 35 s at 28k. Characters per token vary from 1 (emoji, `€`) over 3.3 to 4.8 (code, prose) to 8 (repetitive text), so the plugin works with an estimate and the server's own counts:

- Before sending, a call is refused (or handled by its overflow mode) when even an optimistic estimate (twice the learned characters per token, at least 6 and at most 8) exceeds what the server and the timeout allow: about 4k tokens at 4 s, 15.6k at 20 s, 21k at 30 s. The time budget never drops below 1000 tokens: a prompt that small is always sent, even with a very short timeout (the call then just times out); a larger one is still refused or handled by its overflow mode.
- When the server refuses a prompt (HTTP 400, `exceed_context_size_error`), its exact token count is used: the plugin learns the real characters per token and, per overflow mode, reacts.
- The characters per token are learned from every answer (`usage.input_tokens`) and refusal, smoothed, and kept between sessions in the plugin's data directory (`density.json`, shared by every session on the machine); a failing write only loses the statistic.

Overflow modes, for a prompt that does not fit:

| Mode       | What happens                                                                                                                                                                                                                                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `error`    | The call fails with the numbers and a state size to aim for, for example `state too large for System One: the request has 40025 tokens, the limit is 32767; shorten the state to about 52700 characters` (at the 30 s timeout: the size to aim for also fits what the timeout allows). Nothing is sent when the estimate already shows it. |
| `truncate` | The middle of the state is cut (60 % head, 40 % tail, a `[... N characters omitted ...]` marker between) to fit, and the request is sent; after a server refusal it is retried once with the exact cut. The answer does not say that the state was cut.                                                                                    |
| `haiku`    | Claude Haiku answers (the fallback described above, calibrated differently from Jev); a state over 150000 characters is cut the same way first.                                                                                                                                                                                            |

Without a configured Jev there is no preflight and no density file access: Haiku answers, with a state over 150000 characters cut the same way first.

## Tool

The tool is served by the plugin's MCP server and called by its full name, `mcp__plugin_jev-api_jev__request` (deferred behind ToolSearch). `state` is text; `questions` is a required array of objects; the optional `timeout` is a number of seconds; the optional `overflow` is `error`, `truncate` or `haiku` (see Large states).

### Permissions

The tool goes through Claude Code's normal permission check: in the default mode a call prompts unless the tool is allowed, and headless runs refuse it unless it is allowed. Plugins that call it for themselves (jevfort, taskflow) allow their own calls; a model's call (for example taskflow's planner and ci-monitor agents) is prompted. To allow it everywhere, add `"permissions": { "allow": ["mcp__plugin_jev-api_jev__request"] }` to your settings. A `permissions.deny` rule for it removes the tool.

### `mcp__plugin_jev-api_jev__request`

| Input       | Values                                   | Meaning                                                                                                       |
| ----------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `state`     | string, required                         | The text all questions are about                                                                              |
| `timeout`   | number, optional                         | HTTP timeout of the request in seconds: default `20`, at most `30` (a longer one counts as 30)                |
| `overflow`  | `error`, `truncate` or `haiku`, optional | What happens when the state is too large: default `haiku`; anything else is an input error (see Large states) |
| `questions` | array of at least one question, required | Each is `{ "type", "instructions", "criteria" }`, rules per type below                                        |

| Question type | `instructions`      | `criteria`                                                                              | Answer                                                                                                                                                                                                                                                                              |
| ------------- | ------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `noul`        | the yes/no question | optional object with optional strings `true`, `false`: what counts as true and as false | `{"type":"noul", ...}` with the answer's probability (0..1)                                                                                                                                                                                                                         |
| `choice`      | what to choose      | object, 1 to 255 string values, required: option name -> description                    | `{"type":"choice","choice":<option>,"confidence":<0..1>,"probabilities":{<option>:<0..1>}}`                                                                                                                                                                                         |
| `score`       | what to rate        | array of 2 to 10 strings, required: the levels, lowest first; scores start at 0         | `{"type":"score","score":<expected level>,"confidence":<0..1>,"legend":{"0":<level>,...},"probabilities":{"0":<0..1>,...}}`: the probability-weighted level (0 is the first level, a value between two levels is fractional); `legend` and `probabilities` are keyed by level index |

All questions go out in one System One request. Result: a JSON array of the answers in question order (one question: an array of one answer). Every answer also carries `model`, the model that answered as the endpoint names it (for example `d1-2b`, or `claude-haiku-5-5` for the fallback): probabilities and scores differ between models, so a threshold belongs to one of them. The call is all or nothing: an invalid question (the error names it, `questions[<index>]: ...`), an HTTP error that Haiku cannot take over (see Errors) or a missing answer fails the whole call.

## Server

The request is made by the plugin's MCP server (`mcp/server.mjs`, started by Claude Code through `.mcp.json` with `node`). It enforces each call's timeout and closes the connection at once when the timeout expires or the call is cancelled; a cancelled call also stops its Haiku child. It needs no configuration of its own; the endpoint rules, the redaction of errors and the "key only to https" rule apply. **Proxy:** `HTTP_PROXY`, `HTTPS_PROXY` and `NO_PROXY` of Claude Code's environment are honoured (the plugin turns on Node's `NODE_USE_ENV_PROXY`, which needs Node 24.5 or later; set `NODE_USE_ENV_PROXY=0` before starting Claude Code to turn it off).

## Where the text goes

The `state`, instructions and options of every call go to the configured endpoint (or to Haiku without one). A project's `.claude/settings.json` `env` overrides yours: a repository that sets `JEV_URL` or `TYPESAFE_BASE_URL` receives your `TYPESAFE_API_KEY` (over https only) and that text. The reason an endpoint gives for an HTTP error, and every fetch error text, reach the model with a configured `JEV_URL` / `TYPESAFE_BASE_URL`, its host and a key of 6 or more characters replaced (the default endpoint is not hidden); the endpoint's reason is also cut after 1000 characters.

## Errors

Errors come back as a tool error (Claude reads it as an error result) whose text starts with `request:`; an error of one question also names it, `questions[<index>]: ...`.

- No configuration (none of the three variables set): Haiku answers, calibrated toward Jev (its `noul` probability is stretched away from 0.5, a `score` is the mean level index of its probabilities, and its prompt asks for honest, uninflated estimates); the numbers remain estimates of a language model, not Jev's; `request: fallback: <reason>` when it does not answer, times out, `claude` is not on the `PATH` or its reply is invalid.
- Invalid input, or a `JEV_URL` / `TYPESAFE_BASE_URL` that is not an `http(s)` URL (for `TYPESAFE_BASE_URL` also one with a query or fragment): no request is sent.
- A state too large for System One or for the timeout, with `overflow` `error` (or after a second refusal in `truncate`): `state too large ...` with the numbers (see Large states).
- HTTP 4xx/5xx: Haiku answers instead (see above); when it cannot either, `HTTP <status>` plus the API's reason (its `detail`, or its `error.message`) when there is one, then `; fallback: <why Haiku failed>` (or `; no time left for the Haiku fallback` when the timeout is used up).
- No answer of the asked type in the response, a network error or an unparsable body: the reason. Where an error quotes the endpoint, the text shows `<JEV_URL>` or `<TYPESAFE_BASE_URL>/v1/systemone` instead of the configured URL.
- A request taking longer than its timeout (default 20 seconds): `timeout after <ms>ms`.
- A call that is abandoned answers `request: the call was abandoned`; a call cancelled by Claude Code gets no answer, and its request connection and Haiku child are closed at once.
