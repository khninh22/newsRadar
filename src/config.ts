import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { z } from 'zod';
import { CATEGORIES, SOURCE_TYPES, type Source } from './types.ts';

const httpUrl = z.string().refine((value) => /^https?:\/\//i.test(value) && URL.canParse(value), 'URL phải là http hoặc https');
const positive = z.number().int().positive();

export const sourceSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9_]+$/, 'id chỉ gồm chữ thường, số và _'),
  name: z.string().min(1),
  type: z.enum(SOURCE_TYPES),
  url: httpUrl,
  category: z.enum(CATEGORIES),
  interval_minutes: positive,
  trust: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  block: z.array(z.string().min(1)).default([]),
  only: z.array(z.string().min(1)).default([]),
});

export const perCategory = z.strictObject({
  security: positive,
  ai: positive,
  tech: positive,
  deal: positive,
});

const configSchema = z.strictObject({
  thresholds: perCategory,
  retention_days: positive,
  web: z.strictObject({ port: positive.max(65535) }),
  batching: z.strictObject({ max_items: positive, max_wait_minutes: perCategory }),
  ai: z.strictObject({
    providers: z.array(
      z.strictObject({
        id: z.string().min(1),
        base_url: httpUrl,
        model: z.string().min(1),
        api_key_env: z.string().min(1),
        /** Sent only when set; lower values spend fewer tokens on reasoning models. */
        reasoning_effort: z.enum(['low', 'medium', 'high']).optional(),
        max_requests_per_day: positive,
        max_tokens_per_day: positive,
      }),
    ),
  }),
});

export type Config = z.infer<typeof configSchema>;

function explain(error: z.ZodError): string {
  return error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
}

export function loadSources(path: string): Source[] {
  const raw: unknown = parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(raw) || raw.length === 0) throw new Error(`${path}: cần một danh sách nguồn`);
  const seen = new Set<string>();
  return raw.map((entry: unknown, index) => {
    const id = (entry as { id?: unknown } | null)?.id ?? `thứ ${index + 1}`;
    const result = sourceSchema.safeParse(entry);
    if (!result.success) throw new Error(`${path}: nguồn ${String(id)} không hợp lệ: ${explain(result.error)}`);
    if (seen.has(result.data.id)) throw new Error(`${path}: nguồn ${result.data.id} bị khai báo hai lần`);
    seen.add(result.data.id);
    return result.data;
  });
}

export function loadConfig(path: string): Config {
  const result = configSchema.safeParse(parse(readFileSync(path, 'utf8')));
  if (!result.success) throw new Error(`${path} không hợp lệ: ${explain(result.error)}`);
  return result.data;
}
