import path from 'node:path';

import type {
  FileSystemPort,
  LoggerPort,
  McpConfigStore,
  ProviderAdapter,
  ProviderContext,
  SkillDirectory,
} from '../../application/ports';
import { DisabledListToggleWriter, JsonMcpStore } from './json-store';
import { projectPath } from './paths';

/**
 * Claude Code keeps MCP servers in `~/.claude.json` (user scope), in the same file under
 * `projects[<project>].mcpServers` (local scope) and in `.mcp.json` (project scope). Disabled
 * servers are recorded per project in `~/.claude.json`; project-scoped servers use the approval
 * list in `.claude/settings.local.json`.
 */
export class ClaudeCodeAdapter implements ProviderAdapter {
  readonly id = 'claude-code' as const;
  readonly label = 'Claude Code';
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
    const userConfig = path.join(context.homeDir, '.claude.json');
    const workspaceRoot = context.workspaceRoot;
    const stores: McpConfigStore[] = [];

    stores.push(
      new JsonMcpStore(this.fs, this.logger, {
        provider: this.id,
        scope: 'global',
        filePath: userConfig,
        rootKey: 'mcpServers',
        toggle: workspaceRoot
          ? new DisabledListToggleWriter(this.fs, userConfig, [
              'projects',
              workspaceRoot,
              'disabledMcpServers',
            ])
          : undefined,
      }),
    );

    if (workspaceRoot) {
      stores.push(
        new JsonMcpStore(this.fs, this.logger, {
          provider: this.id,
          scope: 'project',
          filePath: userConfig,
          rootKey: 'mcpServers',
          rootPointer: ['projects', workspaceRoot, 'mcpServers'],
          primary: false,
          toggle: new DisabledListToggleWriter(this.fs, userConfig, [
            'projects',
            workspaceRoot,
            'disabledMcpServers',
          ]),
        }),
      );
    }

    const projectConfig = projectPath(context, '.mcp.json');
    if (projectConfig && workspaceRoot) {
      stores.push(
        new JsonMcpStore(this.fs, this.logger, {
          provider: this.id,
          scope: 'project',
          filePath: projectConfig,
          rootKey: 'mcpServers',
          toggle: new DisabledListToggleWriter(
            this.fs,
            path.join(workspaceRoot, '.claude', 'settings.local.json'),
            ['disabledMcpjsonServers'],
          ),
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
        directory: path.join(context.homeDir, '.claude', 'skills'),
      },
    ];
    const projectSkills = projectPath(context, '.claude', 'skills');
    if (projectSkills) {
      directories.push({ provider: this.id, scope: 'project', directory: projectSkills });
    }
    return directories;
  }
}
