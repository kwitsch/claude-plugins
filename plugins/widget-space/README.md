# widget-space

Adds widgets from other plugins in three places: the toolbar above the prompt, the statusbar in the status line and the infobar in the prompt hint. `/widgets` lets you switch each place on or off, hide each widget, change their order and right-align widgets with a spacer.

## Install

```text
/plugin install widget-space@kwitsch-plugins
```

## The places

- **Toolbar** (`toolbar`): one row in a thin dim frame directly above the prompt with status texts, buttons and checkboxes, one space apart. Shown by default.
- **Statusbar** (`statusbar`): one line of colored status texts under the output of your `statusLine` command. Off by default: turn it on with `Show Statusbar` in `/widgets`.
- **Infobar** (`infobar`): plain info texts at the end of the hint line under the prompt, `·` apart, drawn dim. Only the terminal draws it. Shown by default.
- A place is drawn only when it is switched on and has at least one shown widget with content.
- **Spacer**: the toolbar and the statusbar each have one built-in spacer, off by default. Switched on and moved in `/widgets`, it pushes every widget after it to the right edge of the row or the line. A place whose only shown item is the spacer draws nothing.
- Each place draws its widgets in your saved order (see `/widgets`). Widgets you never moved follow in the order they first registered.
- Four kinds of widget:
  - **status text**: a line of strings, each with its own color, bold or dim (for example an effort row `low  medium  high`). In the toolbar and the statusbar.
  - **button**: drawn as `[ label ]`, in the toolbar only. Pressing it runs an action of the plugin that registered it. When the action fails, a transcript line says `widget-space: <title> failed: <reason>`.
  - **checkbox**: drawn as a button `✔️ <label>` when checked and `✖️ <label>` when not, in the toolbar only. Pressing it flips the box at once and runs an action of the plugin that registered it, which is told the new state. When the action fails, the box goes back to its previous state and a transcript line says `widget-space: <title> failed: <reason>`.
  - **info text**: one plain string, in the infobar only.
- Nothing is drawn in `claude -p`. The row also stays empty while a survey holds the band.

### Built-in statusbar widgets

widget-space registers five statustexts of its own in the statusbar, taken over from the repo's `statusbar` plugin (without its CodeRabbit segment). They are refreshed at session start, after each turn and every 10 seconds, and can be hidden and moved in `/widgets` like any other widget:

- `📂 <folder>`: the main checkout's name inside git (also from a subdirectory or a linked worktree), the working directory's name in red outside git.
- `⎇ <branch>`: the branch or the short hash of a detached HEAD, prefixed with `🌳` in a linked worktree. Nothing outside git.
- `🗃️ <n>%`: the context fill, green up to 60 %, yellow up to 80 %, red above; `0%` before Claude Code has a figure.
- `🕔 <n>%` and `🗓️ <n>%`: the 5-hour and the 7-day quota, green below 80 %, yellow from 80 %, red from 90 %; `0%` without a figure.

Widget-space also registers one infobar widget, **Context (infobar)**: `💾 <n>%`, the context fill in the statusbar widget's rounding (`💾 0%` without a figure). The infobar is plain text, so it has no color. It is **off by default**: the first time widget-space runs it hides this widget; turn it on with its toggle on the `Infobar` tab of `/widgets`. Your choice then stays, also when you turn it on.

The six built-in widgets count towards the 8 widgets per plugin and the 32 in all.

### Status line notes

- The status line shows your `statusLine` command's output first and the widgets' line under it.
- With the statusbar spacer on and a shown widget after it, the widgets' line is drawn as its own row under your command's output, the widgets after the spacer at its right edge. Otherwise the line is added as colored text, as before.
- Claude Code cuts the combined text at the rows it has to spare (at most five), so a tall command output can push the widgets' line off.
- A plugin that replaces the status line text after widget-space can drop the widgets' line.
- Claude Code draws the status line dim.

## Show, hide and order widgets: `/widgets`

`/widgets` opens a side pane with three areas: `Tabs`, `Settings` and `Widgets`. `Tabs` holds one tab per place: `Toolbar`, `Statusbar` and `Infobar`; the active tab is highlighted. `Settings` holds a checkbox `✔️ Show <Tab>` or `✖️ Show <Tab>` that says whether that place is drawn; press it to switch; the Toolbar tab adds `✔️ Border` / `✖️ Border`, which switches the thin dim frame around the toolbar (on by default); the Statusbar tab adds `✔️ Separator` / `✖️ Separator`, which switches the `·` between the statusbar widgets (a single space when off, on by default). The toolbar and the infobar are shown by default, the statusbar is not. `Widgets` lists the active tab's widgets in the order they are drawn, as a table with one row per widget and the arrows aligned in columns: `[ ✔️ <title> (<plugin>) ] [ ↑ ] [ ↓ ]`.

