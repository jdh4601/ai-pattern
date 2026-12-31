import type { PatternSession } from '../shared/pattern';
import { patternEngine as engine } from './index';
import { openConfirmed, openTemplate, pieceEnding, templateText } from './testing-templates';

const messageOf = (session: PatternSession, ending: string, part: 'body' | 'sleeve') => {
  const result = engine.preview(session, { kind: 'change-width', part, basis: 'piece', mm: 6, pieces: [{ pieceName: pieceEnding(session, ending).name, copies: 1 }] });
  return result.ok ? '' : result.error.message;
};

test('a width is refused with the lines that fold back, and where they are', () => {
  const session = openConfirmed(templateText('GMH1006F18_AAMA.DXF'), { size: '50' });
  expect(messageOf(session, 'FLS', 'sleeve')).toMatch(/‘GMH1006FLS’.*소매 옆선에서 이어진 선 20\.0mm, 0\.1mm, 88\.5mm.*겹치거나 되돌아가/);
  expect(messageOf(session, 'FFR', 'body')).toMatch(/‘GMH1006FFR’.*\d+\.\dmm.*겹치거나 되돌아가/);
});

test('a sewing line of its own is named as the reason', () => {
  expect(messageOf(openTemplate('GMH2446F17_INCLALLOWANCE_AAMA.DXF'), 'SA', 'sleeve')).toMatch(/‘GMH2446F17SA’.*완성선이 따로 있어/);
});

test('a wrong name still asks for the name', () => {
  const session = openTemplate('GMH1006F18_AAMA.DXF');
  const result = engine.preview(session, { kind: 'change-width', part: 'sleeve', basis: 'piece', mm: 6, pieces: [{ pieceName: '없음', copies: 1 }] });
  expect(result).toMatchObject({ ok: false, error: { message: expect.stringContaining('조각 이름') } });
});
