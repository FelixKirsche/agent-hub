# Security Policy

## Supported versions

The project is in early development. Security fixes are applied to the latest release and to `main`.

| Version        | Supported |
| -------------- | --------- |
| Latest release | yes       |
| `main`         | yes       |
| Older releases | no        |

## Reporting a vulnerability

Please do not open a public issue for security problems.

Report vulnerabilities privately through GitHub's
[private vulnerability reporting](https://github.com/FelixKirsche/agent-hub/security/advisories/new).
If that is not available to you, contact the maintainer directly and ask for a private channel
before sharing details.

A useful report contains:

- a description of the issue and its impact,
- the affected version or commit,
- reproduction steps or a proof of concept,
- any conditions required to exploit it,
- a suggested fix, if you have one.

## What to expect

- Acknowledgement of the report within a few working days.
- An assessment of severity and affected versions.
- Progress updates while a fix is developed.
- Credit in the release notes, unless you prefer to stay anonymous.

Please give the maintainer a reasonable amount of time to release a fix before publishing details.

## Scope

In scope:

- the extension code in this repository,
- handling of configuration files, credentials and MCP server definitions,
- command execution or file access performed by the extension.

Out of scope:

- vulnerabilities in VS Code itself, in MCP servers or in third-party agent tools,
- issues that require an already compromised local account or workspace,
- missing hardening measures without a demonstrated impact.

## Handling secrets

Configuration may contain API keys or tokens for MCP servers. Never post unredacted configuration
files in issues, pull requests or discussions.
