import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	activityEntry,
	activitySnapshot,
	continuation,
	verificationEligible
} from '../src/lib/lifecycle.ts';
import { Session } from '../src/lib/workout.ts';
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
	const options = (allowed) => rankedReplacements('plank', 'squat', [], readChoices(), allowed);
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

test('30 + 120 seconds, repeated extension and reload keep a single ledger', () => {
	const session = timed(30);
	session.tick(30);
	const initial = activitySnapshot(session);
	const extra = continuation(activityEntry(initial, new Date()));
	assert.deepEqual(extra, { goal: false, seconds: 120 });
	session.tick(300);
	assert.equal(session.elapsed, 30);
	session.extend(150, 310);
	session.extend(150, 320);
	session.tick(430);
	assert.equal(session.elapsed, 150);
	assert.equal(session.results.length, 5);
	assert.equal(initial.results.length, 1);
	session.extend(270, 500);
	session.tick(515);
	const ledger = activitySnapshot(session);
	const recovered = new Session(ledger.workout);
	recovered.restore(session.checkpoint(), ledger, 0);
	recovered.resume(50);
	recovered.tick(155);
	assert.equal(recovered.elapsed, 270);
	assert.equal(recovered.results.length, 9);
});

test('12 + 3 minutes qualifies once; count and technique goals do not promise credit', () => {
	const start = new Date(2026, 11, 15, 12);
	const goal = {
		period: 'weekly',
		start: '2026-12-14',
		minimumDuration: 900,
		minimumNrOfWorkouts: 3
	};
	const session = timed(720);
	session.tick(720);
	const before = activityEntry(activitySnapshot(session), start);
	assert.equal(meets(before, goal), false);
	assert.deepEqual(continuation(before, goal), { goal: true, seconds: 180 });
	for (const constraint of [{ minimumNrOfExercises: 2 }, { minimumQuality: 85 }])
		assert.deepEqual(continuation(before, { ...goal, ...constraint }), {
			goal: false,
			seconds: 120
		});
	session.extend(900, 760);
	session.tick(940);
	const after = activityEntry(activitySnapshot(session), start);
	assert.equal(after.duration, 900);
	assert.equal(progress(goal, [after], '2026-12-15')[0].count, 1);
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
