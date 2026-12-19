# aidevassist

Connects Claude Code to the local `aidevassist` daemon.

## Requirements

- The `aidevassist` binary at `~/.local/bin/aidevassist`, installed with the install script of [kwitsch/aidevassist](https://github.com/kwitsch/aidevassist).
- Linux with a systemd user manager.

## What it adds

- MCP server `aidevassist` (started as `aidevassist mcp`).
- A mod that will route subagents and tool calls through the daemon. It registers no hooks yet.
