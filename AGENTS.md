# AGENTS.md

Instructions for AI coding agents working on `agent-hub`.

## Project

`agent-hub` is a VS Code extension that manages MCP servers and agent skills for several AI
providers. It reads and writes the configuration files that Codex, Claude Code, GitHub Copilot and
Mistral Vibe use. There is no backend, no database and no webview.

## Commands

```bash
npm run typecheck    # must pass
npm run lint         # must pass
npm run format:check # run `npm run format` if it fails
npm test             # Vitest, must pass
npm run compile      # esbuild bundle
npm run package      # VSIX (runs compile first)
```

Run `typecheck`, `lint`, `format:check` and `test` before proposing a commit.

## Architecture rules

- Layers: `src/domain` → `src/application` → `src/infrastructure` → `src/presentation`.
  Dependencies point inwards. Domain and application code must not import `vscode`.
- `src/domain` holds vocabulary and pure merge rules only.
- `src/application` holds ports, services and pure helpers. File access goes through
  `FileSystemPort`; tests pass a fake or temporary directory.
- `src/infrastructure` implements the ports. One file per provider adapter in
  `src/infrastructure/providers`.
- `src/presentation` is the only layer that imports `vscode`. `src/extension.ts` is the
  composition root and the single documented exception; ESLint blocks `vscode` imports in
  `src/domain`, `src/application` and `src/infrastructure`.
- A new provider implements `ProviderAdapter` and is registered in `createProviderAdapters`.
  Capability flags are part of the adapter, not of the UI.
- Stores that only mirror an existing configuration (for example Claude Code's local scope) set
  `primary: false`, so new servers are never created there.

## Quality rules

- Strict TypeScript, no `any`, no non-null assertions in new code.
- Prefer small functions and explicit names over abstractions. Do not add layers, base classes or
  helper modules that only forward calls.
- Keep configuration writes minimal: change only the keys the user changed. JSONC is edited with
  `jsonc-parser`; TOML with the section helpers in `toml-document.ts`. Never re-serialise a whole
  TOML file.
- Never log, render or copy environment values or headers. Only key names may be shown.
- Destructive commands ask for confirmation; the setting `agentHub.confirmDestructiveActions`
  controls this.
- Use native VS Code UI: tree views, QuickPick, InputBox, `showWarningMessage` with `modal: true`.
  No webviews.
- Validate configuration with Zod schemas in `src/infrastructure/providers/schemas.ts` and skip
  invalid entries with a warning instead of failing the whole listing.

## Provider facts

Provider paths and formats are documented in the README. Verify changes against the provider
documentation before altering an adapter:

- Codex: `~/.codex/config.toml`, `[mcp_servers.<name>]`, `enabled` flag, skills in `.agents/skills`
- Claude Code: `~/.claude.json` and `.mcp.json`, `mcpServers`, `disabledMcpServers`, `.claude/skills`
- GitHub Copilot: `~/.copilot/mcp-config.json` and workspace `.mcp.json`, `mcpServers`,
  `.github/skills`
- Mistral Vibe: `~/.vibe/config.toml`, `[[mcp_servers]]`, `.vibe/skills` and `.agents/skills`

Do not invent connection status. The extension reports configuration state only — configured,
enabled, disabled.

## Tests

- Unit tests for domain rules and helpers live in `test/`.
- Adapter tests use `mkdtemp` and a fake home directory; never read or write the developer's real
  configuration.
- One test per behaviour; assert the exact file content when a write format matters.

## Commits and documentation

- Commit messages: `type(scope): message`, for example `feat(codex): read project config` or
  `fix(toml): keep comments when toggling`.
- User-visible changes also update `CHANGELOG.md` under `Unreleased`.
- Comments and documentation are written in English, matching the rest of the repository.
