import path from 'node:path';

import type {
  FileSystemPort,
  LoggerPort,
  McpConfigStore,
  ProviderAdapter,
  ProviderContext,
  SkillDirectory,
} from '../../application/ports';
import { codexDefinition, codexFields } from './mcp-fields';
import { projectPath, resolveHome } from './paths';
import { TomlMcpStore } from './toml-store';

export class CodexAdapter implements ProviderAdapter {
  readonly id = 'codex' as const;
  readonly label = 'OpenAI Codex';
  readonly capabilities = {
    mcpServers: true,
    skills: true,
    toggleMcpServer: true,
    httpTransport: true,
  };

  constructor(
    private readonly fs: FileSystemPort,
    private readonly logger: LoggerPort,
  ) {}

  async mcpStores(context: ProviderContext): Promise<McpConfigStore[]> {
    const codexHome = resolveHome(context, 'CODEX_HOME', '.codex');
    const stores: McpConfigStore[] = [
      this.createStore(path.join(codexHome, 'config.toml'), 'global'),
    ];
    const projectConfig = projectPath(context, '.codex', 'config.toml');
    if (projectConfig) {
      stores.push(this.createStore(projectConfig, 'project'));
    }
    return stores;
  }

  skillDirectories(context: ProviderContext): SkillDirectory[] {
    const directories: SkillDirectory[] = [
      {
        provider: this.id,
        scope: 'global',
        directory: path.join(context.homeDir, '.agents', 'skills'),
      },
    ];
    const projectSkills = projectPath(context, '.agents', 'skills');
    if (projectSkills) {
      directories.push({ provider: this.id, scope: 'project', directory: projectSkills });
    }
    return directories;
  }

  private createStore(filePath: string, scope: 'global' | 'project'): McpConfigStore {
    return new TomlMcpStore(this.fs, this.logger, {
      provider: this.id,
      scope,
      filePath,
      rootKey: 'mcp_servers',
      arrayOfTables: false,
      supportsEnabledFlag: true,
      toDefinition: codexDefinition,
      toFields: (name, definition) => codexFields(name, definition),
    });
  }
}
