/**
 * Core vocabulary of the extension. Everything here is free of VS Code and Node APIs so the
 * domain can be tested and reused on its own.
 */

export type ProviderId = 'codex' | 'claude-code' | 'copilot' | 'mistral-vibe';

export type Scope = 'global' | 'project';

export type McpTransport = 'stdio' | 'http' | 'sse';

/**
 * A single MCP server as written in one provider configuration.
 * Environment values are kept in memory for editing but must never be logged or shown in the UI.
 */
export interface McpServerDefinition {
  readonly name: string;
  readonly transport: McpTransport;
  readonly command?: string;
  readonly args: readonly string[];
  readonly url?: string;
  readonly env: Readonly<Record<string, string>>;
  readonly headers?: Readonly<Record<string, string>>;
  readonly enabled: boolean;
}

export interface McpServerEntry {
  readonly definition: McpServerDefinition;
  readonly provider: ProviderId;
  readonly scope: Scope;
  readonly filePath: string;
}

/** A logical MCP server, merged across every provider configuration that defines it. */
export interface McpServer {
  readonly name: string;
  readonly scope: Scope;
  readonly definition: McpServerDefinition;
  readonly providers: readonly ProviderId[];
  readonly filePaths: readonly string[];
  readonly toggleable: boolean;
}

export interface SkillLocation {
  readonly directory: string;
  readonly skillFile: string;
  readonly providers: readonly ProviderId[];
}

export interface Skill {
  readonly name: string;
  readonly description: string;
  readonly scope: Scope;
  readonly locations: readonly SkillLocation[];
  readonly providers: readonly ProviderId[];
}

export interface SkillDocument {
  readonly name: string;
  readonly description: string;
  readonly body: string;
  readonly frontmatter: readonly string[];
}

export const SCOPE_LABELS: Readonly<Record<Scope, string>> = {
  global: 'Global',
  project: 'Project',
};

/** Identity of a merged server: the same name in the same scope is one server. */
export function serverKey(scope: Scope, name: string): string {
  return `${scope}:${name}`;
}

export function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

/**
 * Merges per-provider definitions into logical servers. Two providers that read the same file
 * contribute one entry, not two.
 */
export function mergeMcpServers(
  entries: readonly McpServerEntry[],
  toggleableProviders: ReadonlySet<ProviderId> = new Set(),
): McpServer[] {
  const grouped = new Map<string, McpServerEntry[]>();
  for (const entry of entries) {
    const key = serverKey(entry.scope, entry.definition.name);
    const bucket = grouped.get(key);
    if (bucket) {
      bucket.push(entry);
    } else {
      grouped.set(key, [entry]);
    }
  }

  return [...grouped.entries()]
    .map(([key, group]) => toMcpServer(key, group, toggleableProviders))
    .sort((left, right) => left.name.localeCompare(right.name));
}

function toMcpServer(
  key: string,
  group: readonly McpServerEntry[],
  toggleableProviders: ReadonlySet<ProviderId>,
): McpServer {
  const first = group[0];
  if (!first) {
    throw new Error(`Empty server group for ${key}`);
  }

  const providers = unique(group.map((entry) => entry.provider)).sort((left, right) =>
    left.localeCompare(right),
  );
  const filePaths = unique(group.map((entry) => entry.filePath));
  const definition =
    group.find((entry) => entry.definition.enabled)?.definition ?? first.definition;

  return {
    name: first.definition.name,
    scope: first.scope,
    definition,
    providers,
    filePaths,
    toggleable: group.some((entry) => toggleableProviders.has(entry.provider)),
  };
}

export interface SkillEntry extends SkillLocation {
  readonly name: string;
  readonly description: string;
  readonly scope: Scope;
}

/** Merges skill locations that point at the same directory (shared directories are common). */
export function mergeSkills(entries: readonly SkillEntry[]): Skill[] {
  const grouped = new Map<string, SkillEntry[]>();
  for (const entry of entries) {
    const key = `${entry.scope}:${entry.name}`;
    const bucket = grouped.get(key);
    if (bucket) {
      bucket.push(entry);
    } else {
      grouped.set(key, [entry]);
    }
  }

  return [...grouped.values()]
    .map((group) => {
      const first = group[0];
      if (!first) {
        throw new Error('Empty skill group');
      }
      const byDirectory = new Map<string, SkillLocation>();
      for (const item of group) {
        const existing = byDirectory.get(item.directory);
        const providers = unique([...(existing?.providers ?? []), ...item.providers]);
        byDirectory.set(item.directory, {
          directory: item.directory,
          skillFile: item.skillFile,
          providers,
        });
      }
      return {
        name: first.name,
        description: first.description,
        scope: first.scope,
        locations: [...byDirectory.values()],
        providers: unique(group.flatMap((item) => item.providers)).sort((left, right) =>
          left.localeCompare(right),
        ),
      };
    })
    .sort((left, right) => left.name.localeCompare(right.name));
}
