import { CLI_ERRORS, EMPTY_OUTCOME, errorForEnd, explainFailure, readLine, toReply } from './cli-result';

describe('readLine', () => {
  it('ignores non-object JSON lines and preserves final_answer over later untagged messages', () => {
    let outcome = EMPTY_OUTCOME;
    for (const raw of ['not json', 'null', '123', '"text"']) {
      outcome = readLine(outcome, raw);
    }
    expect(outcome).toEqual(EMPTY_OUTCOME);

    outcome = readLine(outcome, JSON.stringify({
      type: 'item.completed',
      item: { type: 'agent_message', phase: 'final_answer', text: 'final' },
    }));
    outcome = readLine(outcome, JSON.stringify({
      type: 'item.completed',
      item: { type: 'agent_message', text: 'later-untagged' },
    }));
    expect(outcome.text).toBe('final');
    expect(outcome.hasFinalAnswer).toBe(true);
  });

  it('captures top-level error events without marking failed', () => {
    const next = readLine(EMPTY_OUTCOME, JSON.stringify({ type: 'error', message: 'rate limit hit' }));
    expect(next).toMatchObject({ failed: false, errorMessage: 'rate limit hit' });
  });
});

describe('explainFailure and errorForEnd', () => {
  it('ignores Warning: lines in stderr and prefers the service error message over stderr', () => {
    const warningOnly = 'Warning: rate limit feature flag deprecated\n';
    expect(explainFailure(null, warningOnly, CLI_ERRORS)).toBeUndefined();

    const preferred = explainFailure('{"status":402,"error":"billing"}', 'rate limit exceeded', CLI_ERRORS);
    expect(preferred?.code).toBe('no-credit');

    expect(explainFailure(null, 'flag provided but not defined: -json', CLI_ERRORS)).toEqual(CLI_ERRORS.outdated);
  });

  it('maps every ProcessEnd kind accurately', () => {
    expect(errorForEnd('cancelled', CLI_ERRORS)).toMatchObject({ code: 'cancelled' });
    expect(errorForEnd('not-found', CLI_ERRORS)).toEqual(CLI_ERRORS.notInstalled);
    expect(errorForEnd('not-started', CLI_ERRORS)).toEqual(CLI_ERRORS.notStarted);
    expect(errorForEnd('closed', CLI_ERRORS)).toBeUndefined();
    expect(errorForEnd('timed-out', CLI_ERRORS)).toBeUndefined();
  });

  it('treats completed && failed as a failure and returns invalid-response on unknown failed error', () => {
    const reply = toReply(
      { text: '{"ok":true}', hasFinalAnswer: true, completed: true, failed: true, errorMessage: 'mystery error', usage: null },
      '',
      CLI_ERRORS.exited,
    );
    expect(reply).toMatchObject({ ok: false, error: { code: 'invalid-response' } });
  });
});
