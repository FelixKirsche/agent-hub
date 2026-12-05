import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import type { DirectoryEntry, FileSystemPort } from '../../application/ports';

export class NodeFileSystem implements FileSystemPort {
  async readFile(filePath: string): Promise<string | undefined> {
    try {
      return await fs.readFile(filePath, 'utf8');
    } catch (error) {
      if (isMissing(error)) {
        return undefined;
      }
      throw error;
    }
  }

  async writeFile(filePath: string, content: string): Promise<void> {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, content, 'utf8');
  }

  async exists(target: string): Promise<boolean> {
    try {
      await fs.access(target);
      return true;
    } catch {
      return false;
    }
  }

  async isDirectory(target: string): Promise<boolean> {
    try {
      const stats = await fs.stat(target);
      return stats.isDirectory();
    } catch {
      return false;
    }
  }

  async listDirectory(directory: string): Promise<DirectoryEntry[]> {
    try {
      const entries = await fs.readdir(directory, { withFileTypes: true });
      return entries.map((entry) => ({
        name: entry.name,
        isDirectory: entry.isDirectory() || entry.isSymbolicLink(),
      }));
    } catch (error) {
      if (isMissing(error)) {
        return [];
      }
      throw error;
    }
  }

  async createDirectory(directory: string): Promise<void> {
    await fs.mkdir(directory, { recursive: true });
  }

  async remove(target: string): Promise<void> {
    await fs.rm(target, { recursive: true, force: true });
  }

  async copyDirectory(source: string, target: string): Promise<void> {
    await fs.cp(source, target, { recursive: true, force: false, errorOnExist: true });
  }

  async hashDirectory(directory: string): Promise<string> {
    const hash = createHash('sha256');
    for (const relativePath of await collectFiles(directory)) {
      hash.update(relativePath);
      hash.update('\0');
      hash.update(await fs.readFile(path.join(directory, relativePath)));
      hash.update('\0');
    }
    return hash.digest('hex');
  }

  async listSubdirectories(directory: string): Promise<string[]> {
    const entries = await this.listDirectory(directory);
    return entries
      .filter((entry) => entry.isDirectory)
      .map((entry) => entry.name)
      .sort((left, right) => left.localeCompare(right));
  }
}

async function collectFiles(root: string, prefix = ''): Promise<string[]> {
  const directory = path.join(root, prefix);
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const relativePath = prefix ? path.join(prefix, entry.name) : entry.name;
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(root, relativePath)));
    } else if (entry.isFile()) {
      files.push(relativePath.split(path.sep).join('/'));
    }
  }

  return files.sort((left, right) => left.localeCompare(right));
}

function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}
