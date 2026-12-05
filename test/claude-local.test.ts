import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { McpConfigStore, ProviderContext } from '../src/application/ports';
import { McpServerService } from '../src/application/mcp-server-service';
import { NodeFileSystem } from '../src/infrastructure/fs/node-file-system';
import { createProviderAdapters } from '../src/infrastructure/providers';

const logger = {
  info(): void {},
  warn(): void {},
  error(): void {},
};

interface RawServerEntry {
  readonly type?: string;
  readonly command?: string;
  readonly args?: readonly string[];
  readonly url?: string;
}

interface RawProject {
  readonly allowedTools?: readonly string[];
  readonly mcpServers?: Readonly<Record<string, RawServerEntry>>;
  readonly disabledMcpServers?: readonly string[];
}

interface RawClaudeConfig {
  readonly numStartups?: number;
  readonly mcpServers?: Readonly<Record<string, RawServerEntry>>;
  readonly projects?: Readonly<Record<string, RawProject>>;
}

const OTHER_PROJECT = 'other-project';

describe('Claude Code local MCP scope', () => {
  let home: string;
  let workspace: string;
  let userConfig: string;
  let context: ProviderContext;
  const fs = new NodeFileSystem();

  beforeEach(async () => {
    home = await mkdtemp(path.join(os.tmpdir(), 'agent-hub-claude-local-'));
    workspace = path.join(home, 'project');
    await mkdir(workspace, { recursive: true });
    context = { homeDir: home, workspaceRoot: workspace, env: {} };
    userConfig = path.join(home, '.claude.json');
    await writeFile(userConfig, `${JSON.stringify(fixture(workspace), null, 2)}\n`, 'utf8');
  });

  afterEach(async () => {
    await rm(home, { recursive: true, force: true });
  });

  async function readConfig(): Promise<RawClaudeConfig> {
    return JSON.parse(await readFile(userConfig, 'utf8')) as RawClaudeConfig;
  }

  /** The local-scope store: same file as user scope, but nested under `projects[<workspace>]`. */
  async function localStore(): Promise<McpConfigStore> {
    const adapter = createProviderAdapters(fs, logger).find(
      (candidate) => candidate.id === 'claude-code',
    );
    if (!adapter) {
      throw new Error('Claude Code adapter is missing.');
    }
    const store = (await adapter.mcpStores(context)).find(
      (candidate) => candidate.scope === 'project' && candidate.filePath === userConfig,
    );
    if (!store) {
      throw new Error('Claude Code local-scope store is missing.');
    }
    return store;
  }

  it('lists the local entry as project scope and leaves the user entry global', async () => {
    const service = new McpServerService(createProviderAdapters(fs, logger), logger);

    const { items } = await service.list(context);
    const local = items.find((item) => item.name === 'local-server');
    const user = items.find((item) => item.name === 'user-server');

    expect(local?.scope).toBe('project');
    expect(local?.filePaths).toEqual([userConfig]);
    expect(local?.providers).toEqual(['claude-code']);
    expect(user?.scope).toBe('global');
    expect(user?.filePaths).toEqual([userConfig]);
  });

  it('saves into projects[workspace].mcpServers and keeps the rest of the file', async () => {
    const store = await localStore();

    await store.save({
      name: 'added-server',
      transport: 'stdio',
      command: 'uvx',
      args: ['added'],
      env: {},
      enabled: true,
    });

    const config = await readConfig();
    const project = config.projects?.[workspace];

    expect(project?.mcpServers?.['added-server']).toEqual({
      type: 'stdio',
      command: 'uvx',
      args: ['added'],
    });
    expect(project?.mcpServers?.['local-server']).toEqual({
      type: 'stdio',
      command: 'npx',
      args: ['local'],
    });
    expect(project?.allowedTools).toEqual(['Read']);
    expect(config.mcpServers?.['user-server']).toEqual({
      type: 'stdio',
      command: 'npx',
      args: ['user'],
    });
    expect(config.projects?.[OTHER_PROJECT]?.mcpServers?.['other-server']).toEqual({
      type: 'http',
      url: 'https://example.com/mcp',
    });
    expect(config.numStartups).toBe(7);
  });

  it('removes only the local entry', async () => {
    const store = await localStore();

    await store.remove('local-server');

    const config = await readConfig();
    const project = config.projects?.[workspace];

    expect(project?.mcpServers?.['local-server']).toBeUndefined();
    expect(Object.keys(project?.mcpServers ?? {})).toEqual([]);
    expect(project?.allowedTools).toEqual(['Read']);
    expect(config.mcpServers?.['user-server']).toBeDefined();
    expect(config.projects?.[OTHER_PROJECT]?.mcpServers?.['other-server']).toBeDefined();
    expect(config.numStartups).toBe(7);
  });

  it('records a disabled local server in projects[workspace].disabledMcpServers', async () => {
    const store = await localStore();

    await store.setEnabled('local-server', false);
    expect((await readConfig()).projects?.[workspace]?.disabledMcpServers).toEqual([
      'local-server',
    ]);

    await store.setEnabled('local-server', true);
    expect((await readConfig()).projects?.[workspace]?.disabledMcpServers).toEqual([]);
  });
});

function fixture(workspacePath: string): RawClaudeConfig {
  return {
    numStartups: 7,
    mcpServers: {
      'user-server': { type: 'stdio', command: 'npx', args: ['user'] },
    },
    projects: {
      [workspacePath]: {
        allowedTools: ['Read'],
        mcpServers: {
          'local-server': { type: 'stdio', command: 'npx', args: ['local'] },
        },
      },
      [OTHER_PROJECT]: {
        mcpServers: {
          'other-server': { type: 'http', url: 'https://example.com/mcp' },
        },
      },
    },
  };
}
