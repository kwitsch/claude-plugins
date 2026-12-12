# smart-compact

Compacts the conversation at the right moment instead of at the window's edge.

- **Auto-compact switch:** the built-in auto-compact (`/config`) is switched off at session start and kept off; only when that is not possible (a setting locked by policy) a toast warns instead.
- **Tool `compact`** for skills and the model: queues a compaction for the end of the current turn, then the conversation continues.
- **Cache countdown** above the prompt: `cache 58m`, in the normal colour until 10 minutes before the cold-cache compaction, then yellow turning red as it nears; `cache cold` once lapsed and `cache compacted` after the cold-cache compaction.
- **Cold cache** (`cold_cache`, default 20 %): the idle chat is compacted when its prompt cache has 10 minutes left and the context is at least this full.
- **Weak limit** (`weak_limit`, default 60 %): a turn end compacts when no background work runs and the context is at least this full.
- **Hard limit** (`hard_limit`, default 95 %): a turn end compacts regardless of background work.

A value of 0 turns a rule off. Set them in `/config` or under `pluginConfigs` in settings.json.
