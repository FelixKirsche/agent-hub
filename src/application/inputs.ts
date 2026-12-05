import type { ProviderId, Scope } from '../domain/model';

export interface ListResult<T> {
  readonly items: readonly T[];
  readonly warnings: readonly string[];
}

export interface McpServerDefinitionInput {
  readonly transport: 'stdio' | 'http' | 'sse';
  readonly command?: string;
  readonly args: readonly string[];
  readonly url?: string;
  readonly env: Readonly<Record<string, string>>;
  readonly headers?: Readonly<Record<string, string>>;
}

export interface SaveMcpServerInput {
  readonly name: string;
  readonly scope: Scope;
  readonly providers: readonly ProviderId[];
  readonly definition: McpServerDefinitionInput;
}

export interface ProviderScopeSelection {
  readonly providers?: readonly ProviderId[];
  readonly scopes?: readonly Scope[];
}
