import { z } from 'zod';

const scalar = z.union([z.string(), z.number(), z.boolean()]);

/** Configurations in the wild mix strings and scalars for env values; everything becomes a string. */
const stringMap = z
  .record(scalar)
  .transform((value) =>
    Object.fromEntries(Object.entries(value).map(([key, item]) => [key, String(item)])),
  );

const stringList = z
  .array(z.union([z.string(), z.number()]))
  .transform((items) => items.map(String));

export const codexServerSchema = z
  .object({
    command: z.string().optional(),
    args: stringList.optional(),
    env: stringMap.optional(),
    url: z.string().optional(),
    enabled: z.boolean().optional(),
    http_headers: stringMap.optional(),
  })
  .passthrough();

export const vibeServerSchema = z
  .object({
    name: z.string(),
    transport: z.string().optional(),
    command: z.string().optional(),
    args: stringList.optional(),
    env: stringMap.optional(),
    url: z.string().optional(),
    headers: stringMap.optional(),
  })
  .passthrough();

export const jsonServerSchema = z
  .object({
    type: z.enum(['stdio', 'local', 'http', 'sse', 'streamable-http']).optional(),
    command: z.string().optional(),
    args: stringList.optional(),
    env: stringMap.optional(),
    url: z.string().optional(),
    headers: stringMap.optional(),
  })
  .passthrough();

export type JsonServerConfig = z.infer<typeof jsonServerSchema>;

/** TOML accepts `streamable-http`; the UI only distinguishes stdio, http and sse. */
export function normalizeTransport(
  value: string | undefined,
  url: string | undefined,
): 'stdio' | 'http' | 'sse' {
  if (value === 'stdio') {
    return 'stdio';
  }
  if (value === 'sse') {
    return 'sse';
  }
  if (value === 'http' || value === 'streamable-http') {
    return 'http';
  }
  return url ? 'http' : 'stdio';
}
