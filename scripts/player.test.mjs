import assert from 'node:assert/strict';
import test from 'node:test';
import { Session } from '../src/lib/workout.ts';
import {
	activityEntry,
	activitySnapshot,
	hasEffort,
	verificationEligible
} from '../src/lib/lifecycle.ts';
import { progress } from '../src/lib/goals.ts';

const timed = {
	v: 1,
	steps: [{ exercise: 'squat', duration: 30 }],
	rest: 0,
	repeat: { duration: 30 }
};

test('continuation credits the same activity once, excluding time at recap', () => {
	const session = new Session(timed);
	session.useTimer();
	session.start(3);
	session.tick(33);
	const goal = {
		start: '2026-01-05',
		period: 'weekly',
		minimumDuration: 600,
		minimumNrOfWorkouts: 3
	};
	const entry = () => activityEntry(activitySnapshot(session), new Date('2026-01-05T12:00'));
	const count = () =>
		progress(
			goal,
			[{ ...entry(), duration: 600 }, { ...entry(), duration: 600 }, entry()],
			goal.start
		)[0].count;
	assert.equal(count(), 2);
	session.extend(600, 150);
	session.tick(720);
	assert.equal(session.elapsed, 600);
	assert.equal(count(), 3);
	assert.equal(session.results.length, 20);
	assert.equal(entry().quality, undefined);
	assert.equal(timed.repeat.duration, 30);
});

test('timer substitution and manual completion never add reps or hold measurements', () => {
	const session = new Session({
		v: 1,
		rest: 0,
		steps: [
			{ exercise: 'squat', reps: 5 },
			{ exercise: 'plank', hold: 20 }
		]
	});
	session.useTimer();
	session.start(1);
	assert.equal(session.remaining, 15);
	session.pause(10);
	session.skip(true, 60);
	assert.equal(session.results[0].source, 'manual');
	assert.equal(session.remaining, 20);
	session.tick(80);
	assert.equal(session.elapsed, 29);
	assert.ok(session.results.every((r) => !r.reps && !r.held && r.quality === null));
	assert.equal(
		verificationEligible({ ...activitySnapshot(session), verificationEligible: true }),
		false
	);
});

test('switching back to camera excludes permission waits and keeps timer work separate', () => {
	const session = new Session(timed);
	session.start(0);
	session.pause(6);
	session.useTimer();
	session.resume(6);
	session.pause(10);
	session.useTimer(false);
	assert.equal(session.remaining, 20);
	session.resume(100);
	session.tick(120);
	assert.equal(session.state, 'finished');
	assert.deepEqual(
		session.results.map((r) => r.elapsed),
		[6, 4, 20]
	);
	assert.equal(session.results[1].source, 'timer');
	assert.notEqual(session.results[2].source, 'timer');
});

test('switching after interruption preserves measured work and the original deadline', () => {
	const session = new Session(timed);
	session.start(6);
	session.pause(14);
	const before = { ...session.current };
	session.useTimer();
	session.resume(100);
	session.tick(122);
	assert.equal(session.elapsed, 30);
	assert.equal(session.state, 'finished');
	assert.deepEqual(session.results[0], { ...before, endedAt: 14 });
	assert.equal(session.results[1].source, 'timer');
	assert.equal(session.results[1].elapsed, 22);
});

test('replacement keeps elapsed time; skipping cannot complete a round or count a pause', () => {
	const session = new Session({
		v: 1,
		steps: [...timed.steps, { exercise: 'plank', duration: 10 }],
		rest: 10
	});
	session.useTimer();
	session.start(0);
	session.pause(6);
	session.replace('jumping-jack');
	session.resume(11);
	assert.equal(session.remaining, 24);
	session.pause(16);
	session.skip(false, 200);
	session.tick(210);
	assert.equal(session.elapsed, 21);
	assert.equal(session.completedRounds, 0);
	assert.deepEqual(
		session.results.map((r) => [r.exercise, r.elapsed, r.partial]),
		[
			['squat', 6, true],
			['jumping-jack', 5, true],
			['plank', 10, false]
		]
	);
});

test('recovering automatic rest resumes paused with no background time', () => {
	const first = new Session({ ...timed, rest: 10, repeat: { duration: 70 } });
	first.useTimer();
	first.start(1);
	first.tick(35);
	const restored = new Session(first.workout);
	restored.restore(structuredClone(first.checkpoint()), activitySnapshot(first), 0);
	restored.tick(80);
	assert.equal(restored.elapsed, 34);
	assert.equal(restored.remaining, 6);
	restored.resume(90);
	restored.tick(126);
	assert.equal(restored.elapsed, 70);
	assert.equal(restored.results.length, 2);
	assert.equal(restored.results[1].source, 'timer');
});

test('leaving before any effort or skipping immediately is not a workout', () => {
	const session = new Session({ v: 1, steps: timed.steps });
	session.useTimer();
	session.start(0);
	session.pause(0);
	session.skip();
	assert.equal(hasEffort(activitySnapshot(session)), false);
});
