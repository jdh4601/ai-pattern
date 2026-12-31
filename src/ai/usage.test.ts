import type { ContextUsage } from '../shared/ai';
import { err, ok } from '../shared/result';
import { createCliAdvisor } from './advisor';
import { sendWithAgyCli } from './agy-cli';
import { agyFailure, agyResult, createFakeAgy } from './agy-testing';
import { sendWithApi, type ApiClient } from './api';
import { EMPTY_OUTCOME, readLine } from './cli-result';
import { NEW_SESSION, readServerLine } from './codex-messages';
import { answering, createFakeServer } from './codex-server-testing';
import { ANALYSIS_FORMAT } from './contract';
import { aiError } from './errors';
import { sendWithFallback } from './fallback';
import { analysisReply, context } from './testing';
import { readAgyUsage, readClaudeUsage, readCodexExecUsage, readCodexServerUsage } from './usage';

describe('usage parsers', () => {
  it('reads last.totalTokens and modelContextWindow from Codex app-server notifications', () => {
    const params = {
      threadId: 't1',
      turnId: 'turn-1',
      tokenUsage: {
        total: { totalTokens: 50_000, inputTokens: 45_000, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 5_000, reasoningOutputTokens: 0 },
        last: { totalTokens: 12_920, inputTokens: 11_000, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 1_920, reasoningOutputTokens: 0 },
        modelContextWindow: 258_400,
      },
    };
    expect(readCodexServerUsage(params, 'gpt-6.2-sol')).toEqual({
      model: 'gpt-6.2-sol', usedTokens: 12_920, contextWindow: 258_400,
    });
    expect(readCodexServerUsage({ ...params, tokenUsage: { ...params.tokenUsage, modelContextWindow: null } }, 'gpt-6.2-sol')).toEqual({
      model: 'gpt-6.2-sol', usedTokens: 12_920, contextWindow: null,
    });
    expect(readCodexServerUsage({ ...params, tokenUsage: { ...params.tokenUsage, modelContextWindow: 0 } }, 'gpt-6.2-sol')).toEqual({
      model: 'gpt-6.2-sol', usedTokens: 12_920, contextWindow: null,
    });
    expect(readCodexServerUsage({ tokenUsage: { last: { totalTokens: 0 }, modelContextWindow: 258_400 } }, 'gpt-6.2-sol')).toBeNull();
    expect(readCodexServerUsage({ bad: true }, 'gpt-6.2-sol')).toBeNull();
  });

  it('reads codex exec turn.completed usage without fabricating a context window', () => {
    expect(readCodexExecUsage({ type: 'turn.completed', usage: { input_tokens: 1200, cached_input_tokens: 300, output_tokens: 450 } }, 'gpt-6.2-sol'))
      .toEqual({ model: 'gpt-6.2-sol', usedTokens: 1650, contextWindow: null });
    expect(readCodexExecUsage({ type: 'turn.completed', usage: { total_tokens: 2100 } }, 'gpt-6.2-sol'))
      .toEqual({ model: 'gpt-6.2-sol', usedTokens: 2100, contextWindow: null });
    expect(readCodexExecUsage({ type: 'turn.completed' }, 'gpt-6.2-sol')).toBeNull();
    expect(readCodexExecUsage({ type: 'turn.completed', usage: { input_tokens: -1, output_tokens: 10 } }, 'gpt-6.2-sol')).toBeNull();
  });

  it('reads Gemini agy result usage when reported and returns null when absent or malformed', () => {
    expect(readAgyUsage({ status: 'SUCCESS', usage: { input_tokens: 800, output_tokens: 200 } }, 'gemini-4-neon-high'))
      .toEqual({ model: 'gemini-4-neon-high', usedTokens: 1000, contextWindow: 1_048_576 });
    expect(readAgyUsage({ status: 'SUCCESS', model: 'gemini-4-neon', stats: { total_tokens: 3400, context_window: 1_000_000 } }, 'gemini-4-neon-high'))
      .toEqual({ model: 'gemini-4-neon', usedTokens: 3400, contextWindow: 1_000_000 });
    expect(readAgyUsage({ status: 'SUCCESS', usage_metadata: { promptTokenCount: 500, candidatesTokenCount: 150 } }, 'gemini-4-neon-high'))
      .toEqual({ model: 'gemini-4-neon-high', usedTokens: 650, contextWindow: 1_048_576 });
    expect(readAgyUsage({ status: 'SUCCESS', usage: { total_tokens: 36_806 } }, 'gemini-helium-medium'))
      .toEqual({ model: 'gemini-helium-medium', usedTokens: 36_806, contextWindow: 1_048_576 });
    expect(readAgyUsage({ status: 'SUCCESS', usage: { total_tokens: 10 } }, 'some-other-model')?.contextWindow).toBeNull();
    expect(readAgyUsage({ status: 'SUCCESS', response: '{}' }, 'gemini-4-neon-high')).toBeNull();
    expect(readAgyUsage({ status: 'SUCCESS', usage: 'unexpected' }, 'gemini-4-neon-high')).toBeNull();
  });

  it('reads Claude API message.usage including cache tokens and applies the 1M window only to claude-opus-5-6', () => {
    const raw = {
      input_tokens: 1000,
      cache_creation_input_tokens: 2500,
      cache_read_input_tokens: 500,
      output_tokens: 300,
    };
    expect(readClaudeUsage(raw, 'claude-opus-5-6')).toEqual({
      model: 'claude-opus-5-6', usedTokens: 4300, contextWindow: 1_000_000,
    });
    expect(readClaudeUsage(raw, 'claude-opus-5-6-20260101')).toEqual({
      model: 'claude-opus-5-6-20260101', usedTokens: 4300, contextWindow: 1_000_000,
    });
    expect(readClaudeUsage(raw, 'claude-other')).toEqual({
      model: 'claude-other', usedTokens: 4300, contextWindow: null,
    });
    expect(readClaudeUsage(undefined, 'claude-opus-5-6')).toBeNull();
    expect(readClaudeUsage({ input_tokens: 0, output_tokens: 0 }, 'claude-opus-5-6')).toBeNull();
  });
});

