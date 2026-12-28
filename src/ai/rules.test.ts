import * as fs from 'node:fs';
import { loadPatternRules } from './rules';

describe('loadPatternRules', () => {
  it('loads and caches the mandatory pattern domain and geometric integrity rulebook', () => {
    const first = loadPatternRules();
    const second = loadPatternRules();
    expect(second).toBe(first);
    expect(first.length).toBeGreaterThan(200);
    expect(first).toContain('목둘레');
    expect(first).toContain('카라');
    expect(first).toContain('모순');
    expect(first).toContain('frontNeckDepth');
  });

  it('throws when the rulebook file is empty or whitespace-only', () => {
    jest.isolateModules(() => {
      const isolatedFs = require('node:fs') as typeof fs;
      const spy = jest.spyOn(isolatedFs, 'readFileSync').mockReturnValueOnce('   \n\t ');
      try {
        const { loadPatternRules: freshLoad } = require('./rules') as typeof import('./rules');
        expect(() => freshLoad()).toThrow(/empty/i);
      } finally {
        spy.mockRestore();
      }
    });
  });
});
