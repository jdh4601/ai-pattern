import type { AiError, PatternAdvisor } from '../src/shared/ai';
import { err, ok } from '../src/shared/result';
import type { Result } from '../src/shared/result';
import { analysisReply, context, solutionRequest } from '../src/ai/testing';
import { chooseAdvisor, createAiService } from './ai-service';

describe('chooseAdvisor', () => {
  const api = { name: 'api' } as unknown as PatternAdvisor;
  const cli = { name: 'cli' } as unknown as PatternAdvisor;
  const setUp = (stored: Result<string | null, AiError>) => {
    const createApi = jest.fn((_key: string) => api);
    return { createApi, choose: chooseAdvisor({ readStoredKey: async () => stored, createApi, createCli: async () => cli }) };
  };

  it('uses the API with the stored key', async () => {
    const { choose, createApi } = setUp(ok('stored'));
    expect(await choose()).toEqual(ok(api));
    expect(createApi).toHaveBeenCalledWith('stored');
  });

  it('uses the CLI without a stored key, even when the environment has one', async () => {
    const env = jest.replaceProperty(process, 'env', { ...process.env, ANTHROPIC_API_KEY: 'from-env' });
    const { choose, createApi } = setUp(ok(null));
    expect(await choose()).toEqual(ok(cli));
    expect(createApi).not.toHaveBeenCalled();
    env.restore();
  });

  it('does not switch to another way when the stored key cannot be read', async () => {
    const failure = err<AiError>({ code: 'missing-key', message: '다시 등록해 주세요.' });
    expect(await setUp(failure).choose()).toEqual(failure);
  });
});

describe('createAiService', () => {
  const waiting = () => {
    const signals: AbortSignal[] = [];
    const analyze: PatternAdvisor['analyze'] = (_context, signal) => new Promise((resolve) => {
      signals.push(signal!);
      signal!.addEventListener('abort', () => resolve(err({ code: 'cancelled', message: '취소' })));
    });
    return { signals, analyze };
  };
  const serviceWith = (advisor: Partial<PatternAdvisor>, checkAttachments = (): Result<void, { message: string }> => ok(undefined)) =>
    createAiService({ choose: async () => ok(advisor as PatternAdvisor), checkAttachments });
  const settled = () => new Promise((resolve) => { setImmediate(resolve); });

  it('passes requests on and returns the reply', async () => {
    const analyze = jest.fn(async () => ok(analysisReply));
    const propose = jest.fn(async () => ok({ summary: '', proposals: [], evidence: [] }));
    const service = serviceWith({ analyze, propose });
    expect(await service.analyze('r1', context)).toEqual(ok(analysisReply));
    expect(await service.propose('r2', solutionRequest)).toEqual(ok({ summary: '', proposals: [], evidence: [] }));
    expect(analyze).toHaveBeenCalledWith(context, expect.any(AbortSignal));
    expect(propose).toHaveBeenCalledWith(solutionRequest, expect.any(AbortSignal));
  });

  it('cancels only the given request', async () => {
    const { signals, analyze } = waiting();
    const service = serviceWith({ analyze });
    const first = service.analyze('r1', context);
    void service.analyze('r2', context);
    await settled();
    service.cancel('r1');
    service.cancel('unknown');
    expect(await first).toMatchObject({ error: { code: 'cancelled' } });
    expect(signals.map(({ aborted }) => aborted)).toEqual([true, false]);
    service.cancelAll();
    expect(signals[1]!.aborted).toBe(true);
  });

  it('honours a cancellation that arrives while the way to connect is being chosen', async () => {
    const analyze = jest.fn();
    const service = createAiService({ choose: async () => ok({ analyze } as unknown as PatternAdvisor), checkAttachments: () => ok(undefined) });
    const pending = service.analyze('r1', context);
    service.cancel('r1');
    expect(await pending).toMatchObject({ error: { code: 'cancelled' } });
    expect(analyze).not.toHaveBeenCalled();
  });

  it('refuses attachments that are too large together', async () => {
    const analyze = jest.fn();
    const service = serviceWith({ analyze }, () => err({ message: '너무 큽니다.' }));
    expect(await service.analyze('r1', context)).toEqual(err({ code: 'attachment-unreadable', message: '너무 큽니다.' }));
    expect(analyze).not.toHaveBeenCalled();
  });
});
