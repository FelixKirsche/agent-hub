# agent-hub

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/language-TypeScript-3178c6.svg)](https://www.typescriptlang.org/)
[![VS Code](https://img.shields.io/badge/platform-VS%20Code-007acc.svg)](https://code.visualstudio.com/)

A provider-agnostic VS Code extension for managing MCP servers, agent skills and AI configurations.

## Overview

AI coding assistants each keep their own configuration files, folders and conventions for MCP
servers, skills and agent settings. Keeping several of them in sync by hand is tedious and error
prone: the same server ends up defined three times, a skill is copied around, and nobody remembers
which file is the source of truth.

`agent-hub` treats those artifacts as shared, provider-independent assets and manages them from a
single place inside VS Code.

> **Status:** pre-alpha. The repository scaffold is in progress; the sections below describe the
> intended structure and behaviour of the first release.

## Features

- **MCP servers** – browse, add, edit and remove Model Context Protocol servers from one central
  list instead of editing each provider's configuration format separately.
- **Agent skills** – keep skills in a single managed location and expose them to the providers
  that support them.
- **AI configuration** – inspect and maintain the provider settings that control agents, models and
  tooling behaviour.
- **Provider-agnostic** – a provider is a plugin-style target, not a special case in the UI. Adding
  support for another tool does not change how the hub works.
- **Plain-text configuration** – everything the extension touches stays human-readable and
  reviewable, so configurations can be versioned in Git like any other project file.

## Supported providers

| Provider | MCP servers | Agent skills |
| --- | --- | --- |
| Codex | planned | planned |
| Mistral Vibe | planned | planned |
| Claude Code | planned | planned |
| GitHub Copilot | planned | planned |

Provider support is expressed through adapters, so each capability is implemented per provider
rather than assumed globally. The table is updated as adapters land.

## Technology stack

- **TypeScript** – strict mode, no runtime dependencies where avoidable.
- **Node.js** – build tooling and extension host runtime.
- **VS Code Extension API** – commands, tree views and configuration UI.
- **esbuild** – bundling of the extension entry point.

## Installation

The extension is not yet published to the Visual Studio Marketplace. Until it is, run it from
source:

1. Clone the repository.

   ```bash
   git clone https://github.com/FelixKirsche/agent-hub.git
   cd agent-hub
   ```

2. Install dependencies and build.

   ```bash
   npm install
   npm run compile
   ```

3. Open the folder in VS Code and press `F5` to launch the Extension Development Host.

Once the first release is available, the extension can be installed from a packaged `.vsix` file:

```bash
code --install-extension agent-hub-<version>.vsix
```

## Development setup

### Prerequisites

- Node.js 20 or newer
- npm
- Visual Studio Code

### Getting started

```bash
npm install        # install dependencies
npm run watch      # rebuild on change
npm run lint       # lint the sources
npm test           # run the test suite
```

Press `F5` in VS Code to start a debug session with a clean Extension Development Host and run the
extension against a scratch workspace.

### Planned project layout

```text
src/
  extension.ts      extension entry point (activate / deactivate)
  providers/        provider adapters
  mcp/              MCP server model and configuration handling
  skills/           agent skill handling
  ui/               tree views, commands and webviews
```

## Contributing

Bug reports and pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## Security

Do not report vulnerabilities through public issues. See [SECURITY.md](SECURITY.md) for the
disclosure process.

## License

Released under the [MIT License](LICENSE).
