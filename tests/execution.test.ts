import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classify, execution, performed } from '../src/lib/evidence.ts';
import { demoFrames, type ExerciseId } from '../src/lib/motion.ts';
import { offerRescue, reliefOptions } from '../src/lib/relief.ts';
import { Session } from '../src/lib/workout.ts';
import { activityEntry, activitySnapshot } from '../src/lib/lifecycle.ts';
import { continuation, replacementOptions, type Choices } from '../src/lib/today.ts';

const preferences: Choices = { quiet: true, easy: true, standing: true, list: [], rest: 0 };

function timed(duration = 30, exercise: ExerciseId = 'squat', total = duration) {
	const s = new Session({
		v: 1,
		rest: 0,
		steps: [{ exercise, duration }],
		repeat: { duration: total }
	});
	s.useTimer();
	s.start(0);
	return s;
}

function restore(s: Session) {
	const resumed = new Session(s.workout);
	resumed.restore(structuredClone(s.checkpoint()), activitySnapshot(s), 0);
	return resumed;
}

test('preparation, zero execution, pauses, recovery and simulation do not confer participation', () => {
	const s = new Session({ v: 1, steps: [{ rest: 10 }, { exercise: 'squat', duration: 30 }] });
	s.useTimer();
	assert.equal(classify(s.results), 'prepared');
	s.start(0);
	s.pause(5);
	s.resume(100);
	s.finish(105);
	assert.equal(execution(s.results).performed.length, 0);
	assert.equal(classify(s.results), 'prepared');
	const simulated = timed();
	simulated.beginSimulation();
	simulated.tick(30);
	assert.equal(execution(simulated.results).seconds, 0);
	assert.equal(classify(simulated.results), 'prepared');
});

test('timer thresholds are relative to target and type, without changing credit', () => {
	const s = timed();
	s.finish(2);
	assert.equal(classify(s.results), 'attempted');
	assert.equal(activityEntry(activitySnapshot(s), new Date()).duration, 2);
	for (const [duration, elapsed, exercise, expected] of [
		[30, 30, 'squat', 'participated'],
		[2, 2, 'squat', 'participated'],
		[30, 9.999, 'squat', 'attempted'],
		[30, 10, 'squat', 'participated'],
		[30, 7.5, 'plank', 'participated'],
		[120, 15, 'squat', 'participated']
	] as const) {
		const t = timed(duration, exercise);
		t.finish(elapsed);
		assert.equal(classify(t.results), expected);
	}
	const prior = timed(10, 'squat', 30);
	prior.finish(12);
	assert.equal(classify(prior.results), 'participated');
	assert.equal(execution(prior.results).completed.length, 1);
});

test('camera visibility alone is not a rep; a subsecond recognized cycle survives fallback', () => {
	const camera = () => new Session({ v: 1, steps: [{ exercise: 'squat', duration: 30 }] });
	const cycle = demoFrames('squat');
	const still = camera();
	still.start(0);
	still.observe({ ...cycle[0], timestamp: 0.1 }, still.epoch);
	still.finish(30);
	assert.equal(classify(still.results), 'attempted');
	assert.equal(performed(still.results[0]), false);
	const s = camera();
	s.start(0);
	let t = 0;
	for (const frame of cycle)
		for (let n = 0; n < 3; n++) s.observe({ ...frame, timestamp: (t += 0.05) }, s.epoch);
	s.pause(t);
	s.useTimer();
	assert.equal(s.results[0].reps, 1);
	assert.ok(t < 1);
	assert.equal(classify(s.results), 'participated');
	s.resume(10);
	s.tick(50);
	const e = execution(s.results);
	assert.equal(e.performed.length, 1);
	assert.equal(e.completed.length, 1);
	assert.equal(e.cameraSeconds, t);
	assert.equal(e.timerSeconds, 30 - t);
	assert.equal(e.seconds, 30);
});

test('manual reports stay distinct from timer or camera credit', () => {
	const s = new Session({ v: 1, steps: [{ exercise: 'squat', reps: 5 }] });
	s.useTimer();
	s.start(0);
	s.pause(1);
	s.skip(true);
	const e = execution(s.results);
	assert.equal(e.manualSeconds, 1);
	assert.equal(e.timerSeconds + e.cameraSeconds, 0);
	assert.equal(e.state, 'participated');
	assert.equal(e.completed[0].reps, 0);
});

test('substitutions reject the outgoing variant only; cancel and gentler variants do not reject', () => {
	const s = timed(30, 'squat');
	s.pause(3);
	s.requestRelief();
	assert.deepEqual(s.rejected, []);
	s.replace('sit-to-stand');
	assert.deepEqual(s.rejected, []);
	s.replace('standing-reaches');
	const resumed = restore(s);
	assert.equal(resumed.remaining, 27);
	assert.deepEqual(resumed.rejected, ['sit-to-stand']);
	resumed.skip();
	assert.deepEqual(resumed.rejected, ['sit-to-stand', 'standing-reaches']);
	assert.deepEqual(timed().rejected, []);
});