describe('backend integration', () => {
  it('captures thread/tokenUsage/updated in codex-messages without failing on malformed usage', () => {
    const question = { prompt: 'q', images: [], schema: {} };
    let session = NEW_SESSION;
    session = readServerLine(session, JSON.stringify({
      id: 2,
      result: { thread: { id: 't1' }, model: 'gpt-6.2-sol', modelProvider: 'openai', approvalPolicy: 'never', sandbox: { type: 'readOnly' } },
    }), question).session;
    session = readServerLine(session, JSON.stringify({
      method: 'thread/tokenUsage/updated',
      params: { threadId: 't1', turnId: '1', tokenUsage: { bad: true } },
    }), question).session;
    expect(session.isUnusable).toBe(false);
    expect(session.outcome.usage).toBeNull();

    session = readServerLine(session, JSON.stringify({
      method: 'thread/tokenUsage/updated',
      params: {
        threadId: 't1',
        turnId: '1',
        tokenUsage: {
          total: { totalTokens: 20_000, inputTokens: 18_000, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 2_000, reasoningOutputTokens: 0 },
          last: { totalTokens: 12_920, inputTokens: 11_000, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 1_920, reasoningOutputTokens: 0 },
          modelContextWindow: 258_400,
        },
      },
    }), question).session;
    expect(session.isUnusable).toBe(false);
    expect(session.outcome.usage).toEqual({ model: 'gpt-6.2-sol', usedTokens: 12_920, contextWindow: 258_400 });
  });

  it('keeps turn.completed successful in cli-result even when usage is missing or malformed', () => {
    const withUsage = readLine(EMPTY_OUTCOME, JSON.stringify({
      type: 'turn.completed',
      usage: { input_tokens: 1000, output_tokens: 250 },
    }));
    expect(withUsage.completed).toBe(true);
    expect(withUsage.usage).toEqual({ model: 'gpt-6.2-sol', usedTokens: 1250, contextWindow: null });

    const broken = readLine(EMPTY_OUTCOME, JSON.stringify({ type: 'turn.completed', usage: 'bad' }));
    expect(broken.completed).toBe(true);
    expect(broken.usage).toBeNull();
  });

  it('attaches Codex app-server usage to SymptomAnalysis returned by createCliAdvisor', async () => {
    const usageEvent = {
      method: 'thread/tokenUsage/updated',
      params: {
        threadId: 't',
        turnId: '1',
        tokenUsage: {
          total: { totalTokens: 12_920, inputTokens: 11_000, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 1_920, reasoningOutputTokens: 0 },
          last: { totalTokens: 12_920, inputTokens: 11_000, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 1_920, reasoningOutputTokens: 0 },
          modelContextWindow: 258_400,
        },
      },
    };
    const fake = await createFakeServer({ events: [...answering(JSON.stringify(analysisReply)).slice(0, -1), usageEvent, answering(JSON.stringify(analysisReply)).at(-1)!] });
    const advisor = createCliAdvisor({
      executable: fake.executable, workingDirectory: fake.directory, env: {},
      readAttachment: async () => err({ message: 'missing' }),
    });
    const result = await advisor.analyze(context, undefined, () => undefined);
    expect(result.ok && result.value.usage).toEqual({ model: 'gpt-6.2-sol', usedTokens: 12_920, contextWindow: 258_400 });
  });

  it('asks Gemini first and GPT only when Gemini cannot answer', async () => {
    const gpt = await createFakeServer({ events: answering(JSON.stringify(analysisReply)) });
    const askWith = async (body: string) => {
      const gemini = await createFakeAgy(body);
      const result = await createCliAdvisor({
        executable: gpt.executable, agyExecutable: gemini.executable, workingDirectory: gpt.directory, env: {},
        readAttachment: async () => err({ message: 'missing' }),
      }).analyze(context, undefined, () => undefined);
      return { result, argv: (await gemini.lastCall()).argv };
    };
    const first = await askWith(agyResult({ status: 'SUCCESS', response: JSON.stringify(analysisReply), usage: { total_tokens: 500 } }));
    expect(first.argv).toContain('gemini-helium-medium');
    expect(first.result.ok && first.result.value.usage?.model).toBe('gemini-helium-medium');
    const second = await askWith(agyFailure('RESOURCE_EXHAUSTED: quota exceeded'));
    expect(second.result.ok).toBe(true);
    expect(second.result.ok && second.result.value.usage?.model).not.toBe('gemini-helium-medium');
  });

  it('reports Gemini usage from agy result event and succeeds normally when usage is malformed', async () => {
    const withUsage = await createFakeAgy(agyResult({
      status: 'SUCCESS',
      structured_output: { ok: true },
      response: '',
      usage: { input_tokens: 900, output_tokens: 100 },
    }));
    const seen: ContextUsage[] = [];
    const send1 = sendWithAgyCli({ executable: withUsage.executable, workingDirectory: withUsage.directory, env: process.env });
    expect(await send1({ system: 's', content: [{ type: 'text', text: 'q' }], format: ANALYSIS_FORMAT, onUsage: (u) => seen.push(u) }))
      .toEqual(ok('{"ok":true}'));
    expect(seen).toEqual([{ model: 'gemini-helium-medium', usedTokens: 1000, contextWindow: 1_048_576 }]);

    const malformed = await createFakeAgy(agyResult({
      status: 'SUCCESS',
      structured_output: { ok: true },
      response: '',
      usage: { input_tokens: 'nan' },
    }));
    const seen2: ContextUsage[] = [];
    const send2 = sendWithAgyCli({ executable: malformed.executable, workingDirectory: malformed.directory, env: process.env });
    expect(await send2({ system: 's', content: [{ type: 'text', text: 'q' }], format: ANALYSIS_FORMAT, onUsage: (u) => seen2.push(u) }))
      .toEqual(ok('{"ok":true}'));
    expect(seen2).toEqual([]);
  });

  it('reports Claude API usage and does not leak primary usage across fallback', async () => {
    const client = {
      messages: {
        stream: () => ({
          finalMessage: async () => ({
            model: 'claude-opus-5-6',
            stop_reason: 'end_turn',
            content: [{ type: 'text', text: '{"ok":true}' }],
            usage: { input_tokens: 200, cache_creation_input_tokens: 100, cache_read_input_tokens: 50, output_tokens: 75 },
          }),
        }),
      },
    } as unknown as ApiClient;
    const seen: ContextUsage[] = [];
    await sendWithApi(client)({ system: 's', content: [], format: ANALYSIS_FORMAT, onUsage: (u) => seen.push(u) });
    expect(seen).toEqual([{ model: 'claude-opus-5-6', usedTokens: 425, contextWindow: 1_000_000 }]);

    const fallbackSeen: ContextUsage[] = [];
    const primary = async (req: { onUsage?(u: ContextUsage): void }) => {
      req.onUsage?.({ model: 'gpt-6.2-sol', usedTokens: 999, contextWindow: 1000 });
      return err(aiError('rate-limited'));
    };
    const fallback = async () => ok('from-fallback');
    await sendWithFallback(primary, fallback)({
      system: 's', content: [], format: ANALYSIS_FORMAT, onUsage: (u) => fallbackSeen.push(u),
    });
    expect(fallbackSeen).toEqual([]);
  });
});
