# smart-compact

Compacts the conversation at the right moment instead of at the window's edge.

- **Auto-compact switch:** the built-in auto-compact (`/config`) is switched off at session start and kept off; only when that is not possible (a setting locked by policy) a toast warns instead.
- **Tool `compact`** for skills and the model: queues a compaction for the end of the current turn, then the conversation continues.
- **Cache countdown** in the prompt's hint line: `context 42% · cache 58m` (the context fill and the 1-hour prompt cache's minutes left). The context part is always shown (`context 0%` while the fill is unknown or 0), the cache part until a cache exists. Once the 1-hour cache lapsed without a compaction it reads `cache cold`; after a compaction it reads `compacted` until the next response, then the minutes return. Terminal only.
- **Cold cache** (`cold_cache`, default 20 %): the idle chat is compacted when its prompt cache has 10 minutes left and the context is at least this full.
- **Weak limit** (`weak_limit`, default 60 %): a turn end compacts when no background work runs and the context is at least this full.
- **Hard limit** (`hard_limit`, default 95 %): a turn end compacts regardless of background work.

A value of 0 turns a rule off. Set them in `/config` or under `pluginConfigs` in settings.json.
