import assert from 'node:assert/strict';
import test from 'node:test';
import { quickPreset, quickWorkout } from '../src/lib/minimal-workout.ts';
import { Session, decodeWorkout, encodeWorkout } from '../src/lib/workout.ts';

test('count presets choose the nearest sufficient total across rounds', () => {
	for (const [target, expected] of [
		[10, 10],
		[26, 26],
		[29, 30],
		[249, 250],
		[250, 250]
	]) {
		const { count, rounds, duration, exercises } = quickPreset(0, target, 10);
		assert.equal(duration, 0);
		assert.equal(exercises, expected);
		const plan = quickWorkout(count, rounds, 10, ['squat']);
		assert.equal(plan.steps.length * plan.repeat.rounds, expected);
	}
});

test('timed presets include rest and exclude partial exercises in the real session', () => {
	for (const [seconds, minimum, rest, expected] of [
		[600, 0, 10, 600],
		[421, 0, 0, 425],
		[60, 3, 10, 110],
		[60, 0, 10, 60],
		[4200, 0, 60, 4200]
	]) {
		const preset = quickPreset(seconds, minimum, rest);
		const { count, rounds, duration, exercises, secondsPerRound } = preset;
		assert.equal(duration, expected);
		assert.ok(exercises >= minimum);
		const plan = quickWorkout(count, rounds, rest, ['squat'], secondsPerRound);
		const session = new Session(decodeWorkout(encodeWorkout(plan)));
		session.start(0);
		session.tick(duration);
		assert.equal(session.state, 'finished');
		assert.equal(session.elapsed, duration);
		assert.equal(session.results.filter((r) => !r.partial).length, exercises);
	}
});

test('unsupported goals and settings never truncate to a shorter plan', () => {
	for (const args of [
		[4201, 0, 0],
		[0, 251, 0],
		[1, 141, 0],
		[60, 0, 61],
		[0, 2.5, 0],
		[NaN, 0, 0]
	])
		assert.equal(quickPreset(...args), null);
});
