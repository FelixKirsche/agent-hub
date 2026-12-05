import type { FileSystemPort } from '../../application/ports';
import { AgentHubError } from '../../domain/errors';
import { isRecord } from './json-config';

export interface ParsedTableHeader {
  readonly raw: string;
  /** Header without brackets, e.g. `mcp_servers."my server"`. */
  readonly key: string;
  readonly isArray: boolean;
}

export interface TomlSection {
  readonly header: ParsedTableHeader;
  readonly startLine: number;
  /** Exclusive. */
  readonly endLine: number;
}

/**
 * Line-oriented TOML document. Values are parsed with a full TOML parser, writes replace one
 * section at a time so the rest of the file keeps its comments and ordering.
 */
export class TomlDocument {
  private lines: string[];
  private readonly eol: string;
  private readonly trailingNewline: boolean;

  private constructor(
    private text: string,
    private readonly filePath: string,
  ) {
    this.eol = text.includes('\r\n') ? '\r\n' : '\n';
    this.trailingNewline = text === '' || text.endsWith('\n');
    this.lines = text === '' ? [] : text.replace(/\r\n/g, '\n').split('\n');
    if (this.lines.at(-1) === '') {
      this.lines.pop();
    }
  }

  static parse(text: string, filePath = '<memory>'): TomlDocument {
    return new TomlDocument(text, filePath);
  }

  static async open(fs: FileSystemPort, filePath: string): Promise<TomlDocument> {
    const text = (await fs.readFile(filePath)) ?? '';
    return new TomlDocument(text, filePath);
  }

  async parseObject(): Promise<Record<string, unknown>> {
    if (this.text.trim() === '') {
      return {};
    }
    try {
      // smol-toml is ESM-only, so it is loaded lazily from this CommonJS bundle.
      const { parse } = await import('smol-toml');
      return { ...parse(this.text) };
    } catch (error) {
      throw new AgentHubError(
        'invalid-config',
        `Cannot parse TOML configuration at ${this.filePath}.`,
        error,
      );
    }
  }

  toString(): string {
    const body = this.lines.join(this.eol);
    return this.trailingNewline ? `${body}${this.eol}` : body;
  }

  /** Finds table sections, treating headers accepted by `isContinuation` as part of a section. */
  findSections(
    isStart: (header: ParsedTableHeader) => boolean,
    isContinuation: (header: ParsedTableHeader, current: ParsedTableHeader) => boolean,
  ): TomlSection[] {
    const sections: TomlSection[] = [];
    let current: { header: ParsedTableHeader; startLine: number } | undefined;

    this.lines.forEach((line, index) => {
      const header = parseTableHeader(line);
      if (!header) {
        return;
      }
      if (current && isContinuation(header, current.header)) {
        return;
      }
      if (current) {
        sections.push({ header: current.header, startLine: current.startLine, endLine: index });
        current = undefined;
      }
      if (isStart(header)) {
        current = { header, startLine: index };
      }
    });

    if (current) {
      sections.push({
        header: current.header,
        startLine: current.startLine,
        endLine: this.lines.length,
      });
    }

    return sections;
  }

  sectionText(section: TomlSection): string {
    return this.lines.slice(section.startLine, section.endLine).join('\n');
  }

  replaceSection(section: TomlSection, block: readonly string[]): void {
    const before = this.lines.slice(0, section.startLine);
    const after = this.lines.slice(section.endLine);
    const separator = after.length > 0 && after[0]?.trim() !== '' ? [''] : [];
    this.lines = [...before, ...block, ...separator, ...after];
    this.syncText();
  }

