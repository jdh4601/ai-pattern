import { isSupported, quantitiesIn } from './quantities';

describe('quantitiesIn and isSupported unit conversion round-trips', () => {
  const valuesMm = [0.5, 1, 2.5, 5, 7, 12.5, 25.4, 81, 439.8, 461.5] as const;

  test.each(valuesMm)('mm <-> cm round-trip supports %s mm across Korean and Latin units', (mm) => {
    const cm = Number((mm / 10).toFixed(4));
    const fromMm = quantitiesIn(`${mm}mm`);
    const fromCm = quantitiesIn(`${cm}cm`);
    const fromKoCm = quantitiesIn(`${cm}센치`);
    const fromKoMm = quantitiesIn(`${mm}밀리미터`);

    expect(isSupported(fromCm[0]!, fromMm)).toBe(true);
    expect(isSupported(fromMm[0]!, fromCm)).toBe(true);
    expect(isSupported(fromKoCm[0]!, fromMm)).toBe(true);
    expect(isSupported(fromKoMm[0]!, fromCm)).toBe(true);
  });

  test.each([0.25, 0.5, 1, 1.5, 2.25, 10])('inch <-> mm round-trip supports %s inch', (inches) => {
    const mm = Number((inches * 25.4).toFixed(2));
    const fromIn = quantitiesIn(`${inches} inch`);
    const fromKoIn = quantitiesIn(`${inches}인치`);
    const fromMm = quantitiesIn(`${mm}mm`);

    expect(isSupported(fromMm[0]!, fromIn)).toBe(true);
    expect(isSupported(fromIn[0]!, fromMm)).toBe(true);
    expect(isSupported(fromKoIn[0]!, fromMm)).toBe(true);
  });

  test('supports fractions and mixed fractions in inches', () => {
    const halfInch = quantitiesIn('1/2 in');
    expect(halfInch[0]?.mm).toBeCloseTo(12.7, 4);
    expect(isSupported(quantitiesIn('12.7mm')[0]!, halfInch)).toBe(true);

    const mixed = quantitiesIn('1 1/4 inch');
    expect(mixed[0]?.mm).toBeCloseTo(31.75, 4);
    expect(isSupported(quantitiesIn('31.8mm')[0]!, mixed)).toBe(true);
  });

  test('propagates the trailing unit across range expressions and ignores counters/list markers', () => {
    const range = quantitiesIn('5~7mm 사이로 조정합니다.');
    expect(range.map((q) => q.mm)).toEqual([5, 7]);
    expect(range.map((q) => q.step)).toEqual([1, 1]);

    const cmRange = quantitiesIn('0.5-0.7cm 범위');
    expect(cmRange.map((q) => q.mm)).toEqual([5, 7]);
    expect(cmRange.map((q) => q.step)).toEqual([1, 1]);

    expect(quantitiesIn('1. 원인 2가지를 확인했습니다. 3개 항목 중 1순위')).toEqual([]);
    // 안쪽 is NOT the counter 안
    expect(quantitiesIn('5mm 안쪽으로 옮깁니다.').map((q) => q.mm)).toEqual([5]);
    // 밀리면 is a verb, but a particle after 밀리 leaves it a unit
    expect(quantitiesIn('2 밀리면 다시 박습니다.')[0]?.mm).toBeNull();
    expect(quantitiesIn('7밀리는 많습니다.')[0]?.mm).toBe(7);
  });

  test('enforces rounding tolerance (step/2 up to a tenth of an inch, display error 0.05mm) and rejects coarse steps', () => {
    const source = quantitiesIn('461.5mm');
    // step = 1mm => rounding tolerance = 0.5mm: 462mm matches 461.5mm, 463mm does NOT.
    expect(isSupported(quantitiesIn('462mm')[0]!, source)).toBe(true);
    expect(isSupported(quantitiesIn('463mm')[0]!, source)).toBe(false);

    // step = 10mm (whole cm > COARSEST_STEP_MM) => rounding = 0, only DISPLAY_ERROR_MM (0.05mm) applies!
    expect(isSupported(quantitiesIn('46cm')[0]!, quantitiesIn('460.04mm'))).toBe(true);
    expect(isSupported(quantitiesIn('46cm')[0]!, quantitiesIn('462mm'))).toBe(false);

    // Zero is always supported; unitless numbers require exact normalized digit match
    expect(isSupported(quantitiesIn('0.0cm')[0]!, [])).toBe(true);
    expect(isSupported(quantitiesIn('50')[0]!, quantitiesIn('50.0mm'))).toBe(true);
    expect(isSupported(quantitiesIn('51')[0]!, quantitiesIn('50.0mm'))).toBe(false);
  });

  test('handles dates/versions as unitless parts and ignores zero-denominator ranges safely', () => {
    const parts = quantitiesIn('2026.12.28');
    expect(parts.map((q) => q.number)).toEqual(['2026', '12', '28']);
    expect(parts.every((q) => q.mm === null)).toBe(true);

    // "5~0mm": next.number is 0 so factor = 0/0 = NaN -> falls back cleanly without NaN mm.
    const zeroEnd = quantitiesIn('5~0mm');
    expect(zeroEnd[0]?.mm).toBeNull();
    expect(zeroEnd[1]?.mm).toBe(0);
  });

  test('does not ignore numbers followed by punctuation mid-sentence and gives fractions zero rounding step', () => {
    // Mid-sentence number followed by '.' or ')' is NOT a leading list marker.
    expect(quantitiesIn('앞목 둘레는 455.').map((q) => q.number)).toEqual(['455']);
    expect(quantitiesIn('앞목 (7)').map((q) => q.number)).toEqual(['7']);

    // Fractions have step = 0 so "1/2 mm" (0.5mm) does not get 0.5mm whole-mm rounding tolerance.
    const halfMm = quantitiesIn('1/2 mm');
    expect(halfMm[0]?.step).toBe(0);
    expect(isSupported(halfMm[0]!, quantitiesIn('0.9mm'))).toBe(false);
    expect(isSupported(halfMm[0]!, quantitiesIn('0.52mm'))).toBe(true);
  });
});
