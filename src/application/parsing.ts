/**
 * Helpers for the native input dialogs. Pure functions so they can be tested without VS Code.
 */

/** Splits a command line into arguments, honouring single and double quotes. */
export function parseArguments(input: string): string[] {
  const args: string[] = [];
  let current = '';
  let quote: '"' | "'" | undefined;
  let hasContent = false;

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index] ?? '';
    if (quote) {
      if (character === '\\' && quote === '"' && input[index + 1] === '"') {
        current += '"';
        index += 1;
        continue;
      }
      if (character === quote) {
        quote = undefined;
        continue;
      }
      current += character;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      hasContent = true;
      continue;
    }
    if (/\s/.test(character)) {
      if (hasContent) {
        args.push(current);
        current = '';
        hasContent = false;
      }
      continue;
    }
    current += character;
    hasContent = true;
  }

  if (hasContent) {
    args.push(current);
  }
  return args;
}

/** Parses `KEY=value, KEY2=value2` into an environment map. */
export function parseEnvironment(input: string): Record<string, string> {
  const environment: Record<string, string> = {};
  for (const entry of input.split(/[,\n]/)) {
    const trimmed = entry.trim();
    if (trimmed === '') {
      continue;
    }
    const separator = trimmed.indexOf('=');
    if (separator <= 0) {
      throw new Error('Expected KEY=value pairs separated by commas.');
    }
    const key = trimmed.slice(0, separator).trim();
    const value = trimmed.slice(separator + 1).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      throw new Error(`"${key}" is not a valid environment variable name.`);
    }
    environment[key] = value;
  }
  return environment;
}

/** Only key names are shown back to the user; values are never displayed. */
export function formatEnvironmentKeys(environment: Readonly<Record<string, string>>): string {
  return Object.keys(environment)
    .sort((left, right) => left.localeCompare(right))
    .join(', ');
}

/** Renders arguments so that `parseArguments` reads them back unchanged. */
export function formatArguments(args: readonly string[]): string {
  return args
    .map((arg) => (/^[A-Za-z0-9_.@/:=+-]+$/.test(arg) ? arg : `"${arg.replace(/"/g, '\\"')}"`))
    .join(' ');
}
