import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { JsonConfigFile } from '../src/infrastructure/config/json-config';
import { NodeFileSystem } from '../src/infrastructure/fs/node-file-system';

describe('JsonConfigFile', () => {
  let directory: string;
  const fs = new NodeFileSystem();

  beforeEach(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'agent-hub-json-'));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('writes a server entry and keeps comments and unknown properties', async () => {
    const filePath = path.join(directory, '.mcp.json');
    await writeFile(
      filePath,
      [
        '{',
        '  // Keep this comment',
        '  "mcpServers": {',
        '    "existing": { "command": "echo", "custom": true }',
        '  },',
        '  "other": 1',
        '}',
        '',
      ].join('\n'),
    );

    const file = new JsonConfigFile(fs, filePath);
    await file.set(['mcpServers', 'playwright'], { type: 'stdio', command: 'npx' });

    const text = await readFile(filePath, 'utf8');
    expect(text).toContain('// Keep this comment');
    expect(text).toContain('"custom": true');
    expect(text).toContain('"playwright"');

    const parsed = await file.readObject();
    expect(parsed.other).toBe(1);
  });

  it('creates a file that does not exist yet', async () => {
    const filePath = path.join(directory, 'nested', 'mcp-config.json');
    const file = new JsonConfigFile(fs, filePath);
    await file.set(['mcpServers', 'a'], { command: 'x' });

    expect(JSON.parse(await readFile(filePath, 'utf8'))).toEqual({
      mcpServers: { a: { command: 'x' } },
    });
  });

  it('removes a property and keeps empty objects intact in the source', async () => {
    const filePath = path.join(directory, 'mcp.json');
    await writeFile(
      filePath,
      '{\n  "mcpServers": {\n    "a": { "command": "x" },\n    "b": { "command": "y" }\n  }\n}\n',
    );

    const file = new JsonConfigFile(fs, filePath);
    await file.set(['mcpServers', 'a'], undefined);

    const parsed = await file.readObject();
    expect(Object.keys(parsed.mcpServers as Record<string, unknown>)).toEqual(['b']);
  });
});
