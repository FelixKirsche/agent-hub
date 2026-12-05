import type { LoggerPort, McpConfigStore, ProviderAdapter, ProviderContext } from './ports';
import type { SaveMcpServerInput, ListResult, ProviderScopeSelection } from './inputs';
import type { McpServer, McpServerDefinition, ProviderId, Scope } from '../domain/model';
import { mergeMcpServers } from '../domain/model';
import { AgentHubError, isAgentHubError } from '../domain/errors';

const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

interface BoundStore {
  readonly adapter: ProviderAdapter;
  readonly store: McpConfigStore;
}

export class McpServerService {
  constructor(
    private readonly adapters: readonly ProviderAdapter[],
    private readonly logger: LoggerPort,
  ) {}

  async list(
    context: ProviderContext,
    selection: ProviderScopeSelection = {},
  ): Promise<ListResult<McpServer>> {
    const warnings: string[] = [];
    const stores = await this.boundStores(context, selection);
    const entries = [];
    for (const { adapter, store } of stores) {
      try {
        const definitions = await store.list();
        for (const definition of definitions) {
          entries.push({
            definition,
            provider: adapter.id,
            scope: store.scope,
            filePath: store.filePath,
          });
        }
      } catch (error) {
        warnings.push(`Cannot read ${store.filePath}: ${describe(error)}`);
        this.logger.warn(`Cannot read ${store.filePath}: ${describe(error)}`);
      }
    }

    const toggleable = new Set(
      this.adapters
        .filter((adapter) => adapter.capabilities.toggleMcpServer)
        .map((adapter) => adapter.id),
    );
    return { items: mergeMcpServers(entries, toggleable), warnings };
  }

  async save(context: ProviderContext, input: SaveMcpServerInput): Promise<void> {
    validateName(input.name);
    validateDefinition(input);

    const targets = await this.storesForProviders(context, input.scope, input.providers);

    const definition: McpServerDefinition = {
      name: input.name,
      transport: input.definition.transport,
      command: input.definition.command,
      args: [...input.definition.args],
      url: input.definition.url,
      env: { ...input.definition.env },
      headers: input.definition.headers ? { ...input.definition.headers } : undefined,
      enabled: true,
    };

    if (targets.length === 0) {
      throw AgentHubError.conflict('No provider configuration matches the selected scope.');
    }
    for (const { store } of targets) {
      await store.save(definition);
    }
  }

  /** Replaces an existing server in every configuration file that currently defines it. */
  async update(
    context: ProviderContext,
    server: McpServer,
    definition: Omit<McpServerDefinition, 'name'>,
    newName: string,
  ): Promise<void> {
    validateName(newName);
    const stores = await this.storesByPaths(context, server.filePaths);
    if (stores.length === 0) {
      throw AgentHubError.notFound('MCP server', server.name);
    }

    const next: McpServerDefinition = {
      ...definition,
      name: newName,
      enabled: server.definition.enabled,
    };

    for (const { store } of stores) {
      await store.save(next);
      if (newName !== server.name) {
        await this.removeQuietly(store, server.name);
      }
    }
  }

  async remove(context: ProviderContext, server: McpServer): Promise<void> {
    const stores = await this.storesByPaths(context, server.filePaths);
    if (stores.length === 0) {
      throw AgentHubError.notFound('MCP server', server.name);
    }
    for (const { store } of stores) {
      await store.remove(server.name);
    }
  }

  async setEnabled(context: ProviderContext, server: McpServer, enabled: boolean): Promise<void> {
    const stores = await this.storesByPaths(context, server.filePaths);
    const toggleable = stores.filter(({ adapter }) => adapter.capabilities.toggleMcpServer);
    if (toggleable.length === 0) {
      throw AgentHubError.unsupported(
        'Enabling or disabling this server; the provider configuration has no toggle',
      );
    }
    for (const { store } of toggleable) {
      await store.setEnabled(server.name, enabled);
    }
  }

  toggleableProviders(): ReadonlySet<ProviderId> {
    return new Set(
      this.adapters
        .filter((adapter) => adapter.capabilities.toggleMcpServer)
        .map((adapter) => adapter.id),
    );
  }

  private async removeQuietly(store: McpConfigStore, name: string): Promise<void> {
    try {
      await store.remove(name);
    } catch (error) {
      if (!isAgentHubError(error) || error.code !== 'not-found') {
        throw error;
      }
    }
  }

  private async storesByPaths(
    context: ProviderContext,
    filePaths: readonly string[],
  ): Promise<BoundStore[]> {
    const stores = await this.boundStores(context, {});
    return stores.filter(({ store }) => filePaths.includes(store.filePath));
  }

  private async storesForProviders(
    context: ProviderContext,
    scope: Scope,
    providers: readonly ProviderId[],
  ): Promise<BoundStore[]> {
    const stores = await this.boundStores(context, { providers, scopes: [scope] });
    return dedupeByPath(
      stores.filter(({ store }) => store.scope === scope && store.primary !== false),
    );
  }

  private async boundStores(
    context: ProviderContext,
    selection: ProviderScopeSelection,
  ): Promise<BoundStore[]> {
    const bound: BoundStore[] = [];
    for (const adapter of this.adapters) {
      if (selection.providers && !selection.providers.includes(adapter.id)) {
        continue;
      }
      const stores = await adapter.mcpStores(context);
      for (const store of stores) {
        if (selection.scopes && !selection.scopes.includes(store.scope)) {
          continue;
        }
        bound.push({ adapter, store });
      }
    }
    return bound;
  }
}

function dedupeByPath(stores: readonly BoundStore[]): BoundStore[] {
  const seen = new Set<string>();
  return stores.filter(({ store }) => {
    if (seen.has(store.filePath)) {
      return false;
    }
    seen.add(store.filePath);
    return true;
  });
}

export function validateName(name: string): void {
  if (!NAME_PATTERN.test(name)) {
    throw AgentHubError.invalidName(name);
  }
}

function validateDefinition(input: SaveMcpServerInput): void {
  if (input.definition.transport === 'stdio' && !input.definition.command?.trim()) {
    throw AgentHubError.conflict('A stdio server needs a command.');
  }
  if (input.definition.transport !== 'stdio' && !input.definition.url?.trim()) {
    throw AgentHubError.conflict('An HTTP server needs a URL.');
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
