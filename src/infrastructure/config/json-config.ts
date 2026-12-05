import { applyEdits, modify, parse, type ParseError } from 'jsonc-parser';

import type { FileSystemPort } from '../../application/ports';
import { AgentHubError } from '../../domain/errors';

export type JsonPointer = readonly (string | number)[];

/**
 * Reads and edits JSON/JSONC files with surgical edits, so comments, formatting and properties
 * this extension does not know about survive a write.
 */
export class JsonConfigFile {
  constructor(
    private readonly fs: FileSystemPort,
    readonly filePath: string,
  ) {}

  async readObject(): Promise<Record<string, unknown>> {
    const text = await this.fs.readFile(this.filePath);
    if (text === undefined || text.trim() === '') {
      return {};
    }

    const errors: ParseError[] = [];
    const parsed: unknown = parse(text, errors, {
      allowTrailingComma: true,
      disallowComments: false,
    });
    if (errors.length > 0) {
      throw new AgentHubError(
        'invalid-config',
        `Cannot parse JSON configuration at ${this.filePath}.`,
      );
    }
    if (!isRecord(parsed)) {
      return {};
    }
    return parsed;
  }

  async valueAt(pointer: JsonPointer): Promise<unknown> {
    const root = await this.readObject();
    return readPointer(root, pointer);
  }

  /** Creates or replaces the value at `pointer`. An `undefined` value removes the property. */
  async set(pointer: JsonPointer, value: unknown): Promise<void> {
    const text = (await this.fs.readFile(this.filePath)) ?? '{}\n';
    const edits = modify(text, [...pointer], value, {
      formattingOptions: { insertSpaces: true, tabSize: 2, eol: detectEol(text) },
    });
    const updated = applyEdits(text, edits);
    await this.fs.writeFile(this.filePath, updated);
  }
}

export function readPointer(root: unknown, pointer: JsonPointer): unknown {
  let current: unknown = root;
  for (const segment of pointer) {
    if (typeof segment === 'number') {
      if (!Array.isArray(current)) {
        return undefined;
      }
      current = current[segment];
    } else {
      if (!isRecord(current)) {
        return undefined;
      }
      current = current[segment];
    }
  }
  return current;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function detectEol(text: string): string {
  return text.includes('\r\n') ? '\r\n' : '\n';
}