  /**
   * Updates individual keys of an existing section. Only the affected key lines change, so
   * comments, ordering and nested tables inside the block survive an edit.
   *
   * Keys whose value spans several lines or that are defined as a sub-table cannot be rewritten
   * line by line without corrupting the document, so such an update is refused with a clear error
   * instead of producing a broken file.
   */
  patchSection(
    section: TomlSection,
    updates: Readonly<Record<string, TomlValue | null | undefined>>,
  ): void {
    const block = this.lines.slice(section.startLine, section.endLine);
    const header = block[0] ?? '';
    const body = block.slice(1);
    const tailStart = body.findIndex((line) => parseTableHeader(line) !== undefined);
    const topLevel = tailStart === -1 ? body : body.slice(0, tailStart);
    const tail = tailStart === -1 ? [] : body.slice(tailStart);
    const sectionPath = splitKeyPath(section.header.key);

    const items = splitTopLevelItems(topLevel);
    for (const item of items) {
      if (item.kind === 'entry' && item.entry.opaque && updates[item.entry.key] !== undefined) {
        throw new AgentHubError(
          'invalid-config',
          `The key "${item.entry.key}" in ${this.filePath} spans several lines. Edit that value in the file directly.`,
        );
      }
    }

    for (const line of tail) {
      const subHeader = parseTableHeader(line);
      if (!subHeader) {
        continue;
      }
      const path = splitKeyPath(subHeader.key);
      const isSubTable =
        path.length > sectionPath.length &&
        sectionPath.every((part, index) => path[index] === part);
      if (!isSubTable) {
        continue;
      }
      const key = path[sectionPath.length];
      if (key !== undefined && updates[key] !== undefined) {
        throw new AgentHubError(
          'invalid-config',
          `The key "${key}" in ${this.filePath} is defined as a table. Edit that value in the file directly.`,
        );
      }
    }

    const remaining = new Map(Object.entries(updates));
    const patched: string[] = [];

    for (const item of items) {
      if (item.kind === 'raw') {
        patched.push(item.line);
        continue;
      }
      const entry = item.entry;
      if (!remaining.has(entry.key)) {
        patched.push(...entry.lines);
        continue;
      }
      const value = remaining.get(entry.key);
      remaining.delete(entry.key);
      if (value === undefined || value === null) {
        continue;
      }
      const comment = entry.comment ? ` ${entry.comment}` : '';
      patched.push(`${formatTomlKey(entry.key)} = ${formatTomlValue(value)}${comment}`);
    }

    const additions: string[] = [];
    for (const [key, value] of remaining) {
      if (value !== undefined && value !== null) {
        additions.push(`${formatTomlKey(key)} = ${formatTomlValue(value)}`);
      }
    }

    const before = this.lines.slice(0, section.startLine);
    const after = this.lines.slice(section.endLine);
    this.lines = [...before, header, ...additions, ...patched, ...tail, ...after];
    this.syncText();
  }

  removeSection(section: TomlSection): void {
    const before = this.lines.slice(0, section.startLine);
    const after = this.lines.slice(section.endLine);
    while (before.length > 0 && before.at(-1)?.trim() === '') {
      before.pop();
    }
    if (before.length > 0 && after.length > 0) {
      before.push('');
    }
    this.lines = [...before, ...after];
    this.syncText();
  }

  appendBlock(block: readonly string[]): void {
    while (this.lines.length > 0 && this.lines.at(-1)?.trim() === '') {
      this.lines.pop();
    }
    if (this.lines.length > 0) {
      this.lines.push('');
    }
    this.lines.push(...block);
    this.syncText();
  }

  async write(fs: FileSystemPort): Promise<void> {
    await fs.writeFile(this.filePath, this.toString());
  }

  private syncText(): void {
    this.text = this.toString();
  }
}

export function parseTableHeader(line: string): ParsedTableHeader | undefined {
  const trimmed = line.trim();
  const match = /^(\[\[)(.+?)(\]\])$/.exec(trimmed) ?? /^(\[)(.+?)(\])$/.exec(trimmed);
  if (!match) {
    return undefined;
  }
  const isArray = match[1] === '[[';
  const key = match[2]?.trim();
  if (!key) {
    return undefined;
  }
  return { raw: trimmed, key, isArray };
}

export function formatTomlKey(key: string): string {
  return /^[A-Za-z0-9_-]+$/.test(key) ? key : JSON.stringify(key);
}

