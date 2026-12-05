import * as vscode from 'vscode';

import type { LoggerPort, ProviderAdapter } from '../application/ports';
import type { McpServerService } from '../application/mcp-server-service';
import type { SkillService } from '../application/skill-service';
import type { McpServer, Skill } from '../domain/model';
import { currentContext, currentSelection } from './context';

export interface HubSnapshot {
  readonly servers: readonly McpServer[];
  readonly skills: readonly Skill[];
  readonly warnings: readonly string[];
}

export interface HubServices {
  readonly mcpServers: McpServerService;
  readonly skills: SkillService;
  readonly adapters: readonly ProviderAdapter[];
}

/** Single source of truth for the three views; refreshes once and notifies all of them. */
export class HubState implements vscode.Disposable {
  private snapshot: HubSnapshot = { servers: [], skills: [], warnings: [] };
  private readonly changed = new vscode.EventEmitter<void>();
  private lastWarningKey = '';
  private running: Promise<void> | undefined;

  readonly onDidChange = this.changed.event;

  constructor(
    private readonly services: HubServices,
    private readonly logger: LoggerPort,
  ) {}

  get data(): HubSnapshot {
    return this.snapshot;
  }

  refresh(): Promise<void> {
    this.running ??= this.load().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async load(): Promise<void> {
    const context = currentContext();
    const selection = currentSelection();
    try {
      const [servers, skills] = await Promise.all([
        this.services.mcpServers.list(context, selection),
        this.services.skills.list(context, selection),
      ]);
      this.snapshot = {
        servers: servers.items,
        skills: skills.items,
        warnings: [...new Set([...servers.warnings, ...skills.warnings])],
      };
      this.changed.fire();
      this.reportWarnings();
    } catch (error) {
      this.logger.error('Refreshing agent-hub failed', error);
      void vscode.window.showErrorMessage(
        'agent-hub: refreshing the overview failed. See the output channel for details.',
      );
    }
  }

  private reportWarnings(): void {
    const key = this.snapshot.warnings.join('|');
    if (key === '' || key === this.lastWarningKey) {
      return;
    }
    this.lastWarningKey = key;
    void vscode.window
      .showWarningMessage(
        'agent-hub: some configuration files could not be read. See the output channel for details.',
        'Show Output',
      )
      .then((choice) => {
        if (choice === 'Show Output') {
          void vscode.commands.executeCommand('workbench.action.output.toggleOutput');
        }
      });
  }

  dispose(): void {
    this.changed.dispose();
  }
}
