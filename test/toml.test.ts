import { describe, expect, it } from 'vitest';

import {
  formatTomlValue,
  splitKeyPath,
  TomlDocument,
  renderTable,
} from '../src/infrastructure/config/toml-document';

const codexConfig = `# Global Codex configuration
model = "gpt-5"

[mcp_servers.playwright]
command = "npx"
args = ["-y", "@playwright/mcp@latest"]
# keep this comment
env = { DEBUG = "1" }

[mcp_servers.playwright.tools]
approval = "never"

[mcp_servers."my server"]
url = "https://example.com/mcp"
`;

const vibeConfig = `# Vibe configuration
active_model = "mistral-large-4-0"

[[mcp_servers]]
name = "fetch_server"
transport = "stdio"
command = "uvx"
args = ["mcp-server-fetch"]

[mcp_servers.auth]
type = "static"
api_key_env = "MY_KEY"

[[mcp_servers]]
name = "linear"
transport = "streamable-http"
url = "https://mcp.linear.app/mcp"

[helpers]
timeout = 5
`;

describe('splitKeyPath', () => {
  it('splits quoted and unquoted segments', () => {
    expect(splitKeyPath('mcp_servers."my server"')).toEqual(['mcp_servers', 'my server']);
    expect(splitKeyPath('mcp_servers.playwright.tools')).toEqual([
      'mcp_servers',
      'playwright',
      'tools',
    ]);
  });
});

describe('TomlDocument sections', () => {
  it('finds Codex server sections including their nested tables', () => {
    const document = TomlDocument.parse(codexConfig);
    const sections = document.findSections(
      (header) => {
        const parts = splitKeyPath(header.key);
        return !header.isArray && parts.length === 2 && parts[0] === 'mcp_servers';
      },
      (header, current) => {
        const parts = splitKeyPath(header.key);
        const currentParts = splitKeyPath(current.key);
        return parts[0] === 'mcp_servers' && parts[1] === currentParts[1] && parts.length > 2;
      },
    );

    expect(sections.map((section) => section.header.raw)).toEqual([
      '[mcp_servers.playwright]',
      '[mcp_servers."my server"]',
    ]);
    expect(document.sectionText(sections[0]!)).toContain('[mcp_servers.playwright.tools]');
  });

  it('finds Vibe array elements with their subtables', () => {
    const document = TomlDocument.parse(vibeConfig);
    const sections = document.findSections(
      (header) => header.isArray && splitKeyPath(header.key).join('.') === 'mcp_servers',
      (header, _current) => {
        const parts = splitKeyPath(header.key);
        return !header.isArray && parts[0] === 'mcp_servers' && parts.length > 1;
      },
    );

    expect(sections).toHaveLength(2);
    expect(document.sectionText(sections[0]!)).toContain('[mcp_servers.auth]');
    expect(document.sectionText(sections[1]!)).not.toContain('[helpers]');
  });

  it('patches single keys and keeps comments, unknown keys and nested tables', () => {
    const document = TomlDocument.parse(codexConfig);
    const [section] = document.findSections(
      (header) => header.raw === '[mcp_servers.playwright]',
      (header, current) => header.key.startsWith(`${current.key}.`),
    );

    document.patchSection(section!, { command: 'uvx', env: undefined });
    const text = document.toString();

    expect(text).toContain('# Global Codex configuration');
    expect(text).toContain('# keep this comment');
    expect(text).toContain('command = "uvx"');
    expect(text).toContain('[mcp_servers.playwright.tools]');
    expect(text).not.toContain('env = { DEBUG = "1" }');
  });

  it('replaces a whole section when a block is rendered from scratch', () => {
    const document = TomlDocument.parse(codexConfig);
    const [section] = document.findSections(
      (header) => header.raw === '[mcp_servers.playwright]',
      (header, current) => header.key.startsWith(`${current.key}.`),
    );

    document.replaceSection(section!, renderTable('[mcp_servers.playwright]', { command: 'uvx' }));
    const text = document.toString();

    expect(text).toContain('# Global Codex configuration');
    expect(text).toContain('[mcp_servers."my server"]');
    expect(text).not.toContain('@playwright/mcp@latest');
  });

  it('appends a new block and keeps the file parseable', async () => {
    const document = TomlDocument.parse(codexConfig);
    document.appendBlock(renderTable('[mcp_servers.new]', { command: 'echo' }));

    const parsed = await document.parseObject();
    expect(Object.keys(parsed.mcp_servers as Record<string, unknown>)).toEqual([
      'playwright',
      'my server',
      'new',
    ]);
  });

  it('removes a section without touching its neighbours', () => {
    const document = TomlDocument.parse(vibeConfig);
    const [first] = document.findSections(
      (header) => header.isArray,
      (header) => !header.isArray && splitKeyPath(header.key)[0] === 'mcp_servers',
    );

    document.removeSection(first!);
    const text = document.toString();

    expect(text).not.toContain('fetch_server');
    expect(text).toContain('name = "linear"');
    expect(text).toContain('[helpers]');
    expect(text).toContain('# Vibe configuration');
  });
});

describe('patchSection safety', () => {
  const withSubTable = `[mcp_servers.playwright]
command = "npx" # start the browser server

[mcp_servers.playwright.env]
DEBUG = "1"
`;

  const withMultilineArray = `[mcp_servers.playwright]
args = [
  "-y",
  "@playwright/mcp@latest",
]
`;

  function sectionOf(text: string) {
    const document = TomlDocument.parse(text);
    const [section] = document.findSections(
      (header) => header.raw === '[mcp_servers.playwright]',
      (header, current) => header.key.startsWith(`${current.key}.`),
    );
    return { document, section };
  }

  it('refuses to rewrite a key that is defined as a sub-table', () => {
    const { document, section } = sectionOf(withSubTable);
    expect(() => document.patchSection(section!, { env: { DEBUG: '2' } })).toThrow(
      /defined as a table/,
    );
  });

  it('refuses to rewrite a value that spans several lines', () => {
    const { document, section } = sectionOf(withMultilineArray);
    expect(() => document.patchSection(section!, { args: ['-y', 'x'] })).toThrow(
      /spans several lines/,
    );
  });

  it('keeps a trailing comment when replacing a scalar value', () => {
    const { document, section } = sectionOf(withSubTable);
    document.patchSection(section!, { command: 'uvx' });
    const text = document.toString();

    expect(text).toContain('command = "uvx" # start the browser server');
    expect(text).toContain('[mcp_servers.playwright.env]');
  });
});

describe('formatTomlValue', () => {
  it('renders scalars, arrays and inline tables', () => {
    expect(formatTomlValue('a"b')).toBe('"a\\"b"');
    expect(formatTomlValue(['-y', 'x'])).toBe('["-y", "x"]');
    expect(formatTomlValue({ API_KEY: 'v', DEBUG: 1 })).toBe('{ API_KEY = "v", DEBUG = 1 }');
    expect(formatTomlValue(true)).toBe('true');
  });
});
