import type { FileSystemPort, LoggerPort, ProviderAdapter } from '../../application/ports';
import { ClaudeCodeAdapter } from './claude-code';
import { CodexAdapter } from './codex';
import { CopilotAdapter } from './copilot';
import { MistralVibeAdapter } from './mistral-vibe';

/**
 * Composition of the supported providers. Adding a provider means implementing
 * `ProviderAdapter` and adding one line here - nothing in the services or the UI changes.
 */
export function createProviderAdapters(
  fs: FileSystemPort,
  logger: LoggerPort,
): readonly ProviderAdapter[] {
  return [
    new CodexAdapter(fs, logger),
    new ClaudeCodeAdapter(fs, logger),
    new CopilotAdapter(fs, logger),
    new MistralVibeAdapter(fs, logger),
  ];
}

export { ClaudeCodeAdapter, CodexAdapter, CopilotAdapter, MistralVibeAdapter };
