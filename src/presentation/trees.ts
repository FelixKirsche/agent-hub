import path from 'node:path';
import * as vscode from 'vscode';

import type { ProviderAdapter } from '../application/ports';
import type { McpServer, Scope, Skill, SkillLocation } from '../domain/model';
import { currentContext, currentSelection, scopeLabel } from './context';
import type { HubState } from './hub-state';

export type HubNode =
  | {
      readonly kind: 'scope';
      readonly scope: Scope;
      readonly count: number;
      readonly files: readonly string[];
    }
  | { readonly kind: 'server'; readonly server: McpServer }
  | { readonly kind: 'skill'; readonly skill: Skill }
  | { readonly kind: 'skillLocation'; readonly location: SkillLocation }
  | { readonly kind: 'provider'; readonly adapter: ProviderAdapter }
  | {
      readonly kind: 'providerGroup';
      readonly label: string;
      readonly description: string;
      readonly group: 'mcp' | 'skills' | 'config';
      readonly adapter: ProviderAdapter;
    }
  | {
      readonly kind: 'providerItem';
      readonly label: string;
      readonly description: string;
      readonly icon: string;
      readonly filePath?: string;
    }
  | {
      readonly kind: 'config';
      readonly label: string;
      readonly description: string;
      readonly filePath: string;
    };

function providerNames(
  adapterIds: readonly string[],
  adapters: readonly ProviderAdapter[],
): string {
  return adapterIds
    .map((id) => adapters.find((adapter) => adapter.id === id)?.label ?? id)
    .sort((left, right) => left.localeCompare(right))
    .join(', ');
}

function serverTooltip(server: McpServer, adapters: readonly ProviderAdapter[]): string {
  const lines = [
    server.name,
    `Transport: ${server.definition.transport}`,
    server.definition.transport === 'stdio'
      ? `Command: ${server.definition.command ?? ''} ${server.definition.args.join(' ')}`.trim()
      : `URL: ${server.definition.url ?? ''}`,
    `Providers: ${providerNames(server.providers, adapters)}`,
    `Scope: ${scopeLabel(server.scope)}`,
    `State: ${server.definition.enabled ? 'enabled' : 'disabled'}`,
  ];
  const envKeys = Object.keys(server.definition.env);
  if (envKeys.length > 0) {
    lines.push(`Environment: ${envKeys.join(', ')}`);
  }
  lines.push('Files:', ...server.filePaths);
  return lines.join('\n');
}

export class McpServersTreeProvider implements vscode.TreeDataProvider<HubNode>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<HubNode | undefined>();
  private readonly disposable: vscode.Disposable;

  readonly onDidChangeTreeData = this.changed.event;

  constructor(
    private readonly state: HubState,
    private readonly adapters: readonly ProviderAdapter[],
  ) {
    this.disposable = state.onDidChange(() => this.changed.fire(undefined));
  }

  getChildren(node?: HubNode): HubNode[] {
    if (!node) {
      const scopes = currentSelection().scopes ?? [];
      return scopes.map((scope) => {
        const servers = this.state.data.servers.filter((item) => item.scope === scope);
        return {
          kind: 'scope',
          scope,
          count: servers.length,
          files: [...new Set(servers.flatMap((item) => item.filePaths))],
        } satisfies HubNode;
      });
    }
    if (node.kind === 'scope') {
      return this.state.data.servers
        .filter((item) => item.scope === node.scope)
        .map((server) => ({ kind: 'server', server }) satisfies HubNode);
    }
    return [];
  }

  getTreeItem(node: HubNode): vscode.TreeItem {
    if (node.kind === 'scope') {
      const item = new vscode.TreeItem(
        scopeLabel(node.scope),
        vscode.TreeItemCollapsibleState.Expanded,
      );
      item.description = `${node.count}`;
      item.contextValue = 'scopeGroup';
      item.iconPath = new vscode.ThemeIcon(node.scope === 'global' ? 'globe' : 'root-folder');
      return item;
    }
    if (node.kind === 'server') {
      const item = new vscode.TreeItem(node.server.name, vscode.TreeItemCollapsibleState.None);
      const labels = providerNames(node.server.providers, this.adapters);
      item.description = node.server.definition.enabled ? labels : `${labels} · disabled`;
      item.tooltip = serverTooltip(node.server, this.adapters);
      item.contextValue = node.server.toggleable ? 'mcpServer.toggleable' : 'mcpServer';
      item.iconPath = new vscode.ThemeIcon(
        node.server.definition.enabled ? 'circle-filled' : 'circle-outline',
      );
      item.command = {
        command: 'agentHub.openMcpConfig',
        title: 'Open MCP Configuration',
        arguments: [node],
      };
      return item;
    }
    return new vscode.TreeItem(node.kind);
  }

  dispose(): void {
    this.disposable.dispose();
    this.changed.dispose();
  }
}

