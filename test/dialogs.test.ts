import { describe, expect, it, vi } from 'vitest';

vi.mock('vscode', () => ({
  window: {
    showInputBox: vi.fn(),
    showQuickPick: vi.fn(),
    showErrorMessage: vi.fn(),
    showWarningMessage: vi.fn(),
  },
  workspace: {
    workspaceFolders: undefined,
    getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback }),
  },
  Uri: { file: (filePath: string) => ({ fsPath: filePath }) },
}));

import { mergeHeaders, parseHeaders } from '../src/application/parsing';
import { filterEnabledAdapters } from '../src/presentation/wizard';

type Adapter = import('../src/application/ports').ProviderAdapter;

function adapter(id: Adapter['id'], label: string): Adapter {
  return {
    id,
    label,
    capabilities: { mcpServers: true, skills: true, toggleMcpServer: true, httpTransport: true },
    mcpStores: async () => [],
    skillDirectories: () => [],
  };
}

const adapters: Adapter[] = [
  adapter('codex', 'OpenAI Codex'),
  adapter('claude-code', 'Claude Code'),
  adapter('copilot', 'GitHub Copilot'),
  adapter('mistral-vibe', 'Mistral Vibe'),
];

describe('parseHeaders', () => {
  it('parses a comma separated KEY=value list', () => {
    expect(parseHeaders('X-Api-Key=abc, Accept=application/json')).toEqual({
      'X-Api-Key': 'abc',
      Accept: 'application/json',
    });
  });

  it('ignores empty entries and keeps values containing an equals sign', () => {
    expect(parseHeaders(' Authorization = Bearer a=b,,\n')).toEqual({
      Authorization: 'Bearer a=b',
    });
  });

  it('rejects entries without a key', () => {
    expect(() => parseHeaders('Authorization Bearer abc123')).toThrow(
      'Expected KEY=value pairs separated by commas.',
    );
  });

  it('rejects invalid header names without echoing the input', () => {
    const input = 'Bad Header=secret-value';
    const messages: string[] = [];
    try {
      parseHeaders(input);
    } catch (error) {
      messages.push(error instanceof Error ? error.message : String(error));
    }

    expect(messages).toHaveLength(1);
    expect(messages[0]).not.toContain('Bad Header');
    expect(messages[0]).not.toContain('secret-value');
  });
});

describe('mergeHeaders', () => {
  it('keeps existing headers when the update is empty', () => {
    const existing = { Authorization: 'Bearer old', Accept: 'application/json' };
    expect(mergeHeaders(existing, {})).toEqual(existing);
  });

  it('overrides only the keys that are mentioned', () => {
    const existing = { Authorization: 'Bearer old', 'X-Trace': 'on' };
    expect(mergeHeaders(existing, parseHeaders('Authorization=Bearer new'))).toEqual({
      Authorization: 'Bearer new',
      'X-Trace': 'on',
    });
  });
});

describe('filterEnabledAdapters', () => {
  it('returns only enabled adapters', () => {
    expect(filterEnabledAdapters(adapters, ['codex', 'copilot']).map((item) => item.id)).toEqual([
      'codex',
      'copilot',
    ]);
  });

  it('returns every adapter when the setting is unset', () => {
    expect(filterEnabledAdapters(adapters, undefined)).toHaveLength(adapters.length);
  });
});
