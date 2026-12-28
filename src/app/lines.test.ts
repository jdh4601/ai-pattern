import { expect, test } from '@jest/globals';

import { patternEngine } from '../core';
import { jacket, unwrap } from '../core/sample';
import { describeLines, lineLabel } from './lines';

const { pattern } = unwrap(patternEngine.open(jacket()));
const front = pattern.pieces.find(({ name }) => name === 'Body_Front')!;

test('each line is described by where it is on the screen and by its shape', () => {
  const labels = front.edges.map((edge) => lineLabel(pattern, front, edge));
  expect(new Set(labels).size).toBe(front.edges.length);
  const bottom = front.edges.find(({ points }) => points.every(({ y }) => y === 0))!;
  expect(lineLabel(pattern, front, bottom)).toMatch(/^Body_Front \d번 선 \(아래쪽, 가로 직선\)$/);
  const centre = front.edges.find(({ points }) => points.some(({ x }) => x === -12))!;
  expect(lineLabel(pattern, front, centre)).toMatch(/\(왼쪽, 세로 곡선\)$/);
});

test('every piece gives its size and all of its lines', () => {
  const lines = describeLines(pattern);
  expect(lines).toContainEqual({ label: 'Body_Front 전체 세로 크기', mm: 112 });
  expect(lines).toContainEqual({ label: 'Body_Front 전체 가로 크기', mm: 72 });
  expect(lines).toHaveLength(pattern.pieces.reduce((sum, { edges }) => sum + edges.length + 2, 0));
});

test('a huge file does not send more lines than a request may hold', () => {
  const many = { ...pattern, pieces: Array.from({ length: 400 }, () => front) };
  expect(describeLines(many).length).toBeLessThanOrEqual(500);
});
