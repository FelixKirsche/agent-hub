import * as vscode from 'vscode';

import type { ProviderAdapter } from '../application/ports';
import type { McpServerDefinition, ProviderId, Scope } from '../domain/model';
import { SCOPE_LABELS } from '../domain/model';
import {
  formatArguments,
  formatEnvironmentKeys,
  mergeHeaders,
  parseArguments,
  parseEnvironment,
  parseHeaders,
} from '../application/parsing';
import { currentContext, currentSelection } from './context';

const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export interface McpServerDraft {
  readonly name: string;
  readonly definition: Omit<McpServerDefinition, 'name'>;
}

export interface SkillDraft {
  readonly name: string;
  readonly description: string;
  readonly body: string;
}

export async function askScope(): Promise<Scope | undefined> {
  const context = currentContext();
  const available: Scope[] = context.workspaceRoot ? ['global', 'project'] : ['global'];
  if (available.length === 1) {
    return available[0];
  }

  const picked = await vscode.window.showQuickPick(
    available.map((scope) => ({
      label: SCOPE_LABELS[scope],
      description:
        scope === 'global' ? 'User-wide configuration' : 'Configuration in this workspace',
      scope,
    })),
    { title: 'Scope', placeHolder: 'Where should the entry be stored?' },
  );
  return picked?.scope;
}

/** Providers are only offered when `agentHub.enabledProviders` lists them; unset means all. */
export function filterEnabledAdapters(
  adapters: readonly ProviderAdapter[],
  enabled: readonly ProviderId[] | undefined,
): ProviderAdapter[] {
  return adapters.filter((adapter) => !enabled || enabled.includes(adapter.id));
}

export async function askProviders(
  adapters: readonly ProviderAdapter[],
  defaults?: readonly ProviderId[],
): Promise<ProviderId[] | undefined> {
  const candidates = filterEnabledAdapters(adapters, currentSelection().providers);
  if (candidates.length === 0) {
    void vscode.window.showWarningMessage(
      'No providers are enabled. Enable at least one provider in agentHub.enabledProviders.',
    );
    return undefined;
  }

  const picked = await vscode.window.showQuickPick(
    candidates.map((adapter) => ({
      label: adapter.label,
      description:
        adapter.capabilities.mcpServers || adapter.capabilities.skills ? '' : 'read only',
      provider: adapter.id,
      picked: defaults ? defaults.includes(adapter.id) : true,
    })),
    {
      title: 'Providers',
      placeHolder: 'Select the providers to write to',
      canPickMany: true,
    },
  );
  if (!picked || picked.length === 0) {
    return undefined;
  }
  return picked.map((item) => item.provider);
}

