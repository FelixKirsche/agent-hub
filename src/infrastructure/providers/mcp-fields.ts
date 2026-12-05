import type { McpServerDefinition } from '../../domain/model';
import { isRecord } from '../config/json-config';
import type { TomlTableValue } from '../config/toml-document';
import {
  codexServerSchema,
  jsonServerSchema,
  normalizeTransport,
  vibeServerSchema,
} from './schemas';

function withDefaults(
  name: string,
  transport: 'stdio' | 'http' | 'sse',
  fields: Partial<McpServerDefinition>,
): McpServerDefinition {
  return {
    name,
    transport,
    args: [],
    env: {},
    ...fields,
    enabled: fields.enabled ?? true,
  };
}

/* Codex: `[mcp_servers.<name>]` in `config.toml`. */

export function codexDefinition(
  name: string,
  raw: Record<string, unknown>,
): McpServerDefinition | undefined {
  const parsed = codexServerSchema.safeParse(raw);
  if (!parsed.success) {
    return undefined;
  }
  const value = parsed.data;
  const transport = normalizeTransport(undefined, value.url);
  if (transport === 'stdio' && !value.command) {
    return undefined;
  }
  if (transport !== 'stdio' && !value.url) {
    return undefined;
  }
  return withDefaults(name, transport, {
    command: value.command,
    args: value.args ?? [],
    url: value.url,
    env: value.env ?? {},
    headers: value.http_headers,
    enabled: value.enabled ?? true,
  });
}

export function codexFields(_name: string, definition: McpServerDefinition): TomlTableValue {
  const fields: Record<string, unknown> = {
    command: undefined,
    args: undefined,
    env: undefined,
    url: undefined,
    http_headers: undefined,
    enabled: undefined,
  };

  if (definition.transport === 'stdio') {
    fields.command = definition.command;
    if (definition.args.length > 0) {
      fields.args = [...definition.args];
    }
    if (Object.keys(definition.env).length > 0) {
      fields.env = { ...definition.env };
    }
  } else {
    fields.url = definition.url;
    if (definition.headers && Object.keys(definition.headers).length > 0) {
      fields.http_headers = { ...definition.headers };
    }
  }
  if (!definition.enabled) {
    fields.enabled = false;
  }
  return fields as TomlTableValue;
}

/* Mistral Vibe: `[[mcp_servers]]` array of tables in `config.toml`. */

export function vibeDefinition(
  name: string,
  raw: Record<string, unknown>,
): McpServerDefinition | undefined {
  const parsed = vibeServerSchema.safeParse(raw);
  if (!parsed.success) {
    return undefined;
  }
  const value = parsed.data;
  const transport = normalizeTransport(value.transport, value.url);
  if (transport === 'stdio' && !value.command) {
    return undefined;
  }
  if (transport !== 'stdio' && !value.url) {
    return undefined;
  }
  return withDefaults(name, transport, {
    command: value.command,
    args: value.args ?? [],
    url: value.url,
    env: value.env ?? {},
    headers: value.headers,
  });
}

export function vibeFields(name: string, definition: McpServerDefinition): TomlTableValue {
  const fields: Record<string, unknown> = {
    name,
    transport: definition.transport === 'sse' ? 'http' : definition.transport,
    command: undefined,
    args: undefined,
    env: undefined,
    url: undefined,
    headers: undefined,
  };

  if (definition.transport === 'stdio') {
    fields.command = definition.command;
    if (definition.args.length > 0) {
      fields.args = [...definition.args];
    }
    if (Object.keys(definition.env).length > 0) {
      fields.env = { ...definition.env };
    }
  } else {
    fields.url = definition.url;
    if (definition.headers && Object.keys(definition.headers).length > 0) {
      fields.headers = { ...definition.headers };
    }
  }
  return fields as TomlTableValue;
}

/* Claude Code and Copilot: `mcpServers` object in JSON. */

export function definitionFromJson(name: string, raw: unknown): McpServerDefinition | undefined {
  const parsed = jsonServerSchema.safeParse(raw);
  if (!parsed.success) {
    return undefined;
  }
  const value = parsed.data;
  const transport = normalizeTransport(value.type, value.url);
  if (transport === 'stdio' && !value.command) {
    return undefined;
  }
  if (transport !== 'stdio' && !value.url) {
    return undefined;
  }
  return withDefaults(name, transport, {
    command: value.command,
    args: value.args ?? [],
    url: value.url,
    env: value.env ?? {},
    headers: value.headers,
  });
}

/**
 * Builds the JSON entry for a server. Unknown properties of the previous entry are kept, managed
 * properties are replaced so switching transports does not leave stale fields behind.
 */
export function jsonFromDefinition(
  existing: unknown,
  definition: McpServerDefinition,
  stdioType: 'stdio' | 'local' = 'stdio',
): Record<string, unknown> {
  const base = isRecord(existing) ? { ...existing } : {};
  delete base.command;
  delete base.args;
  delete base.env;
  delete base.url;
  delete base.headers;

  const type = definition.transport === 'stdio' ? stdioType : definition.transport;
  const entry: Record<string, unknown> = { ...base, type };
  if (definition.transport === 'stdio') {
    entry.command = definition.command;
    if (definition.args.length > 0) {
      entry.args = [...definition.args];
    }
    if (Object.keys(definition.env).length > 0) {
      entry.env = { ...definition.env };
    }
  } else {
    entry.url = definition.url;
    if (definition.headers && Object.keys(definition.headers).length > 0) {
      entry.headers = { ...definition.headers };
    }
  }
  return entry;
}
