import type { AiError, PatternAdvisor } from '../src/shared/ai';
import { err, ok } from '../src/shared/result';
import type { Result } from '../src/shared/result';
import { analysisReply, context, solutionRequest } from '../src/ai/testing';
import { chooseAdvisor, createAiService } from './ai-service';

describe('chooseAdvisor', () => {
  const api = { name: 'api' } as unknown as PatternAdvisor;
  const cli = { name: 'cli' } as unknown as PatternAdvisor;
  const setUp = (stored: Result<string | null, AiError>, env: NodeJS.ProcessEnv = {}) => {
    const createApi = jest.fn((_key: string) => api);
    return { createApi, choose: chooseAdvisor({ readStoredKey: async () => stored, env, createApi, createCli: async () => cli }) };
  };

  it('uses the API with the stored key before the one in the environment', async () => {
    const { choose, createApi } = setUp(ok('stored'), { ANTHROPIC_API_KEY: 'from-env' });
    expect(await choose()).toEqual(ok(api));
    expect(createApi).toHaveBeenCalledWith('stored');
  });

  it('uses the API with the key in the environment', async () => {
    const { choose, createApi } = setUp(ok(null), { ANTHROPIC_API_KEY: 'from-env' });
    expect(await choose()).toEqual(ok(api));
    expect(createApi).toHaveBeenCalledWith('from-env');
  });

  it.each([{}, { ANTHROPIC_API_KEY: ' ' }])('uses the CLI without any key', async (env) => {
    expect(await setUp(ok(null), env).choose()).toEqual(ok(cli));
  });

  it('does not switch to another way when the stored key cannot be read', async () => {
    const failure = err<AiError>({ code: 'missing-key', message: '다시 등록해 주세요.' });
    expect(await setUp(failure, { ANTHROPIC_API_KEY: 'from-env' }).choose()).toEqual(failure);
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
    const propose = jest.fn(async () => ok({ proposals: [], evidence: [] }));
    const service = serviceWith({ analyze, propose });
    expect(await service.analyze('r1', context)).toEqual(ok(analysisReply));
    expect(await service.propose('r2', solutionRequest)).toEqual(ok({ proposals: [], evidence: [] }));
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