export async function askMcpServerDraft(existing?: {
  readonly name: string;
  readonly definition: McpServerDefinition;
}): Promise<McpServerDraft | undefined> {
  const name = await vscode.window.showInputBox({
    title: existing ? 'Edit MCP Server' : 'Add MCP Server',
    prompt: 'Server name',
    value: existing?.name,
    valueSelection: existing ? [0, existing.name.length] : undefined,
    validateInput: (value) =>
      NAME_PATTERN.test(value)
        ? undefined
        : 'Use letters, digits, dots, dashes and underscores; the name must not start with a dot.',
  });
  if (!name) {
    return undefined;
  }

  const transport = await vscode.window.showQuickPick(
    [
      {
        label: 'stdio',
        description: 'Local process started by the agent',
        value: 'stdio' as const,
      },
      { label: 'http', description: 'Remote server reached over HTTP', value: 'http' as const },
      {
        label: 'sse',
        description: 'Remote server reached over Server-Sent Events',
        value: 'sse' as const,
      },
    ],
    {
      title: 'Transport',
      placeHolder: 'How does the server run?',
    },
  );
  if (!transport) {
    return undefined;
  }

  let command: string | undefined;
  let args: string[] = [];
  let url: string | undefined;

  if (transport.value === 'stdio') {
    command = await vscode.window.showInputBox({
      title: 'Transport',
      prompt: 'Command that starts the server',
      value: existing?.definition.command,
      validateInput: (value) =>
        value.trim() === '' ? 'A command is required for stdio servers.' : undefined,
    });
    if (command === undefined) {
      return undefined;
    }

    const argsInput = await vscode.window.showInputBox({
      title: 'Transport',
      prompt: 'Arguments separated by spaces, quotes are supported',
      value: formatArguments(existing?.definition.args ?? []),
    });
    if (argsInput === undefined) {
      return undefined;
    }
    args = parseArguments(argsInput);
  } else {
    url = await vscode.window.showInputBox({
      title: 'Transport',
      prompt: 'Server URL',
      value: existing?.definition.url,
      validateInput: (value) => {
        if (value.trim() === '') {
          return 'A URL is required for HTTP servers.';
        }
        try {
          new URL(value);
          return undefined;
        } catch {
          return 'Enter a valid URL, for example https://example.com/mcp.';
        }
      },
    });
    if (url === undefined) {
      return undefined;
    }
  }

  const transportUnchanged = existing?.definition.transport === transport.value;

  const existingEnv = existing?.definition.env ?? {};
  const existingKeys = formatEnvironmentKeys(existingEnv);
  const envInput = await vscode.window.showInputBox({
    title: 'Environment',
    prompt: existingKeys
      ? `KEY=value, comma separated. Leave empty to keep: ${existingKeys}`
      : 'Optional: KEY=value, comma separated. Values are stored in the configuration file.',
    placeHolder: 'API_KEY=..., LOG_LEVEL=debug',
    password: false,
  });
  if (envInput === undefined) {
    return undefined;
  }

  let env: Record<string, string>;
  try {
    env =
      envInput.trim() === ''
        ? { ...existingEnv }
        : { ...existingEnv, ...parseEnvironment(envInput) };
  } catch (error) {
    void vscode.window.showErrorMessage(
      error instanceof Error ? error.message : 'Invalid environment input.',
    );
    return undefined;
  }

  // Remote transports can send headers; stdio keeps whatever the unchanged transport already had.
  let headers: Record<string, string> | undefined;
  if (transport.value === 'http' || transport.value === 'sse') {
    const existingHeaders = existing?.definition.headers ?? {};
    const existingHeaderKeys = formatEnvironmentKeys(existingHeaders);
    const headerInput = await vscode.window.showInputBox({
      title: 'Headers',
      prompt: existingHeaderKeys
        ? `Header=value, comma separated. Leave empty to keep: ${existingHeaderKeys}`
        : 'Optional: Header=value, comma separated. Values are stored in the configuration file.',
      placeHolder: 'X-Api-Key=..., Accept=application/json',
      password: false,
    });
    if (headerInput === undefined) {
      return undefined;
    }

    try {
      const merged = mergeHeaders(
        existingHeaders,
        headerInput.trim() === '' ? {} : parseHeaders(headerInput),
      );
      headers = Object.keys(merged).length > 0 ? merged : undefined;
    } catch (error) {
      void vscode.window.showErrorMessage(
        error instanceof Error ? error.message : 'Invalid header input.',
      );
      return undefined;
    }
  } else if (transportUnchanged && existing) {
    headers = existing.definition.headers ? { ...existing.definition.headers } : undefined;
  } else {
    headers = undefined;
  }

  return {
    name,
    definition: {
      transport: transport.value,
      command,
      args,
      url,
      env,
      headers,
      enabled: existing?.definition.enabled ?? true,
    },
  };
}

export async function askSkillDraft(): Promise<SkillDraft | undefined> {
  const name = await vscode.window.showInputBox({
    title: 'Create Skill',
    prompt: 'Skill name (becomes the directory name)',
    validateInput: (value) =>
      NAME_PATTERN.test(value)
        ? undefined
        : 'Use letters, digits, dots, dashes and underscores; the name must not start with a dot.',
  });
  if (!name) {
    return undefined;
  }

  const description = await vscode.window.showInputBox({
    title: 'Create Skill',
    prompt: 'Short description that tells the agent when to use the skill',
    validateInput: (value) => (value.trim() === '' ? 'A description is required.' : undefined),
  });
  if (description === undefined) {
    return undefined;
  }

  const body = await vscode.window.showInputBox({
    title: 'Create Skill',
    prompt: 'Instructions (Markdown). You can edit the full file afterwards.',
  });
  if (body === undefined) {
    return undefined;
  }

  return { name, description, body };
}

export async function confirmDelete(what: string, details: readonly string[]): Promise<boolean> {
  const answer = await vscode.window.showWarningMessage(
    `Delete ${what}?`,
    {
      modal: true,
      detail: details.length > 0 ? `Affected files:\n${details.join('\n')}` : undefined,
    },
    'Delete',
  );
  return answer === 'Delete';
}
