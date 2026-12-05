import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { ProviderContext } from '../src/application/ports';
import { McpServerService } from '../src/application/mcp-server-service';
import { SkillService } from '../src/application/skill-service';
import { NodeFileSystem } from '../src/infrastructure/fs/node-file-system';
import { createProviderAdapters } from '../src/infrastructure/providers';

const logger = {
  messages: [] as string[],
  info(): void {},
  warn(message: string): void {
    this.messages.push(message);
  },
  error(): void {},
};

describe('providers against real files', () => {
  let home: string;
  let workspace: string;
  let context: ProviderContext;
  const fs = new NodeFileSystem();

  beforeEach(async () => {
    home = await mkdtemp(path.join(os.tmpdir(), 'agent-hub-home-'));
    workspace = path.join(home, 'project');
    await mkdir(workspace, { recursive: true });
    context = { homeDir: home, workspaceRoot: workspace, env: {} };
    logger.messages = [];
  });

  afterEach(async () => {
    await rm(home, { recursive: true, force: true });
  });

  function services() {
    const adapters = createProviderAdapters(fs, logger);
    return {
      adapters,
      mcp: new McpServerService(adapters, logger),
      skills: new SkillService(adapters, fs, logger),
    };
  }

  it('writes Codex servers as TOML tables and toggles them through the enabled flag', async () => {
    const { mcp } = services();
    const configPath = path.join(home, '.codex', 'config.toml');
    await mkdir(path.dirname(configPath), { recursive: true });
    await writeFile(configPath, '# my codex config\nmodel = "gpt-5"\n', 'utf8');

    await mcp.save(context, {
      name: 'playwright',
      scope: 'global',
      providers: ['codex'],
      definition: {
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '@playwright/mcp@latest'],
        env: { DEBUG: '1' },
      },
    });

    const text = await readFile(configPath, 'utf8');
    expect(text).toContain('# my codex config');
    expect(text).toContain('[mcp_servers.playwright]');
    expect(text).toContain('command = "npx"');

    const listed = await mcp.list(context);
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]?.providers).toEqual(['codex']);
    expect(listed.items[0]?.toggleable).toBe(true);
    expect(listed.items[0]?.definition.env).toEqual({ DEBUG: '1' });

    await mcp.setEnabled(context, listed.items[0]!, false);
    expect(await readFile(configPath, 'utf8')).toContain('enabled = false');
    const disabled = await mcp.list(context);
    expect(disabled.items[0]?.definition.enabled).toBe(false);

    await mcp.remove(context, disabled.items[0]!);
    expect(await readFile(configPath, 'utf8')).not.toContain('mcp_servers.playwright');
    expect(await readFile(configPath, 'utf8')).toContain('# my codex config');
  });

  it('merges Claude Code and Copilot when both read the workspace .mcp.json', async () => {
    const { mcp } = services();
    await mcp.save(context, {
      name: 'playwright',
      scope: 'project',
      providers: ['claude-code', 'copilot'],
      definition: { transport: 'stdio', command: 'npx', args: ['-y', 'server'], env: {} },
    });

    const projectFile = path.join(workspace, '.mcp.json');
    const parsed = JSON.parse(await readFile(projectFile, 'utf8')) as {
      mcpServers: Record<string, unknown>;
    };
    expect(Object.keys(parsed.mcpServers)).toEqual(['playwright']);

    const listed = await mcp.list(context);
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]?.providers).toEqual(['claude-code', 'copilot']);
    expect(listed.items[0]?.filePaths).toEqual([projectFile]);
  });

  it('disables a Claude Code server through the project approval list', async () => {
    const { mcp } = services();
    await mcp.save(context, {
      name: 'fetch',
      scope: 'project',
      providers: ['claude-code'],
      definition: { transport: 'stdio', command: 'uvx', args: ['mcp-server-fetch'], env: {} },
    });

    const [server] = (await mcp.list(context)).items;
    await mcp.setEnabled(context, server!, false);

    const settings = JSON.parse(
      await readFile(path.join(workspace, '.claude', 'settings.local.json'), 'utf8'),
    ) as { disabledMcpjsonServers: string[] };
    expect(settings.disabledMcpjsonServers).toEqual(['fetch']);
  });

  it('writes Vibe servers as an array of tables and keeps other sections', async () => {
    const { mcp } = services();
    const configPath = path.join(home, '.vibe', 'config.toml');
    await mkdir(path.dirname(configPath), { recursive: true });
    await writeFile(
      configPath,
      'active_model = "mistral-large-4-0"\n\n[helpers]\ntimeout = 5\n',
      'utf8',
    );

    await mcp.save(context, {
      name: 'fetch_server',
      scope: 'global',
      providers: ['mistral-vibe'],
      definition: {
        transport: 'stdio',
        command: 'uvx',
        args: ['mcp-server-fetch'],
        env: { DEBUG: '1' },
      },
    });

    const text = await readFile(configPath, 'utf8');
    expect(text).toContain('[[mcp_servers]]');
    expect(text).toContain('name = "fetch_server"');
    expect(text).toContain('[helpers]');

    const listed = await mcp.list(context);
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]?.definition.transport).toBe('stdio');
    expect(listed.items[0]?.toggleable).toBe(false);
  });

  it('stores Copilot global servers in the native mcp-config.json', async () => {
    const { mcp } = services();
    await mcp.save(context, {
      name: 'context7',
      scope: 'global',
      providers: ['copilot'],
      definition: { transport: 'http', url: 'https://mcp.context7.com/mcp', args: [], env: {} },
    });

    const file = path.join(home, '.copilot', 'mcp-config.json');
    const parsed = JSON.parse(await readFile(file, 'utf8')) as {
      mcpServers: Record<string, { type: string; url: string }>;
    };
    expect(parsed.mcpServers.context7).toMatchObject({
      type: 'http',
      url: 'https://mcp.context7.com/mcp',
    });
  });

  it('writes Copilot stdio servers as type local and reads them back', async () => {
    const { mcp } = services();
    await mcp.save(context, {
      name: 'playwright',
      scope: 'global',
      providers: ['copilot'],
      definition: { transport: 'stdio', command: 'npx', args: ['server'], env: {} },
    });

    const file = path.join(home, '.copilot', 'mcp-config.json');
    const parsed = JSON.parse(await readFile(file, 'utf8')) as {
      mcpServers: Record<string, { type: string }>;
    };
    expect(parsed.mcpServers.playwright?.type).toBe('local');

    const listed = await mcp.list(context);
    const server = listed.items.find((item) => item.providers.includes('copilot'));
    expect(server?.definition.transport).toBe('stdio');
  });

  it('creates and syncs skills, skipping identical copies and rejecting conflicts', async () => {
    const { skills } = services();
    const created = await skills.create(context, {
      name: 'review',
      description: 'Review code',
      body: '# Review\nCheck the diff.',
      scope: 'global',
      providers: ['claude-code', 'codex'],
    });
    expect(created).toHaveLength(2);

    const listed = await skills.list(context);
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]?.providers).toEqual(['claude-code', 'codex']);
    expect(listed.items[0]?.locations).toHaveLength(2);

    const skill = listed.items[0]!;
    const firstSync = await skills.sync(context, skill, ['copilot']);
    expect(firstSync.copied).toHaveLength(1);
    expect(firstSync.skipped).toHaveLength(0);

    const afterSync = (await skills.list(context)).items[0]!;
    expect(afterSync.providers).toEqual(['claude-code', 'codex', 'copilot']);

    const secondSync = await skills.sync(context, afterSync, ['copilot']);
    expect(secondSync.copied).toHaveLength(0);
    expect(secondSync.skipped).toHaveLength(1);

    const copilotFile = path.join(home, '.copilot', 'skills', 'review', 'SKILL.md');
    await writeFile(copilotFile, '---\nname: review\ndescription: other\n---\n', 'utf8');
    await expect(skills.sync(context, afterSync, ['copilot'])).rejects.toThrow(/different content/);
  });

  it('merges the shared .agents skill directory for Codex and Vibe', async () => {
    const { skills } = services();
    await skills.create(context, {
      name: 'shared',
      description: 'Shared skill',
      body: 'Body',
      scope: 'global',
      providers: ['codex', 'mistral-vibe'],
    });

    const listed = await skills.list(context);
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]?.providers).toEqual(['codex', 'mistral-vibe']);
    expect(listed.items[0]?.locations).toHaveLength(2);
  });

  it('reports unreadable JSON configuration files as warnings', async () => {
    const { mcp } = services();
    await writeFile(path.join(workspace, '.mcp.json'), '{ "mcpServers": ', 'utf8');

    const listed = await mcp.list(context);
    expect(listed.warnings.some((warning) => warning.includes('.mcp.json'))).toBe(true);
  });

  it('reports unreadable configuration files as warnings instead of failing', async () => {
    const { mcp } = services();
    const configPath = path.join(home, '.codex', 'config.toml');
    await mkdir(path.dirname(configPath), { recursive: true });
    await writeFile(configPath, 'this is [not toml', 'utf8');

    const listed = await mcp.list(context);
    expect(listed.items).toHaveLength(0);
    expect(listed.warnings.some((warning) => warning.includes('config.toml'))).toBe(true);
  });
});
