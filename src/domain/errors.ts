/** Errors that represent expected, user-facing failures rather than bugs. */
export type AgentHubErrorCode =
  'invalid-name' | 'invalid-config' | 'not-found' | 'unsupported' | 'conflict' | 'io';

export class AgentHubError extends Error {
  constructor(
    readonly code: AgentHubErrorCode,
    message: string,
    override readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'AgentHubError';
  }

  static invalidName(name: string): AgentHubError {
    return new AgentHubError(
      'invalid-name',
      `"${name}" is not a valid name. Use letters, digits, dots, dashes and underscores.`,
    );
  }

  static notFound(what: string, name: string): AgentHubError {
    return new AgentHubError('not-found', `${what} "${name}" was not found.`);
  }

  static unsupported(what: string): AgentHubError {
    return new AgentHubError('unsupported', `${what} is not supported by this provider.`);
  }

  static conflict(message: string): AgentHubError {
    return new AgentHubError('conflict', message);
  }
}

export function isAgentHubError(value: unknown): value is AgentHubError {
  return value instanceof AgentHubError;
}

export function errorMessage(value: unknown): string {
  if (value instanceof Error) {
    return value.message;
  }
  return String(value);
}
