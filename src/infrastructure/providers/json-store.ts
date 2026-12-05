import type { FileSystemPort, LoggerPort, McpConfigStore } from '../../application/ports';
import type { McpServerDefinition, ProviderId, Scope } from '../../domain/model';
import { AgentHubError } from '../../domain/errors';
import { isRecord, JsonConfigFile, readPointer } from '../config/json-config';
import { definitionFromJson, jsonFromDefinition } from './mcp-fields';

export interface DisabledListToggle {
  setEnabled(name: string, enabled: boolean): Promise<void>;
}

export interface JsonStoreConfig {
  readonly provider: ProviderId;
  readonly scope: Scope;
  readonly filePath: string;
  readonly rootKey: string;
  /**
   * Path to the server map when it is nested, e.g. `['projects', path, 'mcpServers']` for Claude
   * Code's local scope. Defaults to `[rootKey]`.
   */
  readonly rootPointer?: readonly (string | number)[];
  /** False for read/update-only stores such as Claude Code's local scope. */
  readonly primary?: boolean;
  readonly toggle?: DisabledListToggle;
  /** Copilot CLI writes `type: "local"` for stdio servers. */
  readonly stdioType?: 'stdio' | 'local';
}

/** MCP servers stored as a `{ "mcpServers": { ... } }` object in a JSON/JSONC file. */
export class JsonMcpStore implements McpConfigStore {
  constructor(
    private readonly fs: FileSystemPort,
    private readonly logger: LoggerPort,
    private readonly config: JsonStoreConfig,
  ) {}

  get provider(): ProviderId {
    return this.config.provider;
  }

  get scope(): Scope {
    return this.config.scope;
  }

  get filePath(): string {
    return this.config.filePath;
  }

  get primary(): boolean {
    return this.config.primary ?? true;
  }

  /** JSON path of the server map, so nested layouts need no duplicated store. */
  private get pointer(): readonly (string | number)[] {
    return this.config.rootPointer ?? [this.config.rootKey];
  }

  async list(): Promise<McpServerDefinition[]> {
    const file = new JsonConfigFile(this.fs, this.config.filePath);
    const root = await file.valueAt(this.pointer);
    if (!isRecord(root)) {
      return [];
    }

    const definitions: McpServerDefinition[] = [];
    for (const [name, raw] of Object.entries(root)) {
      const definition = definitionFromJson(name, raw);
      if (definition) {
        definitions.push(definition);
      } else {
        this.logger.warn(
          `Skipping MCP server with unsupported configuration in ${this.config.filePath}`,
        );
      }
    }
    return definitions;
  }

  async save(definition: McpServerDefinition): Promise<void> {
    const file = new JsonConfigFile(this.fs, this.config.filePath);
    const pointer = [...this.pointer, definition.name];
    const existing = readPointer(await file.readObject(), pointer);
    await file.set(pointer, jsonFromDefinition(existing, definition, this.config.stdioType));
  }

  async remove(name: string): Promise<void> {
    const file = new JsonConfigFile(this.fs, this.config.filePath);
    const pointer = [...this.pointer, name];
    if ((await file.valueAt(pointer)) === undefined) {
      throw AgentHubError.notFound('MCP server', name);
    }
    await file.set(pointer, undefined);
  }

  async setEnabled(name: string, enabled: boolean): Promise<void> {
    if (!this.config.toggle) {
      throw AgentHubError.unsupported('Enabling or disabling an MCP server');
    }
    await this.config.toggle.setEnabled(name, enabled);
  }
}

/** Enables or disables a server through one of the provider's own opt-out lists. */
export class DisabledListToggleWriter implements DisabledListToggle {
  constructor(
    private readonly fs: FileSystemPort,
    private readonly filePath: string,
    private readonly pointer: readonly (string | number)[],
  ) {}

  async setEnabled(name: string, enabled: boolean): Promise<void> {
    const file = new JsonConfigFile(this.fs, this.filePath);
    const current = await file.valueAt(this.pointer);
    const list = Array.isArray(current)
      ? current.filter((item): item is string => typeof item === 'string')
      : [];
    const next = enabled
      ? list.filter((item) => item !== name)
      : [...new Set([...list, name])].sort((left, right) => left.localeCompare(right));
    await file.set(this.pointer, next);
  }
}
