import { strict as assert } from 'node:assert';
import test from 'node:test';
import { advance, DURATION, IMPACT_TIME, motionById, motions, phaseIndexAt, phaseRange, stillFor } from '../src/motions.ts';

test('every motion has ordered phases inside the clip, with impact at F60', () => {
  for (const motion of motions) {
    const times = motion.phases.map(p => p.time);
    assert.equal(times[0], 0, motion.id);
    assert.deepEqual([...times].sort((a, b) => a - b), times, motion.id);
    assert(times.every(t => t < DURATION), motion.id);
    assert(motion.phases.some(p => p.id === 'impact' && p.time === IMPACT_TIME), motion.id);
    assert.equal(new Set(motion.phases.map(p => p.id)).size, motion.phases.length, motion.id);
    for (const p of motion.phases) assert(p.cue && p.mistake && p.checks.length, `${motion.id}/${p.id}`);
  }
  assert.equal(motionById('putt-long')?.clip, 'putt_long');
  assert.equal(motionById('nope'), undefined);
});

test('phase lookup and ranges follow the timeline', () => {
  const swing = motionById('swing')!;
  assert.equal(swing.phases[phaseIndexAt(swing, 0)].id, 'address');
  assert.equal(swing.phases[phaseIndexAt(swing, IMPACT_TIME)].id, 'impact');
  assert.equal(swing.phases[phaseIndexAt(swing, IMPACT_TIME - .01)].id, 'downswing');
  assert.equal(swing.phases[phaseIndexAt(swing, DURATION)].id, 'finish');
  assert.deepEqual(phaseRange(swing, swing.phases.length - 1), [swing.phases.at(-1)!.time, DURATION]);
});

test('playback stops, loops the clip, or loops one phase', () => {
  assert.deepEqual(advance(2.9, .2, 'off', [0, 3]), { time: DURATION, ended: true, wrapped: false });
  assert.deepEqual(advance(2.9, .2, 'all', [0, 3]), { time: 0, ended: false, wrapped: true });
  assert.deepEqual(advance(1.5, .1, 'phase', [1.4, 1.8]), { time: 1.6, ended: false, wrapped: false });
  assert.deepEqual(advance(1.75, .1, 'phase', [1.4, 1.8]), { time: 1.4, ended: false, wrapped: true });
  assert.equal(advance(0, .1, 'phase', [1.4, 1.8]).time, 1.4);
});

test('still frames exist for the nearest key pose', () => {
  assert.equal(stillFor(motionById('swing')!, 2), 'Motion/coach_swing_basic_60.webp');
  assert.equal(stillFor(motionById('putt-short')!, 0), 'Motion/coach_putt_short_43.webp');
});
