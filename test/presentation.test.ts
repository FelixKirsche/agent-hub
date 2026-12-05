import { describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';

import { currentSelection } from '../src/presentation/context';
import {
  McpServersTreeProvider,
  ProvidersTreeProvider,
  SkillsTreeProvider,
} from '../src/presentation/trees';

vi.mock('vscode', () => {
  class EventEmitter<T> {
    private readonly listeners = new Set<(value: T) => void>();
    readonly event = (listener: (value: T) => void): { dispose(): void } => {
      this.listeners.add(listener);
      return { dispose: () => this.listeners.delete(listener) };
    };
    fire(value: T): void {
      for (const listener of this.listeners) {
        listener(value);
      }
    }
    dispose(): void {
      this.listeners.clear();
    }
  }

  class TreeItem {
    description?: string;
    tooltip?: string;
    contextValue?: string;
    iconPath?: unknown;
    command?: unknown;
    constructor(
      readonly label: string,
      readonly collapsibleState: number,
    ) {}
  }

  return {
    EventEmitter,
    TreeItem,
    TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
    ThemeIcon: class {
      constructor(readonly id: string) {}
    },
    Uri: { file: (filePath: string) => ({ fsPath: filePath, scheme: 'file' }) },
    FileType: { File: 1, Directory: 2 },
    workspace: {
      workspaceFolders: undefined,
      getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback }),
    },
  };
});

type Adapter = import('../src/application/ports').ProviderAdapter;
type HubState = import('../src/presentation/hub-state').HubState;
type HubSnapshot = import('../src/presentation/hub-state').HubSnapshot;

const adapters: Adapter[] = [
  {
    id: 'codex',
    label: 'OpenAI Codex',
    capabilities: { mcpServers: true, skills: true, toggleMcpServer: true, httpTransport: true },
    mcpStores: async () => [
      {
        provider: 'codex',
        scope: 'global',
        filePath: '/home/.codex/config.toml',
        list: async () => [],
        save: async () => {},
        remove: async () => {},
        setEnabled: async () => {},
      },
    ],
    skillDirectories: () => [
      { provider: 'codex', scope: 'global', directory: '/home/.agents/skills' },
    ],
  },
];

function stubAdapter(id: Adapter['id'], label: string): Adapter {
  return {
    id,
    label,
    capabilities: { mcpServers: true, skills: true, toggleMcpServer: false, httpTransport: true },
    mcpStores: async () => [],
    skillDirectories: () => [],
  };
}

const labels: Adapter[] = [
  ...adapters,
  stubAdapter('claude-code', 'Claude Code'),
  stubAdapter('copilot', 'GitHub Copilot'),
  stubAdapter('mistral-vibe', 'Mistral Vibe'),
];

function stateWith(snapshot: Partial<HubSnapshot>): HubState {
  return {
    data: { servers: [], skills: [], warnings: [], ...snapshot },
    onDidChange: () => ({ dispose: () => {} }),
  } as unknown as HubState;
}

describe('MCP servers tree', () => {
  const server = {
    name: 'playwright',
    scope: 'project' as const,
    definition: {
      name: 'playwright',
      transport: 'stdio' as const,
      command: 'npx',
      args: ['-y', 'server'],
      env: { API_TOKEN: 'secret-value' },
      enabled: true,
    },
    providers: ['claude-code' as const],
    filePaths: ['/repo/.mcp.json'],
    toggleable: false,
  };

  it('groups servers by scope', () => {
    const tree = new McpServersTreeProvider(stateWith({ servers: [server] }), labels);
    const roots = tree.getChildren();
    expect(roots.map((node) => (node.kind === 'scope' ? node.scope : node.kind))).toEqual(
      currentSelection().scopes,
    );

    const project = roots.find((node) => node.kind === 'scope' && node.scope === 'project');
    expect(tree.getChildren(project)).toHaveLength(1);
  });

  it('shows providers and never the environment values', () => {
    const tree = new McpServersTreeProvider(stateWith({ servers: [server] }), labels);
    const item = tree.getTreeItem({ kind: 'server', server }) as vscode.TreeItem & {
      tooltip: string;
      contextValue: string;
    };

    expect(item.description).toContain('Claude Code');
    expect(item.contextValue).toBe('mcpServer');
    expect(item.tooltip).toContain('Environment: API_TOKEN');
    expect(item.tooltip).not.toContain('secret-value');
  });

  it('marks toggleable servers for the context menu', () => {
    const tree = new McpServersTreeProvider(stateWith({ servers: [server] }), labels);
    const item = tree.getTreeItem({ kind: 'server', server: { ...server, toggleable: true } });
    expect(item.contextValue).toBe('mcpServer.toggleable');
  });
});

describe('skills tree', () => {
  const skill = {
    name: 'review',
    description: 'Review code',
    scope: 'project' as const,
    providers: ['claude-code' as const, 'copilot' as const],
    locations: [
      {
        directory: '/repo/.claude/skills/review',
        skillFile: '/repo/.claude/skills/review/SKILL.md',
        providers: ['claude-code' as const],
      },
      {
        directory: '/repo/.github/skills/review',
        skillFile: '/repo/.github/skills/review/SKILL.md',
        providers: ['copilot' as const],
      },
    ],
  };

  it('lists locations as children and shows the providers', () => {
    const tree = new SkillsTreeProvider(stateWith({ skills: [skill] }), labels);
    const project = tree
      .getChildren()
      .find((node) => node.kind === 'scope' && node.scope === 'project');
    const skills = tree.getChildren(project);
    expect(skills).toHaveLength(1);

    const item = tree.getTreeItem(skills[0]!);
    expect(item.description).toBe('Claude Code, GitHub Copilot');

    const locations = tree.getChildren(skills[0]);
    expect(locations).toHaveLength(2);
  });
});

describe('providers tree', () => {
  it('groups servers, skills and configuration per provider', async () => {
    const tree = new ProvidersTreeProvider(stateWith({}), adapters);
    const providers = await tree.getChildren();
    expect(providers).toHaveLength(1);

    const groups = await tree.getChildren(providers[0]);
    expect(groups.map((node) => (node.kind === 'providerGroup' ? node.label : node.kind))).toEqual([
      'MCP Servers',
      'Skills',
      'Configuration',
    ]);

    const configuration = await tree.getChildren(groups[2]);
    expect(
      configuration.map((node) => (node.kind === 'config' ? node.filePath : node.kind)),
    ).toContain('/home/.codex/config.toml');
  });
});
