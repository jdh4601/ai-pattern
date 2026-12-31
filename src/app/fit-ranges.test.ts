import { patternEngine as engine } from '../core';
import { openConfirmed, templateText } from '../core/testing-templates';
import { describeFitRanges } from './fit-ranges';
import { toPatternContext } from './selection';

const session = openConfirmed(templateText('GMX1016S18_AAMA.DXF'));

test('tells for each direction the largest first fitting amount that applies', () => {
  const caps = describeFitRanges(engine, session).filter(({ change }) => change === '소매산 높이');
  expect(caps.length).toBeGreaterThan(0);
  for (const { pieces, plus, minus } of caps) {
    const works = (mm: number) => engine.preview(session, { kind: 'change-sleeve-cap', mm, pieceNames: pieces[0]! }).ok;
    expect(minus).toBe(3);
    expect(works(-3)).toBe(true);
    expect(works(-5)).toBe(false);
    if (plus > 0) expect(works(plus)).toBe(true);
  }
});

test('the question carries the ranges, computed once for one drawing', () => {
  const preview = jest.fn(engine.preview);
  const asked = { text: '당깁니다', selectionLabels: [], edges: [], attachments: [] };
  const counted = { ...engine, preview };
  const first = toPatternContext(counted, session, asked, []).fittingRanges;
  const calls = preview.mock.calls.length;
  expect(first?.length).toBeGreaterThan(0);
  expect(describeFitRanges(counted, session)).toBe(describeFitRanges(counted, session));
  expect(preview.mock.calls.length).toBe(calls);
});
