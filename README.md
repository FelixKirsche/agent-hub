# agent-hub

[![CI](https://github.com/FelixKirsche/agent-hub/actions/workflows/ci.yml/badge.svg)](https://github.com/FelixKirsche/agent-hub/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**One place for all your AI agents, MCP servers and skills.**

A provider-agnostic VS Code extension for managing MCP servers, agent skills and AI configurations.

`agent-hub` adds a single icon to the Activity Bar with three sections — MCP Servers, Skills and AI
Providers. It reads the configurations that Codex, Claude Code, GitHub Copilot and Mistral Vibe
already use, shows them in one tree and writes changes back into the original files.

## Features

- **One icon, three sections** – a native tree view for MCP servers, agent skills and AI providers,
  built with `TreeDataProvider`, commands and context menus. No webviews.
- **Global and project scope** – user-level configuration and workspace configuration are detected
  automatically and shown separately. The provider list can be restricted with
  `agentHub.enabledProviders`.
- **MCP server management** – add, edit, delete and — where the provider format supports it —
  enable or disable servers. The same server defined for several providers appears once, with its
  providers listed. HTTP headers can be edited as a `Header=value` list; existing values are never
  shown back.
- **Skill management** – list, create, edit and delete skills, and copy a skill to other providers.
  Copies with identical content are recognised, so syncing twice does not create duplicates.
- **Provider attribution** – every server and skill shows which providers read it, and the AI
  Providers view lists the servers, skills and configuration files per provider.
- **Live updates** – file system watchers refresh the views when a configuration or a `SKILL.md`
  changes outside VS Code.
- **Careful writes** – JSON and JSONC files are edited surgically, so comments, formatting and
  unknown properties survive. TOML edits only touch the keys of the affected server. Unknown
  properties are always kept.

## Supported providers

All paths below are the ones the providers document themselves. `~` stands for the home directory,
`<repo>` for the first workspace folder.

| Provider       | MCP configuration                                                                       | Enable/disable                                                                                      | Skill directories                                                                    |
| -------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| OpenAI Codex   | `$CODEX_HOME/config.toml` (default `~/.codex/config.toml`), `<repo>/.codex/config.toml` | `enabled = false` in the server table                                                               | `~/.agents/skills`, `<repo>/.agents/skills`                                          |
| Claude Code    | `~/.claude.json` (`mcpServers`, user scope), `<repo>/.mcp.json` (project scope)         | `disabledMcpServers` in `~/.claude.json`, `disabledMcpjsonServers` in `.claude/settings.local.json` | `~/.claude/skills`, `<repo>/.claude/skills`                                          |
| GitHub Copilot | `~/.copilot/mcp-config.json` (or `$COPILOT_HOME`), `<repo>/.mcp.json`                   | not supported by the file format                                                                    | `~/.copilot/skills`, `<repo>/.github/skills`                                         |
| Mistral Vibe   | `~/.vibe/config.toml` (or `$VIBE_HOME`), nearest `.vibe/config.toml`                    | not supported by the file format                                                                    | `~/.vibe/skills`, `~/.agents/skills`, `<repo>/.vibe/skills`, `<repo>/.agents/skills` |

Shared directories are shown once. `.agents/skills` is read by both Codex and Mistral Vibe, and the
workspace `.mcp.json` is read by both Claude Code and GitHub Copilot, so these entries appear with
two providers instead of two copies.

### Configured, not connected

`agent-hub` is a configuration manager. It shows whether a server is configured and whether its
provider format marks it as disabled. It never starts a server and never claims that a server is
connected or healthy. Connection state lives in the provider's own runtime and is not part of the
files this extension reads.

### Known gaps

- Claude Code's _local_ MCP scope (`~/.claude.json` → `projects[<cwd>].mcpServers`) is not listed.
- The deprecated editor-managed Copilot format (`.vscode/mcp.json` / profile `mcp.json` with a
  `servers` object) is not written; the native `mcpServers` files are.
- Only the first workspace folder is treated as the project scope.
- HTTP headers for MCP servers are preserved but not editable in the dialogs.

## Installation

Build and install the extension from source:

```bash
git clone https://github.com/FelixKirsche/agent-hub.git
cd agent-hub
npm ci
npm run package
code --install-extension agent-hub-0.1.0.vsix
```

During development, press `F5` in VS Code to start an Extension Development Host with the extension
loaded.

## Development

Requirements: Node.js 20 or newer, npm and VS Code 1.95 or newer.

```bash
npm ci
npm run watch        # rebuild on change
npm run typecheck    # tsc --noEmit
npm run lint         # ESLint
npm run format:check # Prettier
npm test             # Vitest
npm run package      # build the VSIX
```

### Architecture

A lightweight clean architecture keeps the VS Code API out of the logic that can be tested:

```text
src/
  domain/          vocabulary and merge rules (no VS Code, no Node APIs)
  application/     ports, services for MCP servers and skills
  infrastructure/  file system, JSON/TOML writers, provider adapters
  presentation/    tree views, commands, dialogs, watchers
```

- **Domain** holds `McpServer`, `Skill`, scopes and the merge rules that make one server out of
  several provider entries.
- **Application** defines the ports (`FileSystemPort`, `McpConfigStore`, `ProviderAdapter`) and the
  two services that implement add, edit, delete, toggle and skill synchronisation.
- **Infrastructure** implements those ports: a line-oriented TOML editor, a JSONC editor built on
  `jsonc-parser`, and one adapter per provider.
- **Presentation** contains everything that talks to VS Code.

### Adding a provider

Implement `ProviderAdapter` (identifier, label, capabilities, MCP stores, skill directories) and add
it to `createProviderAdapters`. The services, tree views and commands pick it up without further
changes; the capability flags decide which actions are offered.

### Tests

Vitest covers the domain rules, input parsing, the TOML and JSON editors and the adapters. Adapter
tests run against real files in a temporary home directory, so they verify the exact on-disk format
of every provider without touching your real configuration.

## Contributing

Bug reports and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

Configuration files may contain secrets. `agent-hub` never displays environment values and never
logs them. Please report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
