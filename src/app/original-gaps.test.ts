import { seamEngine } from '../core';
import { openConfirmed, templateText } from '../core/testing-templates';
import { originalGaps } from './original-gaps';

const gapsOf = (file: string) => originalGaps(seamEngine.measureSeams(openConfirmed(templateText(file))).seams);

test('the notch differences that SS17 already has around the sleeve are listed as points to check', () => {
  const [cap, ...rest] = gapsOf('SS17_M_POLO_REG_ASTM.DXF');
  expect(rest).toEqual([]);
  expect(cap!.text).toMatch(/^암홀·소매산 \(.*SL1\): 노치 구간 차이 .*3\.1mm.*-3\.1mm/);
});

test('the front difference of GMX1416 is listed, and a collar with its own ratio is not', () => {
  const texts = gapsOf('GMX1416S18_AAMA.DXF').map(({ text }) => text);
  expect(texts.join('\n')).toContain('4.2mm');
  expect(texts.join('\n')).not.toContain('목둘레');
}, 60_000);
