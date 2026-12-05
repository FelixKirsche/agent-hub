# Contributing to agent-hub

Thanks for taking the time to contribute. This document describes how to report problems and how
to get a change merged.

## Reporting bugs

Open an issue and include:

- what you expected to happen and what happened instead,
- the exact steps to reproduce the behaviour,
- your VS Code version, operating system and agent-hub version,
- the relevant part of the extension log (`View > Output > agent-hub`),
- the affected configuration files with secrets and tokens removed.

## Suggesting features

Describe the problem first, then the proposed solution. Explain which provider or configuration
format is affected and whether the change is generic or provider-specific.

## Pull requests

1. Fork the repository and create a topic branch, for example `fix/mcp-server-parsing`.
2. Keep the change focused. Unrelated refactorings belong in a separate pull request.
3. Write tests for behaviour changes. Bug fixes should come with a test that fails without the fix.
4. Update [CHANGELOG.md](CHANGELOG.md) under `Unreleased` for user-visible changes.
5. Run the checks locally before pushing:

   ```bash
   npm run typecheck
   npm run lint
   npm run format:check
   npm test
   ```

6. Describe the pull request clearly: problem, change, tests, open points.

A maintainer reviews every pull request. Reviews may request changes; please keep the discussion in
the pull request instead of moving it to private channels.

## Code style

- TypeScript with `strict` enabled; avoid `any` and non-null assertions.
- Formatting is defined by [.editorconfig](.editorconfig) and Prettier. Two spaces, LF line
  endings, UTF-8. Run `npm run format` before committing.
- Keep VS Code APIs inside `src/presentation`, and domain/application code free of `vscode`
  imports so it stays testable.
- Public functions and exported types get a short TSDoc comment explaining intent, not mechanics.
- Comments are written in English.

## Commit messages

Short, factual, in the imperative mood:

```text
feat(mcp): add merge of duplicate server entries
fix(skills): resolve symlinked skill folders
docs: describe Codex adapter configuration
```

Use the prefixes `feat`, `fix`, `docs`, `refactor`, `test` and `chore`, with the affected area in
parentheses.

## Provider adapters

New providers implement `ProviderAdapter` and must not require changes to shared UI or storage
code. Include:

- a table entry in the README with the documented configuration paths,
- a Zod schema for the provider's format,
- tests for reading and writing that format against a temporary directory,
- the provider's real capabilities — do not add actions the format cannot express.

## License

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
