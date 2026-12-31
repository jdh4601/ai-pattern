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
    expect(analyze).toHaveBeenCalledWith(context, expect.any(AbortSignal), expect.any(Function));
    expect(propose).toHaveBeenCalledWith(solutionRequest, expect.any(AbortSignal), expect.any(Function));
  });

  it('passes on the text of an answer with its request, but not after a cancellation', async () => {
    const onDraft = jest.fn();
    let write: (text: string) => void = () => undefined;
    const analyze: PatternAdvisor['analyze'] = (_context, signal, draft) => new Promise((resolve) => {
      write = draft!;
      signal!.addEventListener('abort', () => resolve(err({ code: 'cancelled', message: '' })));
    });
    const service = createAiService({ choose: async () => ok({ analyze } as PatternAdvisor), checkAttachments: () => ok(undefined), onDraft });
    const pending = service.analyze('r1', context);
    await settled();
    write('첫 문장.');
    service.cancel('r1');
    write('첫 문장. 둘째 문장.');
    await pending;
    expect(onDraft.mock.calls).toEqual([['r1', '첫 문장.', undefined]]);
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

  it('aborts the previous request when the same requestId is reused and keeps the newer controller cancellable', async () => {
    const { signals, analyze } = waiting();
    const service = serviceWith({ analyze });
    const first = service.analyze('same', context);
    await settled();
    const second = service.analyze('same', context);
    await settled();

    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);
    expect(await first).toMatchObject({ ok: false, error: { code: 'cancelled' } });

    // Finishing the first request must not delete the second request's controller.
    service.cancel('same');
    expect(signals[1]?.aborted).toBe(true);
    expect(await second).toMatchObject({ ok: false, error: { code: 'cancelled' } });
  });

  it('deduplicates attachmentIds before size checks and before calling analyze or propose', async () => {
    const checkAttachments = jest.fn(() => ok(undefined));
    const analyze = jest.fn(async () => ok(analysisReply));
    const propose = jest.fn(async () => ok({ summary: '', proposals: [], evidence: [] }));
    const service = serviceWith({ analyze, propose }, checkAttachments);

    await service.analyze('r1', { ...context, attachmentIds: ['a', 'b', 'a', 'b'] });
    await service.propose('r2', { ...solutionRequest, attachmentIds: ['x', 'x', 'y'] });

    expect(checkAttachments).toHaveBeenNthCalledWith(1, ['a', 'b']);
    expect(checkAttachments).toHaveBeenNthCalledWith(2, ['x', 'y']);
    expect(analyze).toHaveBeenCalledWith(expect.objectContaining({ attachmentIds: ['a', 'b'] }), expect.any(AbortSignal), expect.any(Function));
    expect(propose).toHaveBeenCalledWith(expect.objectContaining({ attachmentIds: ['x', 'y'] }), expect.any(AbortSignal), expect.any(Function));
  });

  it('propagates choose failure, handles propose errors/cancellation, and cleans up after throws', async () => {
    const chooseFail = createAiService({
      choose: async () => err({ code: 'missing-key', message: '키 없음' }),
      checkAttachments: () => ok(undefined),
    });
    expect(await chooseFail.propose('r1', solutionRequest)).toEqual(err({ code: 'missing-key', message: '키 없음' }));

    let given: AbortSignal | undefined;
    const throwing = serviceWith({
      analyze: async (_context, signal) => { given = signal; throw new Error('boom'); },
    });
    await expect(throwing.analyze('r2', context)).rejects.toThrow('boom');
    throwing.cancelAll();
    expect(given?.aborted).toBe(false); // The failed request is no longer listed as running.
  });
});
