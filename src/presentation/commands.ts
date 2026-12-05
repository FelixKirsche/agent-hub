import * as vscode from 'vscode';

import type { LoggerPort, ProviderAdapter } from '../application/ports';
import type { HubServices, HubState } from './hub-state';
import type { McpServer, Skill } from '../domain/model';
import { AgentHubError, errorMessage } from '../domain/errors';
import { currentContext, confirmDestructiveActions } from './context';
import type { HubNode } from './trees';
import { askMcpServerDraft, askProviders, askScope, askSkillDraft, confirmDelete } from './wizard';

export function registerCommands(
  services: HubServices,
  state: HubState,
  logger: LoggerPort,
): vscode.Disposable[] {
  const adapters = services.adapters;

  return [
    command('agentHub.refresh', () => state.refresh()),

    command('agentHub.addMcpServer', async () => {
      const scope = await askScope();
      if (!scope) {
        return;
      }
      const draft = await askMcpServerDraft();
      if (!draft) {
        return;
      }
      const providers = await askProviders(adapters);
      if (!providers) {
        return;
      }
      await services.mcpServers.save(currentContext(), {
        name: draft.name,
        scope,
        providers,
        definition: draft.definition,
      });
      await state.refresh();
      void vscode.window.showInformationMessage(`MCP server "${draft.name}" added.`);
    }),

    command('agentHub.editMcpServer', async (argument) => {
      const server = serverOf(argument);
      if (!server) {
        return;
      }
      const draft = await askMcpServerDraft({ name: server.name, definition: server.definition });
      if (!draft) {
        return;
      }
      await services.mcpServers.update(currentContext(), server, draft.definition, draft.name);
      await state.refresh();
      void vscode.window.showInformationMessage(`MCP server "${draft.name}" updated.`);
    }),

    command('agentHub.deleteMcpServer', async (argument) => {
      const server = serverOf(argument);
      if (!server) {
        return;
      }
      if (
        confirmDestructiveActions() &&
        !(await confirmDelete(`MCP server "${server.name}"`, server.filePaths))
      ) {
        return;
      }
      await services.mcpServers.remove(currentContext(), server);
      await state.refresh();
      void vscode.window.showInformationMessage(`MCP server "${server.name}" removed.`);
    }),

    command('agentHub.toggleMcpServer', async (argument) => {
      const server = serverOf(argument);
      if (!server) {
        return;
      }
      const enabled = !server.definition.enabled;
      await services.mcpServers.setEnabled(currentContext(), server, enabled);
      await state.refresh();
      void vscode.window.showInformationMessage(
        `MCP server "${server.name}" ${enabled ? 'enabled' : 'disabled'}.`,
      );
    }),

    command('agentHub.openMcpConfig', async (argument) => {
      const node = argument as HubNode | undefined;
      const filePath =
        node?.kind === 'server'
          ? node.server.filePaths[0]
          : node?.kind === 'scope'
            ? node.files[0]
            : undefined;
      if (!filePath) {
        void vscode.window.showWarningMessage(
          'No configuration file found for this selection yet.',
        );
        return;
      }
      await openPath(filePath);
    }),

    command('agentHub.addSkill', async () => {
      const scope = await askScope();
      if (!scope) {
        return;
      }
      const draft = await askSkillDraft();
      if (!draft) {
        return;
      }
      const providers = await askProviders(adapters);
      if (!providers) {
        return;
      }
      const created = await services.skills.create(currentContext(), {
        ...draft,
        scope,
        providers,
      });
      await state.refresh();
      const first = created[0];
      if (first) {
        await openPath(first);
      }
      void vscode.window.showInformationMessage(`Skill "${draft.name}" created.`);
    }),

    command('agentHub.editSkill', async (argument) => {
      const skill = skillOf(argument);
      if (!skill) {
        return;
      }
      const document = await services.skills.readDocument(skill);
      await openPath(document.filePath);
    }),

    command('agentHub.deleteSkill', async (argument) => {
      const skill = skillOf(argument);
      if (!skill) {
        return;
      }
      const directories = skill.locations.map((location) => location.directory);
      if (
        confirmDestructiveActions() &&
        !(await confirmDelete(`skill "${skill.name}"`, directories))
      ) {
        return;
      }
      await services.skills.remove(skill);
      await state.refresh();
      void vscode.window.showInformationMessage(`Skill "${skill.name}" removed.`);
    }),

    command('agentHub.syncSkill', async (argument) => {
      const skill = skillOf(argument);
      if (!skill) {
        return;
      }
      const candidates = adapters.filter(
        (adapter) => adapter.capabilities.skills && !skill.providers.includes(adapter.id),
      );
      if (candidates.length === 0) {
        void vscode.window.showInformationMessage(
          `Skill "${skill.name}" is already available for every supported provider.`,
        );
        return;
      }
      const providers = await askProviders(candidates);
      if (!providers) {
        return;
      }
      const result = await services.skills.sync(currentContext(), skill, providers);
      await state.refresh();
      void vscode.window.showInformationMessage(
        `Skill "${skill.name}" synced: ${result.copied.length} copied, ${result.skipped.length} already present.`,
      );
    }),

    command('agentHub.openSkillFolder', async (argument) => {
      const skill = skillOf(argument);
      const location = skill?.locations[0];
      if (!location) {
        return;
      }
      await openPath(location.directory);
    }),

    command('agentHub.openProviderConfig', async (argument) => {
      const node = argument as HubNode | undefined;
      const adapter = adapterOf(node);
      if (!adapter) {
        return;
      }
      if (node?.kind === 'config') {
        await openPath(node.filePath);
        return;
      }
      const stores = await adapter.mcpStores(currentContext());
      const filePath =
        stores.find((store) => store.scope === 'project')?.filePath ?? stores[0]?.filePath;
      if (!filePath) {
        void vscode.window.showWarningMessage(
          `No configuration file known for ${adapter.label} in this workspace.`,
        );
        return;
      }
      await openPath(filePath);
    }),
  ];

  function command(id: string, handler: (...args: unknown[]) => Promise<void>): vscode.Disposable {
    return vscode.commands.registerCommand(id, async (...args: unknown[]) => {
      try {
        await handler(...args);
      } catch (error) {
        if (error instanceof AgentHubError) {
          logger.warn(`${id}: ${error.message}`);
          void vscode.window.showErrorMessage(`agent-hub: ${error.message}`);
          return;
        }
        logger.error(`${id} failed`, error);
        void vscode.window.showErrorMessage(`agent-hub: ${errorMessage(error)}`);
      }
    });
  }
}

async function openPath(filePath: string): Promise<void> {
  const uri = vscode.Uri.file(filePath);
  try {
    const stats = await vscode.workspace.fs.stat(uri);
    if ((stats.type & vscode.FileType.Directory) !== 0) {
      await vscode.commands.executeCommand('revealFileInOS', uri);
      return;
    }
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
  } catch {
    void vscode.window.showWarningMessage(`File does not exist: ${filePath}`);
  }
}

function serverOf(argument: unknown): McpServer | undefined {
  const node = argument as HubNode | undefined;
  return node?.kind === 'server' ? node.server : undefined;
}

function skillOf(argument: unknown): Skill | undefined {
  const node = argument as HubNode | undefined;
  return node?.kind === 'skill' ? node.skill : undefined;
}

function adapterOf(node: HubNode | undefined): ProviderAdapter | undefined {
  if (node?.kind === 'provider') {
    return node.adapter;
  }
  if (node?.kind === 'providerGroup') {
    return node.adapter;
  }
  return undefined;
}
