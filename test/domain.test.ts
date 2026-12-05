import { describe, expect, it } from 'vitest';

import {
  mergeMcpServers,
  mergeSkills,
  type McpServerEntry,
  type SkillEntry,
} from '../src/domain/model';

function entry(
  name: string,
  provider: 'codex' | 'claude-code' | 'copilot' | 'mistral-vibe',
  filePath: string,
): McpServerEntry {
  return {
    provider,
    scope: 'project',
    filePath,
    definition: {
      name,
      transport: 'stdio',
      command: 'npx',
      args: ['-y', 'server'],
      env: {},
      enabled: true,
    },
  };
}

describe('mergeMcpServers', () => {
  it('merges the same server defined in several files into one node', () => {
    const servers = mergeMcpServers([
      entry('playwright', 'claude-code', '/repo/.mcp.json'),
      entry('playwright', 'copilot', '/repo/.mcp.json'),
    ]);

    expect(servers).toHaveLength(1);
    expect(servers[0]?.providers).toEqual(['claude-code', 'copilot']);
    expect(servers[0]?.filePaths).toEqual(['/repo/.mcp.json']);
    expect(servers[0]?.toggleable).toBe(false);
  });

  it('keeps servers with the same name in different scopes apart and marks toggle support', () => {
    const global = {
      ...entry('playwright', 'codex', '/home/.codex/config.toml'),
      scope: 'global' as const,
    };
    const servers = mergeMcpServers(
      [global, entry('playwright', 'copilot', '/repo/.mcp.json')],
      new Set(['codex']),
    );

    expect(servers).toHaveLength(2);
    expect(servers.find((server) => server.scope === 'global')?.toggleable).toBe(true);
    expect(servers.find((server) => server.scope === 'project')?.toggleable).toBe(false);
  });
});

describe('mergeSkills', () => {
  it('keeps one location when providers share a skill directory', () => {
    const shared = '/home/.agents/skills';
    const entries: SkillEntry[] = [
      {
        name: 'review',
        description: 'Review code',
        scope: 'global',
        directory: `${shared}/review`,
        skillFile: `${shared}/review/SKILL.md`,
        providers: ['codex'],
      },
      {
        name: 'review',
        description: 'Review code',
        scope: 'global',
        directory: `${shared}/review`,
        skillFile: `${shared}/review/SKILL.md`,
        providers: ['mistral-vibe'],
      },
    ];

    const skills = mergeSkills(entries);
    expect(skills).toHaveLength(1);
    expect(skills[0]?.locations).toHaveLength(1);
    expect(skills[0]?.providers).toEqual(['codex', 'mistral-vibe']);
  });

  it('reports several locations when a skill exists in provider-specific directories', () => {
    const skills = mergeSkills([
      {
        name: 'review',
        description: '',
        scope: 'project',
        directory: '/repo/.claude/skills/review',
        skillFile: '/repo/.claude/skills/review/SKILL.md',
        providers: ['claude-code'],
      },
      {
        name: 'review',
        description: '',
        scope: 'project',
        directory: '/repo/.github/skills/review',
        skillFile: '/repo/.github/skills/review/SKILL.md',
        providers: ['copilot'],
      },
    ]);

    expect(skills[0]?.locations).toHaveLength(2);
    expect(skills[0]?.providers).toEqual(['claude-code', 'copilot']);
  });
});
