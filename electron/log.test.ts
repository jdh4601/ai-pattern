import { errorCode, logFailure } from './log';

describe('errorCode and logFailure', () => {
  it('extracts string error codes and returns null for non-objects or non-string codes', () => {
    expect(errorCode(Object.assign(new Error('nope'), { code: 'ENOENT' }))).toBe('ENOENT');
    expect(errorCode({ code: 42 })).toBeNull();
    expect(errorCode(null)).toBeNull();
    expect(errorCode('ENOENT')).toBeNull();
  });

  it('logs code, then name, then typeof without ever leaking error messages', () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      logFailure('op1', Object.assign(new Error('/secret/path'), { code: 'EACCES' }));
      logFailure('op2', new TypeError('sk-ant-secret'));
      logFailure('op3', 'raw secret string');
      logFailure('op4', { name: 123 });
      expect(spy.mock.calls).toEqual([
        ['[ai-pattern] op1 failed: EACCES'],
        ['[ai-pattern] op2 failed: TypeError'],
        ['[ai-pattern] op3 failed: string'],
        ['[ai-pattern] op4 failed: object'],
      ]);
      expect(JSON.stringify(spy.mock.calls)).not.toMatch(/secret|sk-ant/);
    } finally {
      spy.mockRestore();
    }
  });
});
