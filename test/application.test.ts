import { describe, expect, it } from 'vitest';

import {
  formatArguments,
  formatEnvironmentKeys,
  parseArguments,
  parseEnvironment,
} from '../src/application/parsing';
import {
  parseSkillDocument,
  renderSkillDocument,
  withMetadata,
} from '../src/application/skill-document';

describe('parseArguments', () => {
  it('splits plain arguments', () => {
    expect(parseArguments('-y @playwright/mcp@latest --headless')).toEqual([
      '-y',
      '@playwright/mcp@latest',
      '--headless',
    ]);
  });

  it('keeps quoted arguments together and preserves Windows paths', () => {
    expect(parseArguments('--dir "C:\\Program Files\\app" --empty "" -y')).toEqual([
      '--dir',
      'C:\\Program Files\\app',
      '--empty',
      '',
      '-y',
    ]);
  });

  it('round-trips through formatArguments', () => {
    const args = ['--dir', 'C:\\Program Files\\app', '-y', 'a"b'];
    expect(parseArguments(formatArguments(args))).toEqual(args);
  });
});

describe('parseEnvironment', () => {
  it('parses comma separated pairs and keeps values containing equals signs', () => {
    expect(parseEnvironment('API_KEY=abc, TOKEN=a=b,LOG_LEVEL=debug')).toEqual({
      API_KEY: 'abc',
      TOKEN: 'a=b',
      LOG_LEVEL: 'debug',
    });
  });

  it('rejects entries without a key', () => {
    expect(() => parseEnvironment('novalue')).toThrow(/KEY=value/);
    expect(() => parseEnvironment('sk-a-real-secret')).not.toThrow(/sk-a-real-secret/);
    expect(() => parseEnvironment('1BAD=value')).toThrow(/not a valid environment/);
  });

  it('lists only key names', () => {
    expect(formatEnvironmentKeys({ B: 'secret', A: 'secret' })).toBe('A, B');
  });
});

describe('skill documents', () => {
  const source = [
    '---',
    'name: review',
    'description: Review code',
    'allowed-tools: read',
    '---',
    '',
    '# Review',
    'Steps',
  ].join('\n');

  it('reads name, description and body', () => {
    const document = parseSkillDocument(source, 'fallback');
    expect(document.name).toBe('review');
    expect(document.description).toBe('Review code');
    expect(document.body).toContain('# Review');
  });

  it('keeps unknown frontmatter keys when metadata changes', () => {
    const document = withMetadata(parseSkillDocument(source, 'fallback'), {
      description: 'New text',
    });
    const rendered = renderSkillDocument(document);

    expect(rendered).toContain('description: New text');
    expect(rendered).toContain('allowed-tools: read');
    expect(rendered.endsWith('# Review\nSteps')).toBe(true);
  });

  it('creates frontmatter for documents without one', () => {
    const rendered = renderSkillDocument({
      name: 'new-skill',
      description: 'Does things',
      frontmatter: [],
      body: 'Body',
    });
    expect(rendered.startsWith('---\nname: new-skill\ndescription: Does things\n---')).toBe(true);
  });

  it('uses the directory name when the frontmatter has no name', () => {
    const document = parseSkillDocument('---\ndescription: x\n---\nbody', 'folder-name');
    expect(document.name).toBe('folder-name');
  });
});
