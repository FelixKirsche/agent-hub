import path from 'node:path';
import * as vscode from 'vscode';

import type {
  FileSystemPort,
  LoggerPort,
  ProviderAdapter,
  ProviderContext,
} from '../application/ports';

/**
 * Watches every configuration file and skill directory the adapters know about, so external edits
 * (by the agent CLIs themselves or by hand) show up without pressing refresh.
 */
export class ConfigWatchers implements vscode.Disposable {
  private watchers: vscode.FileSystemWatcher[] = [];
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly adapters: readonly ProviderAdapter[],
    private readonly fs: FileSystemPort,
    private readonly onChange: () => void,
    private readonly logger: LoggerPort,
  ) {}

  async rebuild(context: ProviderContext): Promise<void> {
    this.disposeWatchers();

    const files = new Set<string>();
    const directories = new Set<string>();

    for (const adapter of this.adapters) {
      for (const store of await adapter.mcpStores(context)) {
        files.add(store.filePath);
      }
      for (const directory of adapter.skillDirectories(context)) {
        directories.add(directory.directory);
      }
    }

    for (const file of files) {
      await this.watchPath(path.dirname(file), path.basename(file));
    }
    for (const directory of directories) {
      await this.watchPath(directory, '**/SKILL.md');
    }
    this.logger.info(
      `Watching ${files.size} configuration files and ${directories.size} skill directories.`,
    );
  }

  /**
   * Watches from the deepest directory that exists. Directories such as `.claude` may not exist
   * yet, and a watcher on a missing base would never fire.
   */
  private async watchPath(target: string, pattern: string): Promise<void> {
    let base = target;
    const prefix: string[] = [];
    while (!(await this.fs.isDirectory(base)) && path.dirname(base) !== base) {
      prefix.unshift(path.basename(base));
      base = path.dirname(base);
    }
    const glob = [...prefix, pattern].join('/');
    this.watch(vscode.Uri.file(base), glob);
  }

  private watch(base: vscode.Uri, pattern: string): void {
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(base, pattern),
    );
    watcher.onDidChange(() => this.schedule());
    watcher.onDidCreate(() => this.schedule());
    watcher.onDidDelete(() => this.schedule());
    this.watchers.push(watcher);
  }

  private schedule(): void {
    if (this.timer) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.onChange();
    }, 250);
  }

  private disposeWatchers(): void {
    for (const watcher of this.watchers) {
      watcher.dispose();
    }
    this.watchers = [];
  }

  dispose(): void {
    if (this.timer) {
      clearTimeout(this.timer);
    }
    this.disposeWatchers();
  }
}
