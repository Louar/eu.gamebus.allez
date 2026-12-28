import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	activityEntry,
	activitySnapshot,
	continuation,
	verificationEligible
} from '../src/lib/lifecycle.ts';
import { Session, preparation } from '../src/lib/workout.ts';
import { continuation as generateExtra } from '../src/lib/today.ts';
import { workoutAudio } from '../src/lib/workout-audio.ts';
import { avoidExercise, rankedReplacements, readChoices } from '../src/lib/today.ts';
import { meets, progress } from '../src/lib/goals.ts';

function timed(seconds, exercise = 'squat') {
	const session = new Session({
		v: 1,
		rest: 0,
		steps: [{ exercise, duration: seconds }],
		repeat: { duration: seconds }
	});
	session.useTimer();
	session.start(0);
	return session;
}

test('replacement filters precede ranking; zero, one and several compatible choices', () => {
	const options = (allowed) =>
		rankedReplacements('plank', 'squat', [], { ...readChoices(), intensity: 'random' }, allowed);
	assert.deepEqual(options(() => false).suggestions, []);
	assert.deepEqual(
		options((id) => id === 'squat').suggestions.map((s) => s.id),
		['squat']
	);
	const { suggestions, more, easier } = options();
	assert.ok(easier);
	assert.ok(suggestions.length > 1 && suggestions.length <= 3);
	assert.ok(suggestions.every((s) => s.id !== 'squat' && s.id !== 'plank'));
	const all = [...suggestions.map((s) => s.id), ...more];
	assert.equal(new Set(all).size, all.length);
});

test('direct easier swap and camera fallback preserve the remaining interval across preparation', () => {
	const session = new Session({ v: 1, steps: [{ exercise: 'plank', duration: 30 }] });
	session.start(0);
	session.pause(8);
	const { easier } = rankedReplacements('plank');
	session.replace(easier);
	session.useTimer();
	session.tick(50);
	assert.equal(session.remaining, 22);
	session.resume(60);
	session.tick(82);
	const snapshot = activitySnapshot(session);
	assert.equal(snapshot.elapsed, 30);
	assert.deepEqual(
		snapshot.results.map((r) => [r.exercise, r.elapsed, r.partial]),
		[
			['plank', 8, true],
			[easier, 22, false]
		]
	);
	assert.equal(verificationEligible({ ...snapshot, verificationEligible: true }), false);
});

test('skip does not imply exclusion; explicit exclusion targets the skipped exercise', (t) => {
	const storage = new Map();
	const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
	Object.defineProperty(globalThis, 'localStorage', {
		configurable: true,
		value: { getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v) }
	});
	t.after(() => {
		if (original) Object.defineProperty(globalThis, 'localStorage', original);
		else delete globalThis.localStorage;
	});
	const session = new Session({
		v: 1,
		steps: [
			{ exercise: 'squat', duration: 30 },
			{ exercise: 'plank', duration: 30 }
		]
	});
	session.start(0);
	session.pause(7);
	const skipped = session.step.exercise;
	session.skip(false, 17);
	assert.equal(session.elapsed, 7);
	assert.equal(session.step.exercise, 'plank');
	assert.equal(storage.size, 0);
	assert.equal(avoidExercise(skipped), 'saved');
	assert.deepEqual(readChoices().excludedExercises, ['squat']);
});

test('30 + 30 seconds, repeated extension and reload keep a single ledger', () => {
	const session = timed(30);
	session.tick(30);
	const initial = activitySnapshot(session);
	const extra = continuation(activityEntry(initial, new Date()));
	assert.deepEqual(extra, { goal: false, seconds: 30 });
	session.tick(300);
	assert.equal(session.elapsed, 30);
	const next = generateExtra(extra.seconds, ['squat']);
	session.extend(60, 310, next);
	session.extend(60, 320, next);
	session.tick(340);
	assert.equal(session.elapsed, 60);
	assert.equal(session.results.length, 2);
	assert.notEqual(session.results[1].exercise, 'squat');
	assert.equal(session.results[1].stepIndex, 1);
	assert.equal(initial.results.length, 1);
	const repeated = continuation(
		activityEntry(activitySnapshot(session), new Date()),
		undefined,
		30
	);
	assert.equal(repeated.seconds, 30);
	session.extend(
		90,
		500,
		generateExtra(
			repeated.seconds,
			session.results.map((r) => r.exercise)
		)
	);
	session.tick(515);
	const ledger = activitySnapshot(session);
	const recovered = new Session(ledger.workout);
	recovered.restore(session.checkpoint(), ledger, 0);
	recovered.resume(50);
	recovered.tick(65);
	assert.equal(recovered.elapsed, 90);
	assert.equal(recovered.results.length, 3);
	assert.deepEqual(
		recovered.results.map((r) => r.exercise),
		recovered.workout.steps.map((s) => s.exercise)
	);
});

test('9 + 1 minutes qualifies once; count and technique goals do not promise credit', () => {
	const start = new Date(2026, 11, 15, 12);
	const goal = {
		period: 'weekly',
		start: '2026-12-14',
		minimumDuration: 600,
		minimumNrOfWorkouts: 3
	};
	const session = timed(540);
	session.tick(540);
	const before = activityEntry(activitySnapshot(session), start);
	assert.equal(meets(before, goal), false);
	assert.deepEqual(continuation(before, goal), { goal: true, seconds: 60 });
	assert.deepEqual(continuation({ ...before, duration: 599 }, goal), { goal: true, seconds: 1 });
	assert.deepEqual(continuation({ ...before, duration: 120 }, goal), { goal: false, seconds: 120 });
	for (const constraint of [{ minimumNrOfExercises: 2 }, { minimumQuality: 85 }])
		assert.deepEqual(continuation(before, { ...goal, ...constraint }), {
			goal: false,
			seconds: 120
		});
	session.extend(600, 760, generateExtra(60, ['squat']));
	session.tick(820);
	const after = activityEntry(activitySnapshot(session), start);
	assert.equal(after.duration, 600);
	assert.deepEqual(continuation(after, goal), { goal: false, seconds: 120 });
	assert.equal(progress(goal, [after], '2026-12-15')[0].count, 1);
});

