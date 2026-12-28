import { loadPatternRules } from './rules';

describe('loadPatternRules', () => {
  it('loads the mandatory pattern domain and geometric integrity rulebook', () => {
    const rules = loadPatternRules();
    expect(rules.length).toBeGreaterThan(200);
    expect(rules).toContain('목둘레');
    expect(rules).toContain('카라');
    expect(rules).toContain('모순');
    expect(rules).toContain('frontNeckDepth');
  });
});
