# aidevassist

Connects Claude Code to the local `aidevassist` daemon.

## Requirements

- The `aidevassist` binary 0.2.0 or newer at `~/.local/bin/aidevassist`, installed with the install script of [kwitsch/aidevassist](https://github.com/kwitsch/aidevassist).
- Linux with a systemd user manager.

## What it adds

- MCP server `aidevassist` (started as `aidevassist mcp`).
- A hook for the tool `advise` (a second opinion from a stronger model, off by default): it tells the daemon which session and model ask. The hook runs only for that tool.
- A hint at the start of a session when that binary is missing or older than the plugin needs.
