# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Claude Code local scope: servers from `~/.claude.json` → `projects[<repo>].mcpServers` are listed
  with project scope and can be edited, removed and toggled; new project servers still go to
  `.mcp.json`.
- Editor-managed Copilot configuration `.vscode/mcp.json` is detected and managed when it exists.
- HTTP headers can be edited in the MCP server dialogs; existing values are never displayed.

### Changed

- Provider selection in the add and sync dialogs respects `agentHub.enabledProviders`.
- TOML edits refuse keys that span several lines or are defined as a sub-table instead of writing a
  broken file.

## [0.1.0] - 2026-12-05

### Added

- Activity Bar container with the sections MCP Servers, Skills and AI Providers.
- Detection of global and project scope for OpenAI Codex, Claude Code, GitHub Copilot and Mistral
  Vibe, including shared directories and files.
- MCP server management: add, edit, delete, rename and enable or disable where the provider
  supports a toggle, with native QuickPick and InputBox dialogs.
- Skill management: list, create, edit, delete and copy skills to other providers, skipping
  identical copies and rejecting conflicting ones.
- Provider attribution for every server and skill, plus a provider view listing the configuration
  files and skill directories per provider.
- File system watchers that refresh the views when configuration files or `SKILL.md` files change.
- Content-preserving writes: JSONC edits keep comments and unknown properties, TOML edits change
  only the keys of the affected server.
- Unit and adapter tests with Vitest, ESLint and Prettier configuration, esbuild build, CI workflow
  for Linux, macOS and Windows, and VSIX packaging.

[Unreleased]: https://github.com/FelixKirsche/agent-hub/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/FelixKirsche/agent-hub/releases/tag/v0.1.0