export type TomlValue = string | number | boolean | Date | readonly TomlValue[] | TomlTableValue;

export type TomlTableValue = { readonly [key: string]: TomlValue | null | undefined };

export function formatTomlValue(value: TomlValue): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => formatTomlValue(item)).join(', ')}]`;
  }
  if (isRecord(value)) {
    const entries = Object.entries(value)
      .filter(([, item]) => item !== undefined && item !== null)
      .map(([key, item]) => `${formatTomlKey(key)} = ${formatTomlValue(item as TomlValue)}`);
    return `{ ${entries.join(', ')} }`;
  }
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : `"${String(value)}"`;
  }
  return String(value);
}

/** Renders a table section, e.g. `[mcp_servers.name]`. Keys without a value are skipped. */
export function renderTable(headerLine: string, values: TomlTableValue): string[] {
  const lines = [headerLine];
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null) {
      continue;
    }
    lines.push(`${formatTomlKey(key)} = ${formatTomlValue(value)}`);
  }
  return lines;
}

/** Splits a dotted TOML key path, respecting quoted segments such as `a."b.c"`. */
export function splitKeyPath(key: string): string[] {
  const segments: string[] = [];
  let current = '';
  let quote: '"' | "'" | undefined;

  for (let index = 0; index < key.length; index += 1) {
    const character = key[index];
    if (quote) {
      if (character === '\\' && quote === '"') {
        const next = key[index + 1];
        if (next !== undefined) {
          current += next;
          index += 1;
          continue;
        }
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
      continue;
    }
    if (character === '.') {
      segments.push(current.trim());
      current = '';
      continue;
    }
    current += character;
  }

  segments.push(current.trim());
  return segments.filter((segment) => segment.length > 0);
}

type TopLevelItem =
  | { readonly kind: 'entry'; readonly entry: TopLevelEntry }
  | { readonly kind: 'raw'; readonly line: string };

interface TopLevelEntry {
  readonly key: string;
  readonly lines: readonly string[];
  readonly comment?: string;
  readonly opaque: boolean;
}

/**
 * Walks the top level of a table block and keeps raw lines (comments, blank lines) in place.
 * Values that continue on further lines are collected and flagged as opaque.
 */
function splitTopLevelItems(lines: readonly string[]): TopLevelItem[] {
  const items: TopLevelItem[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? '';
    const match = /^\s*([A-Za-z0-9_."'-]+)\s*=/.exec(line);
    if (!match?.[1]) {
      items.push({ kind: 'raw', line });
      index += 1;
      continue;
    }

    const key = splitKeyPath(match[1])[0] ?? match[1];
    const value = line.slice(line.indexOf('=') + 1);
    const collected = [line];
    const multilineString = /"""|'''/.test(value);
    let balance = bracketBalance(value);
    index += 1;

    while (!multilineString && balance > 0 && index < lines.length) {
      const next = lines[index] ?? '';
      collected.push(next);
      balance += bracketBalance(next);
      index += 1;
    }

    items.push({
      kind: 'entry',
      entry: {
        key,
        lines: collected,
        comment: collected.length === 1 ? trailingComment(line) : undefined,
        opaque: multilineString || collected.length > 1,
      },
    });
  }

  return items;
}

function bracketBalance(text: string): number {
  let balance = 0;
  let quote: '"' | "'" | undefined;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quote) {
      if (character === '\\' && quote === '"') {
        index += 1;
        continue;
      }
      if (character === quote) {
        quote = undefined;
      }
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === '#') {
      break;
    }
    if (character === '[' || character === '{') {
      balance += 1;
    } else if (character === ']' || character === '}') {
      balance -= 1;
    }
  }
  return balance;
}

function trailingComment(line: string): string | undefined {
  let quote: '"' | "'" | undefined;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (quote) {
      if (character === '\\' && quote === '"') {
        index += 1;
        continue;
      }
      if (character === quote) {
        quote = undefined;
      }
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === '#') {
      return line.slice(index).trimEnd();
    }
  }
  return undefined;
}
