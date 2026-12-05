import path from 'node:path';

import type {
  FileSystemPort,
  LoggerPort,
  McpConfigStore,
  ProviderAdapter,
  ProviderContext,
  SkillDirectory,
} from '../../application/ports';
import { vibeDefinition, vibeFields } from './mcp-fields';
import { findConfigUpwards, projectPath, resolveHome } from './paths';
import { TomlMcpStore } from './toml-store';

export class MistralVibeAdapter implements ProviderAdapter {
  readonly id = 'mistral-vibe' as const;
  readonly label = 'Mistral Vibe';
  readonly capabilities = {
    mcpServers: true,
    skills: true,
    toggleMcpServer: false,
    httpTransport: true,
  };

  constructor(
    private readonly fs: FileSystemPort,
    private readonly logger: LoggerPort,
  ) {}

  async mcpStores(context: ProviderContext): Promise<McpConfigStore[]> {
    const vibeHome = resolveHome(context, 'VIBE_HOME', '.vibe');
    const stores: McpConfigStore[] = [
      this.createStore(path.join(vibeHome, 'config.toml'), 'global'),
    ];

    if (context.workspaceRoot) {
      const existing = await findConfigUpwards(
        this.fs,
        context.workspaceRoot,
        path.join('.vibe', 'config.toml'),
        context.homeDir,
      );
      const projectConfig = existing ?? path.join(context.workspaceRoot, '.vibe', 'config.toml');
      stores.push(this.createStore(projectConfig, 'project'));
    }
    return stores;
  }

  skillDirectories(context: ProviderContext): SkillDirectory[] {
    const directories: SkillDirectory[] = [
      {
        provider: this.id,
        scope: 'global',
        directory: path.join(context.homeDir, '.vibe', 'skills'),
      },
      {
        provider: this.id,
        scope: 'global',
        directory: path.join(context.homeDir, '.agents', 'skills'),
      },
    ];
    const vibeProject = projectPath(context, '.vibe', 'skills');
    const sharedProject = projectPath(context, '.agents', 'skills');
    if (vibeProject) {
      directories.push({ provider: this.id, scope: 'project', directory: vibeProject });
    }
    if (sharedProject) {
      directories.push({ provider: this.id, scope: 'project', directory: sharedProject });
    }
    return directories;
  }

  private createStore(filePath: string, scope: 'global' | 'project'): McpConfigStore {
    return new TomlMcpStore(this.fs, this.logger, {
      provider: this.id,
      scope,
      filePath,
      rootKey: 'mcp_servers',
      arrayOfTables: true,
      supportsEnabledFlag: false,
      toDefinition: vibeDefinition,
      toFields: (name, definition) => vibeFields(name, definition),
    });
  }
}
