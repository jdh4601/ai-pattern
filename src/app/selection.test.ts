import { patternEngine as coreEngine } from '../core/index';
import { unwrap } from '../core/sample';
import { templateText } from '../core/testing-templates';
import type { EdgeRole, Measurements, PatternSession } from '../shared/pattern';
import { err, ok } from '../shared/result';
import { describeSelection, toPatternContext } from './selection';

const measurements: Measurements = {
  frontNeckHalf: 125.6, backNeckHalf: 105.1, neckTotal: 461.5, collarLength: 439.8, frontNeckDepth: 81,
  frontNeckWidth: 78, backNeckWidth: 89, frontShoulder: 146.5, backShoulder: 145.8, armholeTotal: 515.2,
};
const roles: readonly EdgeRole[] = ['front-neck', 'front-shoulder', 'back-shoulder', 'back-neck', 'collar-attach', 'front-armhole', 'other'];
const session = {
  pattern: {
    styleName: 'POLO', size: '50',
    pieces: [{ id: 'p', name: 'FR', edges: roles.map((role) => ({ id: role, role, points: [{ x: 0, y: 0 }, { x: 30, y: 40 }] })) }],
  },
  measurements: ok(measurements),
} as unknown as PatternSession;
const engine = { preview: () => err({ code: 'invalid-geometry', message: '' } as const) };
const pick = (...ids: EdgeRole[]) => describeSelection(session, ids.map((edgeId) => ({ pieceId: 'p', edgeId })));

test('the front neck and shoulder give the rows of screen 1-1', () => {
  expect(pick('front-neck', 'front-shoulder')).toEqual({
    labels: ['앞목둘레', '앞어깨선'],
    selected: [{ label: '앞목너비 (반쪽)', mm: 78 }, { label: '앞어깨선', mm: 146.5 }],
    related: [{ label: '뒤어깨선', mm: 145.8 }, { label: '카라 달림선', mm: 439.8 }],
  });
});

test('a selected line is not repeated as a related one', () => {
  expect(pick('front-shoulder', 'back-shoulder').related).toEqual([]);
});

test('edges sharing a role make one row', () => {
  const twice = describeSelection(session, [{ pieceId: 'p', edgeId: 'front-neck' }, { pieceId: 'p', edgeId: 'front-neck' }]);
  expect(twice.selected).toHaveLength(1);
});

test('an unnamed line shows its own length', () => {
  expect(pick('other')).toEqual({ labels: ['선택한 선'], selected: [{ label: '선택한 선 길이', mm: 50 }], related: [] });
});

test('named lines fall back to their own length when the garment cannot be measured', () => {
  const unmeasured = { ...session, measurements: { ok: false, error: { code: 'pieces-unidentified', message: '' } } } as PatternSession;
  expect(describeSelection(unmeasured, [{ pieceId: 'p', edgeId: 'front-neck' }]))
    .toEqual({ labels: ['앞목둘레'], selected: [{ label: '앞목둘레 길이', mm: 50 }], related: [] });
});

test('the AI context carries the question, the selection and every attachment', () => {
  const question = { text: '카라가 처져요', selectionLabels: ['앞목둘레'], attachments: [{ id: 'a' }, { id: 'b' }] } as never;
  expect(toPatternContext(engine, session, question, [{ pieceId: 'p', edgeId: 'front-neck' }])).toEqual({
    question: '카라가 처져요', styleName: 'POLO', size: '50', pieceNames: ['FR'], pieceKinds: [null],
    selection: [{ label: '앞목너비 (반쪽)', mm: 78 }, { label: '선택한 선: 앞목둘레', mm: 50 }], measurements, attachmentIds: ['a', 'b'],
  });
});

test('the AI is told the kind of each piece, and nothing where it is unknown', () => {
  const session = unwrap(coreEngine.open(templateText('GLX4802S19_AAMA.DXF')));
  const asked = { text: '소매를 줄여 주세요', selectionLabels: [], edges: [], attachments: [] };
  expect(toPatternContext(coreEngine, session, asked, []).pieceKinds).toEqual(['바지', '바지', '바지']);
});