test('similar, unfamiliar and floor transitions reuse rest and require camera readiness', () => {
	assert.equal(preparation('side-steps', 'march-in-place').seconds, 3);
	assert.equal(preparation('squat', 'arm-circles').seconds, 5);
	assert.equal(preparation('squat', 'plank').seconds, 10);
	assert.deepEqual(preparation('squat', 'plank', 10, true), { seconds: 0, ready: true });
	assert.equal(preparation('side-steps', 'march-in-place', 0, false, true).seconds, 10);
	for (const rest of [0, 3, 10]) {
		const session = new Session({
			v: 1,
			rest,
			steps: [
				{ exercise: 'squat', duration: 11 },
				{ exercise: 'plank', duration: 15 }
			]
		});
		session.guided = true;
		session.useTimer();
		session.start(0);
		session.tick(11 + rest);
		if (rest < 10) {
			assert.equal(session.setup.seconds, 10 - rest);
			session.tick(100);
			assert.equal(session.elapsed, 11 + rest);
			session.resume(100);
			session.tick(115);
		} else session.tick(36);
		assert.equal(session.elapsed, 26 + rest);
		assert.equal(session.state, 'finished');
	}
});

test('continuation preserves different rest prescriptions and result identities on replay', () => {
	const block = (rest) => ({
		v: 1,
		rest,
		steps: [
			{ exercise: 'squat', duration: 10 },
			{ exercise: 'plank', duration: 10 }
		]
	});
	const session = new Session(block(10));
	session.useTimer();
	session.start(0);
	session.tick(30);
	const before = activitySnapshot(session);
	session.extend(55, 100, block(5));
	session.tick(125);
	assert.equal(before.results[1].stepIndex, 1);
	assert.deepEqual(
		session.results.map((r) => session.workout.steps[r.stepIndex].exercise),
		['squat', 'plank', 'squat', 'plank']
	);
	const replay = new Session(session.workout);
	replay.useTimer();
	replay.start(0);
	replay.tick(55);
	assert.deepEqual(
		replay.results.map((r) => r.startedAt),
		[0, 20, 30, 45]
	);
});

test('ready change, second rejection and skipped identity survive pause, camera fallback and recovery', () => {
	const session = new Session({
		v: 1,
		rest: 10,
		steps: [
			{ exercise: 'squat', duration: 30 },
			{ exercise: 'plank', duration: 20 }
		]
	});
	session.guided = true;
	session.replace('jumping-jack');
	assert.equal(session.state, 'ready');
	session.start(0);
	session.pause(11);
	assert.equal(session.changed, false);
	session.replace('side-steps');
	assert.equal(session.changed, true);
	const checkpoint = session.checkpoint();
	const restored = new Session(session.workout);
	restored.guided = true;
	restored.restore(checkpoint, activitySnapshot(session), 0);
	restored.useTimer();
	assert.equal(restored.changed, true);
	restored.resume(50);
	restored.pause(51);
	assert.equal(restored.remaining, 18);
	restored.skip(false, 51);
	assert.equal(restored.changed, false);
	assert.equal(restored.setup.seconds, 10);
	assert.equal(restored.elapsed, 12);
	assert.deepEqual(
		restored.results.map((r) => [r.exercise, r.elapsed, !!r.skipped]),
		[
			['jumping-jack', 11, false],
			['side-steps', 1, true]
		]
	);
});

test('spoken coaching follows real transitions, cancels and does not repeat on resume', (t) => {
	const speech = [],
		tones = [];
	const cancel = t.mock.fn();
	globalThis.speechSynthesis = {
		speak: (p) => speech.push(p),
		cancel,
		getVoices: () => [{ lang: 'en-US' }]
	};
	globalThis.SpeechSynthesisUtterance = class {
		constructor(text) {
			this.text = text;
		}
	};
	globalThis.Audio = class {
		constructor(url) {
			this.play = async () => {
				tones.push(url);
			};
		}
		pause() {}
	};
	t.after(() => {
		delete globalThis.speechSynthesis;
		delete globalThis.SpeechSynthesisUtterance;
		delete globalThis.Audio;
	});
	let spoken = false,
		sound = true;
	const audio = workoutAudio(
		() => sound,
		() => 'en',
		(id) => id,
		() => spoken
	);
	audio.prepare('squat');
	audio.countdown(3);
	assert.equal(tones.length, 1);
	assert.equal(speech.length, 0);
	spoken = true;
	audio.prepare('squat', 10);
	assert.match(speech.at(-1).text, /Ten seconds to get ready/);
	const session = timed(30);
	audio.update(session, null);
	audio.stop();
	assert.equal(cancel.mock.callCount(), 2);
	session.pause(2);
	session.resume(10);
	audio.update(session, null);
	assert.equal(speech.length, 2);
	for (const time of [23, 23.1, 33, 33.1]) {
		session.tick(time);
		audio.update(session, null);
		speech.at(-1).onend();
	}
	audio.finish(false);
	assert.deepEqual(
		speech.slice(2).map((p) => p.text),
		['Halfway.', 'Five seconds.', 'Workout complete.']
	);
	delete globalThis.speechSynthesis;
	audio.prepare('plank');
	audio.countdown(3);
	assert.equal(tones.length, 2);
	sound = false;
	audio.countdown(2);
	assert.equal(tones.length, 2);
});
