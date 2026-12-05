import * as vscode from 'vscode';

import type { LoggerPort } from '../application/ports';

/**
 * Writes to the `agent-hub` output channel. Callers pass messages, never configuration values, so
 * environment secrets cannot end up in the channel by accident.
 */
export class OutputLogger implements LoggerPort, vscode.Disposable {
  private readonly channel: vscode.OutputChannel;

  constructor() {
    this.channel = vscode.window.createOutputChannel('agent-hub');
  }

  info(message: string): void {
    this.channel.appendLine(`[info] ${message}`);
  }

  warn(message: string): void {
    this.channel.appendLine(`[warn] ${message}`);
  }

  error(message: string, cause?: unknown): void {
    const detail = cause instanceof Error ? cause.message : undefined;
    this.channel.appendLine(`[error] ${message}${detail ? ` (${detail})` : ''}`);
  }

  show(): void {
    this.channel.show(true);
  }

  dispose(): void {
    this.channel.dispose();
  }
}
