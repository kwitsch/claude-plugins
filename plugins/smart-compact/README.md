# smart-compact

Compacts the conversation at the right moment instead of at the window's edge.

## Install

```text
/plugin install widget-space@kwitsch-plugins
/plugin install smart-compact@kwitsch-plugins
```

widget-space is a required plugin.

## Features

- **Auto-compact switch:** the built-in auto-compact (`/config`) is switched off at session start and kept off; only when that is not possible (a setting locked by policy) a toast warns instead.
- **Tool `compact`** for skills and the model: queues a compaction for the end of the current turn, then the conversation continues.
- **Cache countdown** as an infobar widget of the widget-space plugin (the dim tail of the prompt's hint line, switch it on, off or reorder it in `/widgets`): `♻️ 58m` (the 1-hour prompt cache's whole minutes left). Once the cache lapsed without a compaction it reads `♻️ cold`; after a compaction it reads `compacted` until the next response, then the minutes return. Nothing is drawn while no 1-hour cache is known. The context fill is no longer shown here: widget-space ships its own context widgets. Terminal only. widget-space is a required plugin.
- **Cold cache** (`cold_cache`, default 20 %): the idle chat is compacted when its prompt cache has 10 minutes left and the context is at least this full.
- **Weak limit** (`weak_limit`, default 60 %): a turn end compacts when no background work runs and the context is at least this full.
- **Hard limit** (`hard_limit`, default 95 %): a turn end compacts regardless of background work.

A value of 0 turns a rule off. Set them in `/config` or under `pluginConfigs` in settings.json.
