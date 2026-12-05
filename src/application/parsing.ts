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

/** Splits `KEY=value, KEY2=value2` into trimmed key/value pairs. */
function splitKeyValuePairs(input: string): Array<{ key: string; value: string }> {
  const pairs: Array<{ key: string; value: string }> = [];
  for (const entry of input.split(/[,\n]/)) {
    const trimmed = entry.trim();
    if (trimmed === '') {
      continue;
    }
    const separator = trimmed.indexOf('=');
    if (separator <= 0) {
      throw new Error('Expected KEY=value pairs separated by commas.');
    }
    pairs.push({
      key: trimmed.slice(0, separator).trim(),
      value: trimmed.slice(separator + 1).trim(),
    });
  }
  return pairs;
}

/** Parses `KEY=value, KEY2=value2` into an environment map. */
export function parseEnvironment(input: string): Record<string, string> {
  const environment: Record<string, string> = {};
  for (const pair of splitKeyValuePairs(input)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(pair.key)) {
      throw new Error(`"${pair.key}" is not a valid environment variable name.`);
    }
    environment[pair.key] = pair.value;
  }
  return environment;
}

const HEADER_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/**
 * Parses `Header=value, Header2=value2` into a header map. Error messages never repeat the
 * input, because header values are usually credentials.
 */
export function parseHeaders(input: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const pair of splitKeyValuePairs(input)) {
    if (!HEADER_NAME_PATTERN.test(pair.key)) {
      throw new Error('Header names may only contain letters, digits, dashes and underscores.');
    }
    headers[pair.key] = pair.value;
  }
  return headers;
}

/**
 * Merges header updates over the existing headers. Keys that are not part of `updated` keep their
 * current value, so an empty update leaves the existing headers untouched.
 */
export function mergeHeaders(
  existing: Readonly<Record<string, string>>,
  updated: Readonly<Record<string, string>>,
): Record<string, string> {
  return { ...existing, ...updated };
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
