export interface ParsedSkillDocument {
  readonly name: string;
  readonly description: string;
  /** Raw frontmatter lines, so unknown keys survive an update. */
  readonly frontmatter: readonly string[];
  readonly body: string;
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n?/;

/** Minimal SKILL.md reader: YAML frontmatter for `name` and `description`, rest is body. */
export function parseSkillDocument(text: string, fallbackName: string): ParsedSkillDocument {
  const match = FRONTMATTER.exec(text);
  if (!match) {
    return { name: fallbackName, description: '', frontmatter: [], body: text };
  }

  const frontmatter = (match[1] ?? '')
    .split(/\r?\n/)
    .filter((line, index, lines) => !(line === '' && index === lines.length - 1));

  return {
    name: readField(frontmatter, 'name') ?? fallbackName,
    description: readField(frontmatter, 'description') ?? '',
    frontmatter,
    body: text.slice(match[0].length),
  };
}

export function renderSkillDocument(document: ParsedSkillDocument): string {
  const lines = document.frontmatter.filter(
    (line) => !isField(line, 'name') && !isField(line, 'description'),
  );
  const header = [
    field('name', document.name),
    field('description', document.description),
    ...lines,
  ];
  const body = document.body.replace(/^\r?\n/, '');
  return `---\n${header.join('\n')}\n---\n\n${body}`;
}

export function withMetadata(
  document: ParsedSkillDocument,
  patch: { readonly name?: string; readonly description?: string },
): ParsedSkillDocument {
  return {
    ...document,
    name: patch.name ?? document.name,
    description: patch.description ?? document.description,
  };
}

function readField(lines: readonly string[], key: string): string | undefined {
  for (const line of lines) {
    if (!isField(line, key)) {
      continue;
    }
    const raw = line.slice(line.indexOf(':') + 1).trim();
    if (raw === '' || raw === '>' || raw === '|') {
      return undefined;
    }
    return unquote(raw);
  }
  return undefined;
}

function isField(line: string, key: string): boolean {
  return new RegExp(`^${key}\\s*:`, 'i').test(line);
}

function unquote(value: string): string {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

function field(key: string, value: string): string {
  return `${key}: ${quote(value)}`;
}

function quote(value: string): string {
  if (value === '' || /^[A-Za-z0-9][A-Za-z0-9 ._@/()'-]*$/.test(value)) {
    return value;
  }
  return JSON.stringify(value);
}
