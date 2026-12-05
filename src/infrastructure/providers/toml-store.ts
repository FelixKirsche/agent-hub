import type { McpConfigStore, FileSystemPort, LoggerPort } from '../../application/ports';
import type { McpServerDefinition, ProviderId, Scope } from '../../domain/model';
import { AgentHubError } from '../../domain/errors';
import { isRecord } from '../config/json-config';
import {
  renderTable,
  TomlDocument,
  splitKeyPath,
  type ParsedTableHeader,
  type TomlSection,
  type TomlTableValue,
  formatTomlKey,
} from '../config/toml-document';

export interface TomlStoreConfig {
  readonly provider: ProviderId;
  readonly scope: Scope;
  readonly filePath: string;
  /** Root table holding the servers, e.g. `mcp_servers`. */
  readonly rootKey: string;
  /** `[[root]]` array-of-tables (Vibe) instead of `[root.name]` tables (Codex). */
  readonly arrayOfTables: boolean;
  /** Supports `enabled = false` in the entry itself. */
  readonly supportsEnabledFlag: boolean;
  readonly toDefinition: (
    name: string,
    raw: Record<string, unknown>,
  ) => McpServerDefinition | undefined;
  readonly toFields: (name: string, definition: McpServerDefinition) => TomlTableValue;
}

/**
 * MCP servers stored in a TOML file. Only the section of the edited server is rewritten, so the
 * rest of the file keeps comments, ordering and unknown keys.
 */
export class TomlMcpStore implements McpConfigStore {
  constructor(
    private readonly fs: FileSystemPort,
    private readonly logger: LoggerPort,
    private readonly config: TomlStoreConfig,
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

  async list(): Promise<McpServerDefinition[]> {
    const document = await TomlDocument.open(this.fs, this.filePath);
    const parsed = await document.parseObject();

    const root = parsed[this.config.rootKey];
    const entries: { name: string | undefined; raw: Record<string, unknown> }[] = [];
    if (Array.isArray(root)) {
      entries.push(
        ...root.filter(isRecord).map((entry) => ({
          name: typeof entry.name === 'string' ? entry.name : undefined,
          raw: entry,
        })),
      );
    } else if (isRecord(root)) {
      entries.push(
        ...Object.entries(root)
          .filter(([, entry]) => isRecord(entry))
          .map(([name, entry]) => ({ name, raw: entry as Record<string, unknown> })),
      );
    }

    const definitions: McpServerDefinition[] = [];
    for (const entry of entries) {
      const definition = entry.name ? this.config.toDefinition(entry.name, entry.raw) : undefined;
      if (definition) {
        definitions.push(definition);
      } else {
        this.logger.warn(`Skipping MCP server with unsupported configuration in ${this.filePath}`);
      }
    }
    return definitions;
  }

  async save(definition: McpServerDefinition): Promise<void> {
    const document = await TomlDocument.open(this.fs, this.filePath);
    const section = this.findSection(document, definition.name);
    const fields = this.config.toFields(definition.name, definition);

    if (section) {
      document.patchSection(section, fields);
    } else {
      const headerLine = this.config.arrayOfTables
        ? `[[${this.config.rootKey}]]`
        : `[${this.config.rootKey}.${formatTomlKey(definition.name)}]`;
      document.appendBlock(renderTable(headerLine, fields));
    }
    await document.write(this.fs);
  }

  async remove(name: string): Promise<void> {
    const document = await TomlDocument.open(this.fs, this.filePath);
    const section = this.findSection(document, name);
    if (!section) {
      throw AgentHubError.notFound('MCP server', name);
    }
    document.removeSection(section);
    await document.write(this.fs);
  }

  async setEnabled(name: string, enabled: boolean): Promise<void> {
    if (!this.config.supportsEnabledFlag) {
      throw AgentHubError.unsupported('Enabling or disabling an MCP server');
    }

    const document = await TomlDocument.open(this.fs, this.filePath);
    const section = this.findSection(document, name);
    if (!section) {
      throw AgentHubError.notFound('MCP server', name);
    }

    const existing = await this.readSection(document.sectionText(section));
    const definition = this.config.toDefinition(name, existing);
    if (!definition) {
      throw new AgentHubError(
        'invalid-config',
        `Cannot interpret MCP server "${name}" in ${this.filePath}.`,
      );
    }
    document.patchSection(section, this.config.toFields(name, { ...definition, enabled }));
    await document.write(this.fs);
  }

  private findSection(document: TomlDocument, name: string): TomlSection | undefined {
    const sections = document.findSections(
      (header) => this.isElementHeader(header),
      (header, current) => this.isContinuation(header, current),
    );
    return sections.find((section) => this.sectionName(document, section) === name);
  }

  private sectionName(document: TomlDocument, section: TomlSection): string | undefined {
    const path = splitKeyPath(section.header.key);
    if (!this.config.arrayOfTables) {
      return path.length === 2 && path[0] === this.config.rootKey ? path[1] : undefined;
    }
    const block = document.sectionText(section);
    const match = /^\s*name\s*=\s*(?:"((?:[^"\\]|\\.)*)"|'([^']*)')\s*$/m.exec(block);
    return match?.[1]?.replace(/\\"/g, '"') ?? match?.[2];
  }

  private isElementHeader(header: ParsedTableHeader): boolean {
    const path = splitKeyPath(header.key);
    if (this.config.arrayOfTables) {
      return header.isArray && path.length === 1 && path[0] === this.config.rootKey;
    }
    return !header.isArray && path.length === 2 && path[0] === this.config.rootKey;
  }

  private isContinuation(header: ParsedTableHeader, current: ParsedTableHeader): boolean {
    const path = splitKeyPath(header.key);
    if (header.isArray) {
      return false;
    }
    if (this.config.arrayOfTables) {
      return path[0] === this.config.rootKey && path.length > 1;
    }
    const currentPath = splitKeyPath(current.key);
    return path[0] === this.config.rootKey && path[1] === currentPath[1] && path.length > 2;
  }

  private async readSection(text: string): Promise<Record<string, unknown>> {
    try {
      const { parse } = await import('smol-toml');
      const parsed = parse(text) as unknown;
      if (!isRecord(parsed)) {
        return {};
      }
      const root = parsed[this.config.rootKey];
      if (Array.isArray(root)) {
        return isRecord(root[0]) ? root[0] : {};
      }
      if (isRecord(root)) {
        const first = Object.values(root)[0];
        return isRecord(first) ? first : {};
      }
      return {};
    } catch {
      return {};
    }
  }
}
