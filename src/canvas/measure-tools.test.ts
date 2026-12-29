import {
  SNAP_LABELS,
  SNAP_RADIUS_PX,
  formatMeasureCm,
  isMeasureTool,
  resolveSnapPoint,
  snapModeForKey,
} from './measure-tools';
import { createSampleSession } from './test-fixture';

describe('measure tool helpers', () => {
  it('maps F1~F4 keys to SnapMode values', () => {
    expect(snapModeForKey('F1')).toBe('endpoint');
    expect(snapModeForKey('F2')).toBe('free');
    expect(snapModeForKey('F3')).toBe('intersection');
    expect(snapModeForKey('F4')).toBe('midpoint');
    expect(snapModeForKey('F5')).toBeNull();
    expect(snapModeForKey('Enter')).toBeNull();
  });

  it('identifies measurement tools and Korean snap labels', () => {
    expect(isMeasureTool('length')).toBe(true);
    expect(isMeasureTool('tape')).toBe(true);
    expect(isMeasureTool('select')).toBe(false);
    expect(isMeasureTool('select')).toBe(false);
    expect(SNAP_LABELS.endpoint).toBe('끝점');
    expect(SNAP_LABELS.free).toBe('임의점');
    expect(SNAP_LABELS.intersection).toBe('교점');
    expect(SNAP_LABELS.midpoint).toBe('중점');
  });

  it('formats millimetres with one decimal cm using shared formatCm', () => {
    expect(formatMeasureCm(146.451)).toBe('14.6 cm');
    expect(formatMeasureCm(440)).toBe('44.0 cm');
  });

  it('resolves snap points via engine.snap using screen-scaled radius', () => {
    const session = createSampleSession();
    const snappedPoint = { x: 100, y: 200 };
    const snap = jest.fn(() => snappedPoint);

    const hit = resolveSnapPoint(session, { snap }, { x: 102, y: 201 }, 'midpoint', 2);
    expect(snap).toHaveBeenCalledWith(session, { x: 102, y: 201 }, 'midpoint', SNAP_RADIUS_PX / 2);
    expect(hit).toEqual({ point: snappedPoint, snapped: true });

    const missSnap = jest.fn(() => null);
    const miss = resolveSnapPoint(session, { snap: missSnap }, { x: 15, y: 25 }, 'free', 1);
    expect(miss).toEqual({ point: { x: 15, y: 25 }, snapped: false });
  });
});
