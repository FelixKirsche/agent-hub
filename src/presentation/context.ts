import os from 'node:os';
import * as vscode from 'vscode';

import type { ProviderContext } from '../application/ports';
import type { ProviderScopeSelection } from '../application/inputs';
import type { ProviderId, Scope } from '../domain/model';
import { SCOPE_LABELS } from '../domain/model';

export function currentContext(): ProviderContext {
  const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  return {
    homeDir: os.homedir(),
    workspaceRoot,
    env: process.env,
  };
}

export function currentSelection(): ProviderScopeSelection {
  const configuration = vscode.workspace.getConfiguration('agentHub');
  const providers = configuration.get<ProviderId[]>('enabledProviders');
  const scopes: Scope[] = [];
  if (configuration.get<boolean>('showGlobalScope', true)) {
    scopes.push('global');
  }
  if (configuration.get<boolean>('showProjectScope', true)) {
    scopes.push('project');
  }
  return { providers, scopes };
}

export function confirmDestructiveActions(): boolean {
  return vscode.workspace
    .getConfiguration('agentHub')
    .get<boolean>('confirmDestructiveActions', true);
}

export function scopeLabel(scope: Scope): string {
  return SCOPE_LABELS[scope];
}

export function workspaceFolderUri(): vscode.Uri | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri;
}
