import * as vscode from 'vscode';

import { McpServerService } from './application/mcp-server-service';
import { SkillService } from './application/skill-service';
import { NodeFileSystem } from './infrastructure/fs/node-file-system';
import { createProviderAdapters } from './infrastructure/providers';
import { registerCommands } from './presentation/commands';
import { currentContext } from './presentation/context';
import { HubState } from './presentation/hub-state';
import { OutputLogger } from './presentation/output';
import {
  McpServersTreeProvider,
  ProvidersTreeProvider,
  SkillsTreeProvider,
} from './presentation/trees';
import { ConfigWatchers } from './presentation/watchers';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const logger = new OutputLogger();
  const fs = new NodeFileSystem();
  const adapters = createProviderAdapters(fs, logger);
  const services = {
    mcpServers: new McpServerService(adapters, logger),
    skills: new SkillService(adapters, fs, logger),
    adapters,
  };

  const state = new HubState(services, logger);
  const mcpTree = new McpServersTreeProvider(state, adapters);
  const skillsTree = new SkillsTreeProvider(state, adapters);
  const providersTree = new ProvidersTreeProvider(state, adapters);

  const watchers = new ConfigWatchers(
    adapters,
    fs,
    () => {
      void state.refresh();
    },
    logger,
  );

  context.subscriptions.push(
    logger,
    state,
    mcpTree,
    skillsTree,
    providersTree,
    watchers,
    vscode.window.createTreeView('agentHub.mcpServers', {
      treeDataProvider: mcpTree,
      showCollapseAll: true,
    }),
    vscode.window.createTreeView('agentHub.skills', {
      treeDataProvider: skillsTree,
      showCollapseAll: true,
    }),
    vscode.window.createTreeView('agentHub.providers', {
      treeDataProvider: providersTree,
      showCollapseAll: true,
    }),
    ...registerCommands(services, state, logger),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      void restart();
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('agentHub')) {
        void restart();
      }
    }),
  );

  async function restart(): Promise<void> {
    await watchers.rebuild(currentContext());
    await state.refresh();
  }

  await watchers.rebuild(currentContext());
  await state.refresh();
  logger.info('agent-hub activated.');
}

export function deactivate(): void {
  // Everything is registered through context.subscriptions and disposed by VS Code.
}
