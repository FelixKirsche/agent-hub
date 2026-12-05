import path from 'node:path';

import type { FileSystemPort, ProviderContext } from '../../application/ports';

/**
 * Walks up from `startDir` until a file exists. Stops at `stopDir` (usually the home directory) so
 * a configuration outside the project tree is never picked up.
 */
export async function findConfigUpwards(
  fs: FileSystemPort,
  startDir: string,
  relativePath: string,
  stopDir: string,
): Promise<string | undefined> {
  let current = path.resolve(startDir);
  const stop = path.resolve(stopDir);

  for (;;) {
    // The home directory itself is never treated as project scope.
    if (current === stop) {
      return undefined;
    }
    const candidate = path.join(current, relativePath);
    if (await fs.exists(candidate)) {
      return candidate;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return undefined;
    }
    current = parent;
  }
}

export function resolveHome(context: ProviderContext, envName: string, fallback: string): string {
  const override = context.env[envName];
  return override && override.trim() !== '' ? override : path.join(context.homeDir, fallback);
}

export function projectPath(context: ProviderContext, ...segments: string[]): string | undefined {
  if (!context.workspaceRoot) {
    return undefined;
  }
  return path.join(context.workspaceRoot, ...segments);
}
