import { z } from 'zod';

import type { ContextUsage } from '../shared/ai';

const nonNegativeInt = z.number().int().min(0);
const positiveInt = z.number().int().positive();

const parsePositiveInt = (value: unknown): number | null => {
  const parsed = positiveInt.safeParse(value);
  return parsed.success ? parsed.data : null;
};

const parseNonNegativeInt = (value: unknown): number | null => {
  const parsed = nonNegativeInt.safeParse(value);
  return parsed.success ? parsed.data : null;
};

const firstNonNegative = (record: Record<string, unknown>, keys: readonly string[]): number | null => {
  for (const key of keys) {
    const parsed = parseNonNegativeInt(record[key]);
    if (parsed !== null) return parsed;
  }
  return null;
};

const firstPositive = (record: Record<string, unknown>, keys: readonly string[]): number | null => {
  for (const key of keys) {
    const parsed = parsePositiveInt(record[key]);
    if (parsed !== null) return parsed;
  }
  return null;
};

const codexServerParams = z.object({
  tokenUsage: z.object({
    last: z.object({ totalTokens: nonNegativeInt }),
    modelContextWindow: z.unknown().optional(),
  }),
});

/** Reads Codex `app-server` `thread/tokenUsage/updated` params using `last.totalTokens` and `modelContextWindow`. */
export const readCodexServerUsage = (params: unknown, model: string): ContextUsage | null => {
  const parsed = codexServerParams.safeParse(params);
  if (!parsed.success || parsed.data.tokenUsage.last.totalTokens <= 0) return null;
  return {
    model,
    usedTokens: parsed.data.tokenUsage.last.totalTokens,
    contextWindow: parsePositiveInt(parsed.data.tokenUsage.modelContextWindow),
  };
};

const codexExecUsage = z.object({
  total_tokens: nonNegativeInt.optional(),
  input_tokens: nonNegativeInt.optional(),
  output_tokens: nonNegativeInt.optional(),
});

/** Reads `codex exec` `turn.completed` usage. `codex exec` does not report a context window. */
export const readCodexExecUsage = (event: unknown, model: string): ContextUsage | null => {
  if (!event || typeof event !== 'object' || !('usage' in event)) return null;
  const parsed = codexExecUsage.safeParse((event as { usage?: unknown }).usage);
  if (!parsed.success) return null;
  const { total_tokens: total, input_tokens: input, output_tokens: output } = parsed.data;
  const usedTokens = total ?? (input !== undefined && output !== undefined ? input + output : undefined);
  return usedTokens !== undefined && usedTokens > 0 ? { model, usedTokens, contextWindow: null } : null;
};

const AGY_USAGE_KEYS = ['usage', 'token_usage', 'tokenUsage', 'usage_metadata', 'usageMetadata', 'stats'] as const;
const TOTAL_KEYS = ['total_tokens', 'totalTokens', 'total_token_count', 'totalTokenCount'] as const;
const INPUT_KEYS = ['input_tokens', 'inputTokens', 'prompt_tokens', 'promptTokens', 'prompt_token_count', 'promptTokenCount'] as const;
const OUTPUT_KEYS = ['output_tokens', 'outputTokens', 'completion_tokens', 'completionTokens', 'candidates_token_count', 'candidatesTokenCount'] as const;
const WINDOW_KEYS = ['model_context_window', 'modelContextWindow', 'context_window', 'contextWindow'] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * `agy` does not report the context window.
 * Source: https://ai.google.dev/gemini-api/docs/models/gemini-helium and .../gemini-4-neon
 */
const GEMINI_CONTEXT_WINDOW = 1_048_576;
const geminiContextWindow = (model: string): number | null => (/^gemini-(?:helium|4-neon)(?:-|$)/.test(model) ? GEMINI_CONTEXT_WINDOW : null);

/** Reads token usage from an Antigravity CLI (`agy`) `result` object when reported. */
export const readAgyUsage = (result: unknown, fallbackModel: string): ContextUsage | null => {
  if (!isRecord(result)) return null;
  const model = typeof result.model === 'string' && result.model.trim() !== '' ? result.model.trim() : fallbackModel;
  const container = AGY_USAGE_KEYS.map((key) => result[key]).find(isRecord);
  if (!container) return null;
  const total = firstPositive(container, TOTAL_KEYS);
  const input = firstNonNegative(container, INPUT_KEYS);
  const output = firstNonNegative(container, OUTPUT_KEYS);
  const summed = input !== null && output !== null ? input + output : null;
  const usedTokens = total ?? (summed !== null && summed > 0 ? summed : null);
  if (usedTokens === null) return null;
  const contextWindow = firstPositive(container, WINDOW_KEYS) ?? firstPositive(result, WINDOW_KEYS) ?? geminiContextWindow(model);
  return { model, usedTokens, contextWindow };
};

/**
 * Confirmed context window for Claude Opus 5.6 (1M tokens).
 * Source: https://platform.claude.com/docs/en/models/opus-5-6/overview
 */
const CLAUDE_OPUS_5_6_CONTEXT_WINDOW = 1_000_000;

const claudeContextWindow = (model: string): number | null =>
  model === 'claude-opus-5-6' || model.startsWith('claude-opus-5-6-') ? CLAUDE_OPUS_5_6_CONTEXT_WINDOW : null;

const claudeUsage = z.object({
  input_tokens: nonNegativeInt,
  output_tokens: nonNegativeInt,
  cache_creation_input_tokens: nonNegativeInt.nullish(),
  cache_read_input_tokens: nonNegativeInt.nullish(),
});

/** Reads Claude API `message.usage`. Uses the documented context window only for claude-opus-5-6. */
export const readClaudeUsage = (usage: unknown, model: string): ContextUsage | null => {
  const parsed = claudeUsage.safeParse(usage);
  if (!parsed.success) return null;
  const { input_tokens: input, output_tokens: output, cache_creation_input_tokens: created, cache_read_input_tokens: read } = parsed.data;
  const usedTokens = input + (created ?? 0) + (read ?? 0) + output;
  return usedTokens > 0 ? { model, usedTokens, contextWindow: claudeContextWindow(model) } : null;
};
