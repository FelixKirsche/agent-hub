import type { McpServerDefinition, ProviderId, Scope } from '../domain/model';

export interface LoggerPort {
  info(message: string): void;
  warn(message: string): void;
  error(message: string, cause?: unknown): void;
}

export interface DirectoryEntry {
  readonly name: string;
  readonly isDirectory: boolean;
}

/** File system operations the infrastructure needs, kept narrow so tests can use temp folders. */
export interface FileSystemPort {
  readFile(filePath: string): Promise<string | undefined>;
  writeFile(filePath: string, content: string): Promise<void>;
  exists(target: string): Promise<boolean>;
  isDirectory(target: string): Promise<boolean>;
  listDirectory(directory: string): Promise<DirectoryEntry[]>;
  createDirectory(directory: string): Promise<void>;
  remove(target: string): Promise<void>;
  copyDirectory(source: string, target: string): Promise<void>;
  /** Stable hash over all files of a directory, used to detect identical skills. */
  hashDirectory(directory: string): Promise<string>;
  /** Directory names directly below `directory`, or an empty list when it does not exist. */
  listSubdirectories(directory: string): Promise<string[]>;
}

export interface ProviderContext {
  readonly homeDir: string;
  readonly workspaceRoot?: string;
  readonly env: Readonly<Record<string, string | undefined>>;
}

/** A single configuration file that holds MCP servers for one provider in one scope. */
export interface McpConfigStore {
  readonly provider: ProviderId;
  readonly scope: Scope;
  readonly filePath: string;
  /**
   * Whether new servers may be created here. Extra stores that only mirror an existing
   * configuration (for example Claude Code's local scope) set this to false.
   */
  readonly primary?: boolean;
  list(): Promise<McpServerDefinition[]>;
  save(definition: McpServerDefinition): Promise<void>;
  remove(name: string): Promise<void>;
  setEnabled(name: string, enabled: boolean): Promise<void>;
}

export interface SkillDirectory {
  readonly provider: ProviderId;
  readonly scope: Scope;
  readonly directory: string;
}

export interface ProviderAdapter {
  readonly id: ProviderId;
  readonly label: string;
  readonly capabilities: {
    readonly mcpServers: boolean;
    readonly skills: boolean;
    readonly toggleMcpServer: boolean;
    readonly httpTransport: boolean;
  };
  mcpStores(context: ProviderContext): Promise<readonly McpConfigStore[]>;
  skillDirectories(context: ProviderContext): readonly SkillDirectory[];
}