test('diverse relief, generation, and manual choice respect their distinct constraints', () => {
	const rejected: ExerciseId[] = ['standing-reaches'];
	const manual = replacementOptions(preferences);
	const ids = reliefOptions('shoulder-rolls', manual, rejected, [], null, true);
	assert.deepEqual(new Set(ids), new Set(['march-in-place', 'heel-raises', 'side-steps']));
	assert.ok(manual.includes('standing-reaches'));
	assert.deepEqual(
		reliefOptions('shoulder-rolls', ['standing-reaches', 'front-jack'], rejected, [], null, true),
		[]
	);
	assert.deepEqual(
		reliefOptions('shoulder-rolls', ids, rejected, ['march-in-place'], 'heel-raises', true),
		['side-steps']
	);
	const choices = { ...preferences, excludedExercises: manual.filter((id) => id !== 'side-steps') };
	const extra = continuation(60, [], choices);
	assert.ok(extra?.steps.every((step) => 'exercise' in step && step.exercise === 'side-steps'));
});

test('shortening preserves elapsed work, exact remaining budget and original intended duration', () => {
	const s = timed(30, 'squat', 60);
	s.pause(3.25);
	s.shorten();
	const r = restore(s);
	assert.equal(r.remaining, 10);
	assert.equal(r.circuitRemaining, 40);
	r.resume(9);
	r.tick(100);
	assert.equal(r.elapsed, 43.25);
	assert.equal(r.results[0].intended, 30);
	assert.equal(r.results[0].elapsed, 13.25);
	assert.ok(r.results[0].partial);
	assert.equal(r.results[1].elapsed, 30);
	const short = timed(10);
	short.pause(1);
	short.shorten();
	assert.equal(short.remaining, 9);
	assert.equal(short.shortened, false);
});

test('most recent repeated signal wins, duplicates and picker time ignored, dismissal persists', () => {
	const s = new Session({
		v: 1,
		rest: 5,
		steps: [{ exercise: 'squat', duration: 10 }],
		repeat: { duration: 140 }
	});
	s.useTimer();
	s.start(0);
	s.pause(1);
	s.requestRelief();
	s.requestRelief();
	assert.equal(offerRescue(s.signals, true), undefined);
	s.resume(100);
	s.pause(101);
	s.requestRelief();
	assert.equal(s.signals.latest, 'gentle');
	s.resume(102);
	s.tick(110);
	s.transitionPause();
	s.transitionPause();
	assert.equal(s.signals.latest, 'gentle');
	s.tick(125);
	s.transitionPause();
	assert.equal(offerRescue(s.signals, true), 'break');
	s.pause(126);
	const r = restore(s);
	assert.equal(offerRescue(r.signals, true), undefined);
	const remaining = r.remaining;
	r.tick(30);
	assert.equal(r.remaining, remaining);
	assert.equal(r.elapsed, s.elapsed);
});

test('gentle minute replaces remaining work in one ledger without increasing commitment', () => {
	const s = timed(30, 'squat', 120);
	s.pause(2.5);
	s.requestRelief();
	s.replace('shoulder-rolls');
	s.requestRelief();
	assert.equal(offerRescue(s.signals, false), undefined);
	assert.equal(offerRescue(s.signals, true), 'gentle');
	s.rescue('squat', 4);
	assert.equal(s.circuitRemaining, 117.5);
	s.rescue('march-in-place', 5);
	const r = restore(s);
	assert.equal(r.remaining, 60);
	assert.equal(offerRescue(r.signals, true), undefined);
	r.resume(10);
	r.tick(90);
	assert.equal(r.elapsed, 62.5);
	assert.equal(r.state, 'finished');
	assert.equal(execution(r.results).seconds, 62.5);
	assert.equal(r.results.at(-1)?.exercise, 'march-in-place');
	assert.equal(
		r.workout.repeat && 'duration' in r.workout.repeat && r.workout.repeat.duration,
		120
	);
	const short = timed(30);
	short.pause(2);
	short.rescue('march-in-place', 4);
	assert.equal(short.remaining, 28);
});

test('completed ten-second adjustment is participation, not the original interval', () => {
	const s = timed(90);
	s.pause(0);
	s.shorten();
	s.resume(5);
	s.tick(15);
	const e = execution(s.results);
	assert.equal(e.state, 'participated');
	assert.equal(e.completed.length, 0);
	assert.equal(e.seconds, 10);
});

test('rejected smaller variation stays separate; skipping rescue cannot cycle into old work', () => {
	const s = timed(30, 'side-steps', 120);
	s.pause(1);
	s.current!.small = true;
	s.replace('march-in-place');
	const r = restore(s);
	assert.deepEqual(r.rejectedSmall, ['side-steps']);
	assert.deepEqual(r.rejected, []);
	r.rescue('heel-raises', 2);
	r.skip();
	assert.equal(r.state, 'finished');
	assert.equal(r.elapsed, 1);
});
