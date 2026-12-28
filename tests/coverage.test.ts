import assert from 'node:assert/strict';
import test from 'node:test';
import { classify, measuredReps, reportActivity } from '../src/lib/evidence.ts';
import {
	activityEntry,
	activitySnapshot,
	hasEffort,
	verificationEligible
} from '../src/lib/lifecycle.ts';
import { demoFrames } from '../src/lib/motion.ts';
import { Session } from '../src/lib/workout.ts';

const cycle = demoFrames('squat');
function fixture() {
	const s = new Session({ v: 1, steps: [{ exercise: 'squat', duration: 10 }] });
	s.start(0);
	return s;
}
function rep(s: Session, t: number) {
	for (const frame of cycle) {
		for (let i = 0; i < 3; i++) {
			const sample = { ...frame, timestamp: (t += 0.05) };
			s.observe(sample, s.epoch);
			assert.equal(s.observe(sample, s.epoch), undefined);
		}
	}
}

test('no pose and a visible still pose have distinct measurements; neither awards activity', () => {
	for (const visible of [false, true]) {
		const s = fixture();
		for (let i = 1; i < 100; i++) {
			if (visible) s.observe({ ...cycle[0], timestamp: i / 10 }, s.epoch);
			else s.tick(i / 10);
		}
		s.tick(10);
		const data = activitySnapshot(s);
		assert.equal(data.results[0].coverage, visible ? 'measured' : 'unavailable');
		assert.equal(measuredReps(data.results[0]), visible ? 0 : undefined);
		assert.equal(classify(data.results), 'attempted');
		assert.equal(hasEffort(data), false);
		assert.equal(activityEntry(data, new Date()).duration, 0);
		assert.equal(activityEntry(data, new Date()).exercises, 0);
		reportActivity(data.results);
		reportActivity(data.results);
		assert.equal(classify(data.results), 'participated');
		assert.equal(activityEntry(data, new Date()).duration, 10);
		assert.equal(measuredReps(data.results[0]), undefined);
		assert.equal(data.results[0].source, 'manual');
		assert.equal(verificationEligible({ ...data, verificationEligible: true }), false);
	}
});

test('lost and recovered coverage survives a draft; stale frames cannot duplicate confirmed reps', () => {
	const s = fixture();
	rep(s, 0);
	s.observe({ ...cycle[0], timestamp: 1, missing: true, points: {} }, s.epoch);
	assert.equal(s.current?.coverage, 'lost');
	assert.equal(measuredReps(s.current), 1);
	const resumed = new Session(s.workout);
	resumed.restore(structuredClone(s.checkpoint()), activitySnapshot(s), 10);
	resumed.resume(11);
	assert.equal(resumed.observe({ ...cycle[0], timestamp: 12 }, s.epoch), undefined);
	rep(resumed, 11);
	resumed.finish(12);
	assert.equal(resumed.results[0].coverage, 'recovered');
	assert.equal(measuredReps(resumed.results[0]), 2);
});

test('timer fallback preserves the gap and only credits performed time', () => {
	const s = fixture();
	s.observe({ ...cycle[0], timestamp: 0.1 }, s.epoch);
	s.pause(3);
	s.useTimer();
	s.resume(8);
	s.tick(15);
	assert.equal(s.results[0].coverage, 'lost');
	assert.equal(s.results[1].source, 'timer');
	assert.deepEqual(s.results.map(measuredReps), [undefined, undefined]);
	assert.equal(activityEntry(activitySnapshot(s), new Date()).duration, 7);
});
