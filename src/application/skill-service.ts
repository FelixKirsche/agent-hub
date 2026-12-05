import path from 'node:path';

import type {
  FileSystemPort,
  LoggerPort,
  ProviderAdapter,
  ProviderContext,
  SkillDirectory,
} from './ports';
import type { ListResult, ProviderScopeSelection } from './inputs';
import type { Skill, Scope, ProviderId } from '../domain/model';
import { mergeSkills } from '../domain/model';
import { AgentHubError } from '../domain/errors';
import {
  parseSkillDocument,
  renderSkillDocument,
  type ParsedSkillDocument,
} from './skill-document';
import { validateName } from './mcp-server-service';

export interface CreateSkillInput {
  readonly name: string;
  readonly description: string;
  readonly body: string;
  readonly scope: Scope;
  readonly providers: readonly ProviderId[];
}

export interface SyncResult {
  readonly copied: readonly string[];
  readonly skipped: readonly string[];
}

export class SkillService {
  constructor(
    private readonly adapters: readonly ProviderAdapter[],
    private readonly fs: FileSystemPort,
    private readonly logger: LoggerPort,
  ) {}

  async list(
    context: ProviderContext,
    selection: ProviderScopeSelection = {},
  ): Promise<ListResult<Skill>> {
    const warnings: string[] = [];
    const entries = [];

    for (const directory of await this.directories(context, selection)) {
      try {
        for (const name of await this.fs.listSubdirectories(directory.directory)) {
          const skillFile = path.join(directory.directory, name, 'SKILL.md');
          const text = await this.fs.readFile(skillFile);
          if (text === undefined) {
            continue;
          }
          const document = parseSkillDocument(text, name);
          entries.push({
            name: document.name || name,
            description: document.description,
            scope: directory.scope,
            directory: path.join(directory.directory, name),
            skillFile,
            providers: [directory.provider],
          });
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        warnings.push(`Cannot read ${directory.directory}: ${message}`);
        this.logger.warn(`Cannot read ${directory.directory}: ${message}`);
      }
    }

    return { items: mergeSkills(entries), warnings };
  }

  async create(context: ProviderContext, input: CreateSkillInput): Promise<readonly string[]> {
    validateName(input.name);
    const targets = await this.canonicalDirectories(context, input.scope, input.providers);
    if (targets.length === 0) {
      throw AgentHubError.conflict('No skill directory matches the selected providers and scope.');
    }

    const document: ParsedSkillDocument = {
      name: input.name,
      description: input.description,
      frontmatter: [],
      body: input.body,
    };
    const content = renderSkillDocument(document);

    const created: string[] = [];
    for (const target of targets) {
      const skillDirectory = path.join(target.directory, input.name);
      if (await this.fs.exists(skillDirectory)) {
        throw AgentHubError.conflict(
          `Skill "${input.name}" already exists in ${target.directory}.`,
        );
      }
      const skillFile = path.join(skillDirectory, 'SKILL.md');
      await this.fs.writeFile(skillFile, content);
      created.push(skillFile);
    }
    return created;
  }

  /** Copies a skill to the canonical directory of every selected provider. */
  async sync(
    context: ProviderContext,
    skill: Skill,
    providers: readonly ProviderId[],
  ): Promise<SyncResult> {
    const source = skill.locations[0];
    if (!source) {
      throw AgentHubError.notFound('Skill', skill.name);
    }

    const sourceHash = await this.fs.hashDirectory(source.directory);
    const targets = await this.canonicalDirectories(context, skill.scope, providers);
    const copied: string[] = [];
    const skipped: string[] = [];

    for (const target of targets) {
      const targetDirectory = path.join(target.directory, skill.name);
      if (path.resolve(targetDirectory) === path.resolve(source.directory)) {
        skipped.push(targetDirectory);
        continue;
      }

      if (await this.fs.exists(targetDirectory)) {
        const targetHash = await this.fs.hashDirectory(targetDirectory);
        if (targetHash !== sourceHash) {
          throw AgentHubError.conflict(
            `Skill "${skill.name}" already exists with different content in ${target.directory}.`,
          );
        }
        skipped.push(targetDirectory);
        continue;
      }

      await this.fs.copyDirectory(source.directory, targetDirectory);
      copied.push(targetDirectory);
    }

    return { copied, skipped };
  }

  async remove(skill: Skill): Promise<void> {
    if (skill.locations.length === 0) {
      throw AgentHubError.notFound('Skill', skill.name);
    }
    for (const location of skill.locations) {
      await this.fs.remove(location.directory);
    }
  }

  async readDocument(skill: Skill): Promise<{ filePath: string; text: string }> {
    const location = skill.locations[0];
    if (!location) {
      throw AgentHubError.notFound('Skill', skill.name);
    }
    const text = await this.fs.readFile(location.skillFile);
    if (text === undefined) {
      throw AgentHubError.notFound('Skill file', location.skillFile);
    }
    return { filePath: location.skillFile, text };
  }

  async directories(
    context: ProviderContext,
    selection: ProviderScopeSelection = {},
  ): Promise<SkillDirectory[]> {
    const directories: SkillDirectory[] = [];
    const seen = new Set<string>();
    for (const adapter of this.adapters) {
      if (selection.providers && !selection.providers.includes(adapter.id)) {
        continue;
      }
      for (const directory of adapter.skillDirectories(context)) {
        if (selection.scopes && !selection.scopes.includes(directory.scope)) {
          continue;
        }
        const key = `${directory.scope}:${directory.directory}`;
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        directories.push(directory);
      }
    }
    return directories;
  }

  /** First directory per provider, so a provider with several roots is written only once. */
  private async canonicalDirectories(
    context: ProviderContext,
    scope: Scope,
    providers: readonly ProviderId[],
  ): Promise<SkillDirectory[]> {
    const candidates = await this.directories(context, { providers, scopes: [scope] });
    const byProvider = new Map<ProviderId, SkillDirectory>();
    for (const candidate of candidates) {
      if (!byProvider.has(candidate.provider)) {
        byProvider.set(candidate.provider, candidate);
      }
    }
    const byDirectory = new Map<string, SkillDirectory>();
    for (const candidate of byProvider.values()) {
      if (!byDirectory.has(candidate.directory)) {
        byDirectory.set(candidate.directory, candidate);
      }
    }
    return [...byDirectory.values()];
  }
}