export class SkillsTreeProvider implements vscode.TreeDataProvider<HubNode>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<HubNode | undefined>();
  private readonly disposable: vscode.Disposable;

  readonly onDidChangeTreeData = this.changed.event;

  constructor(
    private readonly state: HubState,
    private readonly adapters: readonly ProviderAdapter[],
  ) {
    this.disposable = state.onDidChange(() => this.changed.fire(undefined));
  }

  getChildren(node?: HubNode): HubNode[] {
    if (!node) {
      return (currentSelection().scopes ?? []).map((scope) => {
        const skills = this.state.data.skills.filter((item) => item.scope === scope);
        return {
          kind: 'scope',
          scope,
          count: skills.length,
          files: [
            ...new Set(
              skills.flatMap((item) => item.locations.map((location) => location.directory)),
            ),
          ],
        } satisfies HubNode;
      });
    }
    if (node.kind === 'scope') {
      return this.state.data.skills
        .filter((item) => item.scope === node.scope)
        .map((skill) => ({ kind: 'skill', skill }) satisfies HubNode);
    }
    if (node.kind === 'skill') {
      return node.skill.locations.map(
        (location) => ({ kind: 'skillLocation', location }) satisfies HubNode,
      );
    }
    return [];
  }

  getTreeItem(node: HubNode): vscode.TreeItem {
    if (node.kind === 'scope') {
      const item = new vscode.TreeItem(
        scopeLabel(node.scope),
        vscode.TreeItemCollapsibleState.Expanded,
      );
      item.description = `${node.count}`;
      item.contextValue = 'scopeGroup';
      item.iconPath = new vscode.ThemeIcon(node.scope === 'global' ? 'globe' : 'root-folder');
      return item;
    }
    if (node.kind === 'skill') {
      const item = new vscode.TreeItem(node.skill.name, vscode.TreeItemCollapsibleState.Collapsed);
      item.description = providerNames(node.skill.providers, this.adapters);
      item.tooltip = [
        node.skill.name,
        node.skill.description,
        `Providers: ${providerNames(node.skill.providers, this.adapters)}`,
        `Copies: ${node.skill.locations.length}`,
      ].join('\n');
      item.contextValue = 'skill';
      item.iconPath = new vscode.ThemeIcon('book');
      item.command = {
        command: 'agentHub.editSkill',
        title: 'Edit Skill',
        arguments: [node],
      };
      return item;
    }
    if (node.kind === 'skillLocation') {
      const item = new vscode.TreeItem(
        node.location.directory,
        vscode.TreeItemCollapsibleState.None,
      );
      item.description = providerNames(node.location.providers, this.adapters);
      item.contextValue = 'skillLocation';
      item.iconPath = new vscode.ThemeIcon('folder');
      return item;
    }
    return new vscode.TreeItem(node.kind);
  }

  dispose(): void {
    this.disposable.dispose();
    this.changed.dispose();
  }
}

