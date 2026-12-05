import path from 'node:path';

import type {
  FileSystemPort,
  LoggerPort,
  McpConfigStore,
  ProviderAdapter,
  ProviderContext,
  SkillDirectory,
} from '../../application/ports';
import { JsonMcpStore } from './json-store';
import { projectPath, resolveHome } from './paths';

/**
 * GitHub Copilot reads its native MCP configuration from `$COPILOT_HOME/mcp-config.json`
 * (default `~/.copilot/mcp-config.json`) and from `.mcp.json` in the workspace root. Both use a
 * top-level `mcpServers` object.
 *
 * The VS Code Local harness keeps its own project file in `.vscode/mcp.json` with a top-level
 * `servers` object. It is a non-primary store: existing entries are listed and edited, but new
 * servers are never created there, so the CLI harness keeps its single project file.
 */
export class CopilotAdapter implements ProviderAdapter {
  readonly id = 'copilot' as const;
  readonly label = 'GitHub Copilot';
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
    const copilotHome = resolveHome(context, 'COPILOT_HOME', '.copilot');
    const stores: McpConfigStore[] = [
      new JsonMcpStore(this.fs, this.logger, {
        provider: this.id,
        scope: 'global',
        filePath: path.join(copilotHome, 'mcp-config.json'),
        rootKey: 'mcpServers',
        stdioType: 'local',
      }),
    ];

    const projectConfig = projectPath(context, '.mcp.json');
    if (projectConfig) {
      stores.push(
        new JsonMcpStore(this.fs, this.logger, {
          provider: this.id,
          scope: 'project',
          filePath: projectConfig,
          rootKey: 'mcpServers',
        }),
      );
    }

    const editorConfig = projectPath(context, '.vscode', 'mcp.json');
    if (editorConfig) {
      stores.push(
        new JsonMcpStore(this.fs, this.logger, {
          provider: this.id,
          scope: 'project',
          filePath: editorConfig,
          rootKey: 'servers',
          stdioType: 'stdio',
          primary: false,
        }),
      );
    }
    return stores;
  }

  skillDirectories(context: ProviderContext): SkillDirectory[] {
    const directories: SkillDirectory[] = [
      {
        provider: this.id,
        scope: 'global',
        directory: path.join(context.homeDir, '.copilot', 'skills'),
      },
    ];
    const projectSkills = projectPath(context, '.github', 'skills');
    if (projectSkills) {
      directories.push({ provider: this.id, scope: 'project', directory: projectSkills });
    }
    return directories;
  }
}
