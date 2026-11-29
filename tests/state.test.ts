import { strict as assert } from 'node:assert';
import test from 'node:test';
import { fairwayStep, firstHoleShots, holeLesson, holeSnapshot, nextPlayer, playersAfter, remainingDistance } from '../src/hole.ts';
import { answer, initial, migrateProgress, updateAttempt, validProgress } from '../src/progress.ts';
import { openProgress } from '../src/store.ts';

test('the first hole ends at three strokes for each player', () => {
  const steps = holeLesson.steps.map(step => holeSnapshot(step.id));
  assert.deepEqual(steps.map(state => [state.strokes.me, state.strokes.partner]), [
    [0,0], [1,0], [1,0], [1,1], [1,1], [1,2], [2,2], [2,3], [3,3], [3,3], [3,3],
  ]);
  const { players } = holeSnapshot('score');
  assert(players.every(player => player.holedOut));
  assert.equal(holeLesson.steps.find(step => step.id === 'score')?.correct, '3');
  assert.equal(nextPlayer(players), null);
});

test('fairway order is determined by remaining unrounded distance and changes on alternate layout', () => {
  const original = holeSnapshot('first-fairway-order');
  const alternate = holeSnapshot('reverse-fairway-order', true);
  assert.notEqual(original.scenarioId, alternate.scenarioId);
  assert.deepEqual(original.players.map(player => remainingDistance(player.ball)), [12,24]);
  assert.deepEqual(alternate.players.map(player => remainingDistance(player.ball)), [24,12]);
  assert.equal(nextPlayer(original.players), 'partner');
  assert.equal(nextPlayer(alternate.players), 'me');
  assert.equal(fairwayStep().correct, 'partner');
  assert.equal(fairwayStep(true).correct, 'me');
  assert.equal(nextPlayer(holeSnapshot('partner-putt').players), 'me');
});

test('displaying or replaying an already counted stroke cannot increase score', () => {
  assert.deepEqual(playersAfter([...firstHoleShots, ...firstHoleShots]), playersAfter(firstHoleShots));
  const count = holeSnapshot('wait-at-tee');
  assert.equal(count.strokes.me, 1);
  assert.equal(count.strokes.partner, 0);
  assert.equal(count.scene.shot, undefined);
});

test('replaying a submit event preserves the first response, and corrected answers use a new sequence', () => {
  const question = fairwayStep();
  const state = updateAttempt(initial(), holeLesson, false, attempt => {
    assert.equal(answer(attempt, question, 'me', question.correct!, 0), true);
    assert.equal(answer(attempt, question, 'me', question.correct!, 0), false);
    assert.equal(answer(attempt, question, 'partner', question.correct!, 1), true);
    assert.equal(answer(attempt, question, 'me', question.correct!, 2), false);
    return true;
  })!;
  assert(validProgress(state));
  const result = state.lessons.L07!;
  assert.deepEqual(result.entries[question.id].responses, [{ choice: 'me', correct: false }, { choice: 'partner', correct: true }]);
  assert.deepEqual(result.events, [
    `${result.id}/${question.id}/0`, `${result.id}/${question.id}/first`,
    `${result.id}/${question.id}/1`, `${result.id}/${question.id}/completed`,
  ]);
});

test('alternate practice has a distinct answer log and leaves first-hole completion in place', () => {
  const question = fairwayStep();
  const state = updateAttempt(initial(), holeLesson, false, (attempt, progress) => {
    attempt.finished = true;
    progress.completed.push('L07');
    return answer(attempt, question, 'partner', question.correct!, 0);
  })!;
  const reverse = fairwayStep(true);
  const practice = updateAttempt(state, holeLesson, true, attempt =>
    answer(attempt, reverse, 'me', reverse.correct!, 0))!;
  assert.notEqual(practice.practice!.id, practice.lessons.L07!.id);
  assert.deepEqual(practice.lessons.L07, state.lessons.L07);
  assert.deepEqual(practice.completed, ['L07']);
});

test('unavailable browser storage reports temporary success and rejects a stale revision', async () => {
  const store = await openProgress(initial, validProgress);
  assert(store.temporary);
  const saved = await store.update(0, state => ({ ...state, last: 'L01' }));
  assert.equal(saved.status, 'saved');
  assert.equal(saved.state.revision, 1);
  assert.equal(saved.temporary, true);
  const stale = await store.update(0, state => ({ ...state, last: 'L07' }));
  assert.equal(stale.status, 'conflict');
  assert.equal(stale.state.last, 'L01');
  const unchanged = await store.update(1, () => null);
  assert.equal(unchanged.status, 'unchanged');
  assert.equal(unchanged.state.revision, 1);
});

test('a new content or ruleset version archives the old record and starts a new context', () => {
  const question = fairwayStep();
  const saved = updateAttempt(initial(), holeLesson, false, attempt =>
    answer(attempt, question, 'partner', question.correct!, 0))!;
  const earlier = { ...saved, revision: 5, contentVersion: '0.9.0', rulesetVersion: 'fixture-rules' };
  const migrated = migrateProgress(earlier)!;
  assert.equal(migrated.revision, 5);
  assert.equal(migrated.last, 'L07');
  assert.equal(migrated.contentVersion, initial().contentVersion);
  assert.deepEqual(migrated.lessons, {});
  assert.equal(migrated.history?.[0].contentVersion, '0.9.0');
  assert.equal(migrated.history?.[0].rulesetVersion, 'fixture-rules');
  assert.deepEqual(migrated.history?.[0].lessons, saved.lessons);
  assert(validProgress(migrated));
  assert.equal(migrateProgress(migrated), null);
});

test('the scoring field accepts a numeric guess and rejects invalid values', () => {
  const score = holeLesson.steps.find(step => step.id === 'score')!;
  const p = updateAttempt(initial(), holeLesson, false, attempt => {
    assert.equal(answer(attempt, score, 'foo', score.correct!, 0), false);
    assert.equal(answer(attempt, score, '4', score.correct!, 0), true);
    assert.equal(answer(attempt, score, '3', score.correct!, 1), true);
    return true;
  })!;
  assert.deepEqual(p.lessons.L07?.entries.score.responses, [{ choice: '4', correct: false }, { choice: '3', correct: true }]);
});