export class ProvidersTreeProvider implements vscode.TreeDataProvider<HubNode>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<HubNode | undefined>();
  private readonly disposable: vscode.Disposable;

  readonly onDidChangeTreeData = this.changed.event;

  constructor(
    private readonly state: HubState,
    private readonly adapters: readonly ProviderAdapter[],
  ) {
    this.disposable = state.onDidChange(() => this.changed.fire(undefined));
  }

  getChildren(node?: HubNode): Promise<HubNode[]> {
    if (!node) {
      const enabled = currentSelection().providers;
      return Promise.resolve(
        this.adapters
          .filter((adapter) => !enabled || enabled.includes(adapter.id))
          .map((adapter) => ({ kind: 'provider', adapter }) satisfies HubNode),
      );
    }
    if (node.kind === 'provider') {
      return Promise.resolve([
        this.group(node.adapter, 'mcp', 'MCP Servers'),
        this.group(node.adapter, 'skills', 'Skills'),
        this.group(node.adapter, 'config', 'Configuration'),
      ]);
    }
    if (node.kind === 'providerGroup') {
      return this.groupChildren(node);
    }
    return Promise.resolve([]);
  }

  getTreeItem(node: HubNode): vscode.TreeItem {
    if (node.kind === 'provider') {
      const item = new vscode.TreeItem(
        node.adapter.label,
        vscode.TreeItemCollapsibleState.Expanded,
      );
      item.description = 'MCP · Skills';
      item.contextValue = 'provider';
      item.iconPath = new vscode.ThemeIcon('plug');
      return item;
    }
    if (node.kind === 'providerGroup') {
      const item = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.Expanded);
      item.description = node.description;
      item.contextValue = 'providerGroup';
      return item;
    }
    if (node.kind === 'config') {
      const item = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.None);
      item.description = node.description;
      item.contextValue = 'configFile';
      item.iconPath = new vscode.ThemeIcon('go-to-file');
      item.tooltip = node.filePath;
      item.command = {
        command: 'agentHub.openProviderConfig',
        title: 'Open Configuration',
        arguments: [node],
      };
      return item;
    }
    if (node.kind === 'providerItem') {
      const item = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.None);
      item.description = node.description;
      item.contextValue = 'providerItem';
      item.iconPath = new vscode.ThemeIcon(node.icon);
      item.tooltip = node.filePath;
      return item;
    }
    return new vscode.TreeItem(node.kind);
  }

  private group(
    adapter: ProviderAdapter,
    group: 'mcp' | 'skills' | 'config',
    label: string,
  ): HubNode {
    const count =
      group === 'mcp'
        ? this.state.data.servers.filter((server) => server.providers.includes(adapter.id)).length
        : group === 'skills'
          ? this.state.data.skills.filter((skill) => skill.providers.includes(adapter.id)).length
          : 0;
    return {
      kind: 'providerGroup',
      label,
      description: group === 'config' ? '' : `${count}`,
      group,
      adapter,
    };
  }

  private async groupChildren(
    node: Extract<HubNode, { kind: 'providerGroup' }>,
  ): Promise<HubNode[]> {
    if (node.group === 'mcp') {
      return this.state.data.servers
        .filter((server) => server.providers.includes(node.adapter.id))
        .map((server) => ({
          kind: 'providerItem',
          label: server.name,
          description: `${server.scope} · ${server.definition.transport}`,
          icon: server.definition.enabled ? 'circle-filled' : 'circle-outline',
          filePath: server.filePaths[0],
        }));
    }
    if (node.group === 'skills') {
      return this.state.data.skills
        .filter((skill) => skill.providers.includes(node.adapter.id))
        .map((skill) => ({
          kind: 'providerItem',
          label: skill.name,
          description: skill.scope,
          icon: 'book',
          filePath: skill.locations[0]?.directory,
        }));
    }

    const context = currentContext();
    const nodes: HubNode[] = [];
    for (const store of await node.adapter.mcpStores(context)) {
      nodes.push({
        kind: 'config',
        label: path.basename(store.filePath),
        description: store.scope,
        filePath: store.filePath,
      });
    }
    for (const directory of node.adapter.skillDirectories(context)) {
      nodes.push({
        kind: 'config',
        label: path.basename(directory.directory),
        description: directory.scope,
        filePath: directory.directory,
      });
    }
    return nodes;
  }

  dispose(): void {
    this.disposable.dispose();
    this.changed.dispose();
  }
}
