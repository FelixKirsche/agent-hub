import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { McpConfigStore, ProviderAdapter, ProviderContext } from '../src/application/ports';
import { McpServerService } from '../src/application/mcp-server-service';
import { NodeFileSystem } from '../src/infrastructure/fs/node-file-system';
import { createProviderAdapters } from '../src/infrastructure/providers';
import { JsonConfigFile } from '../src/infrastructure/config/json-config';

const logger = {
  messages: [] as string[],
  info(): void {},
  warn(message: string): void {
    this.messages.push(message);
  },
  error(): void {},
};

/** Project file of the VS Code Local harness: `servers`, `inputs` and comments. */
function editorConfig(): string {
  return [
    '{',
    '  // Managed by VS Code; keep this comment.',
    '  "servers": {',
    '    "playwright": { "type": "stdio", "command": "npx", "args": ["x"] },',
    '    "remote": { "type": "http", "url": "https://example.com/mcp" }',
    '  },',
    '  "inputs": [',
    '    { "id": "token", "type": "promptString", "description": "Token" }',
    '  ]',
    '}',
    '',
  ].join('\n');
}

describe('Copilot editor-managed project configuration', () => {
  let home: string;
  let workspace: string;
  let context: ProviderContext;
  let editorPath: string;
  let projectPath: string;
  const fs = new NodeFileSystem();

  beforeEach(async () => {
    home = await mkdtemp(path.join(os.tmpdir(), 'agent-hub-legacy-'));
    workspace = path.join(home, 'project');
    await mkdir(path.join(workspace, '.vscode'), { recursive: true });
    context = { homeDir: home, workspaceRoot: workspace, env: {} };
    editorPath = path.join(workspace, '.vscode', 'mcp.json');
    projectPath = path.join(workspace, '.mcp.json');
    logger.messages = [];
  });

  afterEach(async () => {
    await rm(home, { recursive: true, force: true });
  });

  function copilotAdapter(): ProviderAdapter {
    const adapter = createProviderAdapters(fs, logger).find((item) => item.id === 'copilot');
    if (!adapter) {
      throw new Error('Copilot adapter is not registered');
    }
    return adapter;
  }

  async function editorStore(): Promise<McpConfigStore> {
    const stores = await copilotAdapter().mcpStores(context);
    const store = stores.find((item) => item.filePath === editorPath);
    if (!store) {
      throw new Error('Copilot does not manage .vscode/mcp.json');
    }
    return store;
  }

  async function servers(): Promise<Record<string, Record<string, unknown>>> {
    const value = await new JsonConfigFile(fs, editorPath).valueAt(['servers']);
    return value as Record<string, Record<string, unknown>>;
  }

  it('lists every server of the editor file in project scope', async () => {
    await writeFile(editorPath, editorConfig(), 'utf8');
    const store = await editorStore();
    expect(store.scope).toBe('project');

    const listed = await new McpServerService(createProviderAdapters(fs, logger), logger).list(
      context,
    );

    expect(listed.items.map((item) => item.name)).toEqual(['playwright', 'remote']);
    expect(listed.items.every((item) => item.scope === 'project')).toBe(true);
    expect(listed.items[0]?.definition).toMatchObject({
      transport: 'stdio',
      command: 'npx',
      args: ['x'],
    });
    expect(listed.items[1]?.definition).toMatchObject({
      transport: 'http',
      url: 'https://example.com/mcp',
    });
  });

  it('adds a new server under servers and keeps inputs, entries and comments', async () => {
    await writeFile(editorPath, editorConfig(), 'utf8');

    await (
      await editorStore()
    ).save({
      name: 'memory',
      transport: 'stdio',
      command: 'uvx',
      args: ['mcp-server-memory'],
      env: {},
      enabled: true,
    });

    const text = await readFile(editorPath, 'utf8');
    expect(text).toContain('// Managed by VS Code; keep this comment.');
    expect(text).toContain('"inputs"');

    const parsed = await servers();
    expect(Object.keys(parsed)).toEqual(['playwright', 'remote', 'memory']);
    expect(parsed.playwright).toMatchObject({ type: 'stdio', command: 'npx', args: ['x'] });
    expect(parsed.memory).toMatchObject({
      type: 'stdio',
      command: 'uvx',
      args: ['mcp-server-memory'],
    });
    expect(parsed.remote).toMatchObject({ type: 'http', url: 'https://example.com/mcp' });

    const inputs = await new JsonConfigFile(fs, editorPath).valueAt(['inputs']);
    expect(inputs).toHaveLength(1);
  });

  it('removes only the named server and keeps the rest of the file', async () => {
    await writeFile(editorPath, editorConfig(), 'utf8');

    await (await editorStore()).remove('remote');

    const text = await readFile(editorPath, 'utf8');
    expect(text).toContain('// Managed by VS Code; keep this comment.');
    expect(text).toContain('"inputs"');

    const parsed = await servers();
    expect(Object.keys(parsed)).toEqual(['playwright']);
    expect(parsed.playwright).toMatchObject({ type: 'stdio', command: 'npx', args: ['x'] });
    await expect((await editorStore()).remove('remote')).rejects.toThrow(/not found/i);
  });

  it('does not create the editor file when a project server is saved', async () => {
    await new McpServerService(createProviderAdapters(fs, logger), logger).save(context, {
      name: 'playwright',
      scope: 'project',
      providers: ['copilot'],
      definition: { transport: 'stdio', command: 'npx', args: ['-y', 'server'], env: {} },
    });

    expect(await fs.exists(projectPath)).toBe(true);
    expect(await fs.exists(editorPath)).toBe(false);
  });

  it('merges the same server name from .mcp.json and .vscode/mcp.json into one entry', async () => {
    await writeFile(editorPath, editorConfig(), 'utf8');
    await writeFile(
      projectPath,
      `${JSON.stringify(
        { mcpServers: { playwright: { type: 'local', command: 'npx', args: ['y'] } } },
        null,
        2,
      )}\n`,
      'utf8',
    );

    const listed = await new McpServerService(createProviderAdapters(fs, logger), logger).list(
      context,
    );
    const playwright = listed.items.filter((item) => item.name === 'playwright');

    expect(playwright).toHaveLength(1);
    // `.mcp.json` is also read by Claude Code, so both providers share the name.
    expect(playwright[0]?.providers).toContain('copilot');
    expect(playwright[0]?.filePaths).toHaveLength(2);
    expect(playwright[0]?.filePaths).toEqual(expect.arrayContaining([projectPath, editorPath]));
  });
});