- The toggle: `✔️` means shown, `✖️` means hidden. Press it to switch.
- `↑` and `↓` move the widget one step within its place. At the top or the bottom the arrow is dim and does nothing.
- The Toolbar and Statusbar tabs also list one `Spacer (widget-space)` row. `✔️` means the spacer is on, `✖️` off (the default); press it to switch. Move it with `↑` and `↓` like a widget: every shown widget after it is drawn at the right edge. Its default slot is the end of the place, so move it up to see an effect. Plugins cannot register, hide or remove it.

Close the pane with its X in the title bar. Your choices, the shown places, the hidden widgets, the spacers, the border, the separator and the order, are saved. They apply in every later session and project, also to a widget that is not registered right now. In `claude -p` the command only answers that the menu needs an interactive session.

## For plugin authors

Depend on widget-space (`"dependencies": ["widget-space"]` in your plugin manifest) and register or update a widget from your mod with:

```ts
await $.tool.call({ tool: "mcp__widget-space__set_widget", id: "headless", title: "Headless", category: "toolbar", kind: "button", label: "Headless ✔️", press: { tool: "mcp__decide__headless", input: { mode: "off" } } });
```

A checkbox registers the same way, with `checked` and `onChanged` in place of `label` and `press`:

```ts
await $.tool.call({ tool: "mcp__widget-space__set_widget", id: "headless", title: "Headless", category: "toolbar", kind: "checkbox", label: "Headless", checked: false, onChanged: { tool: "mcp__decide__headless", input: { scope: "session" } } });
```

The answer is `{ result: "ok" }` or `{ deny: "set_widget: <reason>" }`. The types are in `.claude-plugin/types.d.ts` (`WidgetSpaceSetInput`, `WidgetSpaceWidget`, `WidgetSpaceCategory`, `PluginState["widget-space"]`).

| Field       | Kind             | Rule                                                                                                                                                                                                                                       |
| ----------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`        | all              | `^[a-z0-9][a-z0-9-]{0,31}$`, unique per plugin across all places                                                                                                                                                                           |
| `title`     | all              | non-empty, at most 40 characters (the name in `/widgets`)                                                                                                                                                                                  |
| `category`  | all              | required: `toolbar`, `statusbar` or `infobar`                                                                                                                                                                                              |
| `kind`      | all              | `statustext`, `button` or `checkbox` in `toolbar`; `statustext` in `statusbar`; `infotext` in `infobar`                                                                                                                                    |
| `parts`     | statustext       | at most 16 of `{ text, color?, bold?, dim? }`; `text` at most 80 characters; `color` one of `black`, `red`, `green`, `yellow`, `blue`, `magenta`, `cyan`, `white`, `gray`                                                                  |
| `label`     | button, checkbox | non-empty, at most 40 characters                                                                                                                                                                                                           |
| `press`     | button           | `{ tool, input? }`: `tool` must be one of your own tools, `mcp__<your plugin>__<name>`; `input` a plain JSON object without a `tool` key, at most 4096 characters of JSON                                                                  |
| `checked`   | checkbox         | a boolean, required: whether the box is checked                                                                                                                                                                                            |
| `onChanged` | checkbox         | `{ tool, input? }`: `tool` must be one of your own tools, `mcp__<your plugin>__<name>`; `input` a plain JSON object without a `tool`, `tool_use_id`, `consent`, `agentId`, `requestMeta` or `checked` key, at most 4096 characters of JSON |
| `text`      | infotext         | a string, at most 80 characters                                                                                                                                                                                                            |

- The owner of a widget is the calling plugin, taken from the call's origin. A call without a plugin origin (a model call) is denied.
- A plugin registers at most 8 widgets, and there are at most 32 in all, counted across all places.
- A call with an `id` you already registered replaces that widget in place, so send new content the same way.
- With another `category`, that call moves the widget to the new place. The widget keeps its hidden state and its position in the user's order.
- There is no removal. A status text with zero parts or an empty info text draws nothing.
- Texts are cleaned: control characters and line breaks become spaces, and longer texts are cut.
- A press calls your `press.tool` with `press.input` from widget-space's own `ui.press` hook. Serve that tool in a `tool.call` hook of your mod (a tool registered with `$.tool.register`). To update your button from there (new label, next input), call `set_widget` again.
- A checkbox press flips the box at once, then calls your `onChanged.tool` from widget-space's own `ui.press` hook with `{ ...onChanged.input, checked: <new state> }`. A denied or failed call restores the previous state (unless you registered the widget again meanwhile: your latest registration wins) and writes `widget-space: <title> failed: <reason>`. Update the state yourself by calling `set_widget` again with the same id and a new `checked`.
- The registry lasts for the session and survives a reload of widget-space. Send your widgets at your own `session.start`. That first call can be refused while widget-space is still registering its tool: retry at the next `turn.start` and on every content change.
- Unknown fields are ignored; the fields of the other kinds are dropped.

## Permissions

`set_widget` is registered with `$.tool.register`, so it runs without a permission check. It is hidden from the model, and calls that do not come from a plugin are denied. A button runs only a tool of the plugin that registered it, and a checkbox's `onChanged` runs only the registering plugin's own tool.
