import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { workoutAudio } from '../src/lib/workout-audio.ts';

function setup(t, locale = 'en') {
	const clips = [],
		prompts = [];
	const cancel = t.mock.fn(),
		pause = t.mock.fn();
	globalThis.Audio = class {
		constructor(src) {
			const url = new URL(src);
			assert.equal(readFileSync(url).toString('ascii', 0, 4), 'RIFF');
			this.play = () => {
				clips.push(url.pathname.split('/').at(-1));
				return Promise.resolve();
			};
			this.pause = pause;
		}
	};
	globalThis.SpeechSynthesisUtterance = class {
		constructor(text) {
			this.text = text;
		}
	};
	globalThis.speechSynthesis = {
		speak: (prompt) => prompts.push(prompt),
		cancel,
		getVoices: () => [{ lang: 'en-US' }, { lang: 'nl-NL' }]
	};
	t.after(() => {
		delete globalThis.Audio;
		delete globalThis.SpeechSynthesisUtterance;
		delete globalThis.speechSynthesis;
	});
	const step = { exercise: 'squat', duration: 30 };
	const session = {
		state: 'exercise',
		elapsed: 0,
		stepIndex: 0,
		step,
		workout: { steps: [step] },
		remaining: 30
	};
	const audio = workoutAudio(
		() => !session.muted,
		() => locale,
		(id) => id,
		() => !session.cuesOnly
	);
	return { audio, session, prompts, clips, cancel, pause };
}

test('coaching waits for a matching voice and uses its regional language', (t) => {
	const { audio, session, prompts } = setup(t, 'nl');
	speechSynthesis.getVoices = () => [{ lang: 'en-US' }];
	audio.update(session, null);
	assert.equal(prompts.length, 0);
	const voice = { lang: 'nl-BE' };
	speechSynthesis.getVoices = () => [voice];
	audio.update({ ...session, stepIndex: 1 }, null);
	assert.equal(prompts[0].voice, voice);
	assert.equal(prompts[0].lang, 'nl-BE');
});

test('one tick per second, rest preview and localized exercise transitions', (t) => {
	const { audio, session, prompts, clips } = setup(t, 'nl');
	for (const seconds of [3, 2.9, 2, 1, 0]) audio.countdown(seconds);
	session.workout.rest = 3;
	audio.update(session, 'plank');
	Object.assign(session, { remaining: 3, current: { elapsed: 27 } });
	audio.update(session, 'plank');
	audio.complete(81);
	Object.assign(session, { state: 'rest', step: { rest: 3 }, stepIndex: 1 });
	for (const remaining of [3, 2, 1.8, 1]) audio.update({ ...session, remaining }, 'plank');
	audio.update({ ...session, state: 'exercise', step: { exercise: 'plank' }, remaining: 10 }, null);
	assert.deepEqual(
		prompts.map((p) => p.text),
		['We doen nu: squat', 'Hierna: plank', 'We doen nu: plank']
	);
	assert.ok(prompts.every((p) => p.lang === 'nl-NL'));
	assert.deepEqual(clips, [
		...Array(4).fill('countdown.wav'),
		'exercise-complete-excellent.wav',
		...Array(3).fill('rest-countdown.wav'),
		'rest-complete.wav'
	]);
});

test('mute and pause cancel output without repeating prompts on resume', (t) => {
	const { audio, session, prompts, clips, cancel, pause } = setup(t);
	audio.update(session, null);
	audio.rep();
	audio.stop();
	assert.equal(cancel.mock.callCount(), 1);
	assert.equal(pause.mock.callCount(), 1);
	audio.update({ ...session, state: 'paused', remaining: 2 }, null);
	audio.update({ ...session, epoch: 5 }, null);
	session.muted = true;
	audio.complete(99);
	audio.update({ ...session, stepIndex: 1, remaining: 2 }, null);
	assert.equal(prompts.length, 1);
	assert.deepEqual(clips, ['rep.wav']);
});

test('switching voice to cues to silent cancels output without restarting the interval', (t) => {
	const { audio, session, prompts, clips, cancel, pause } = setup(t);
	audio.update(session, null);
	assert.equal(prompts.length, 1);
	audio.stop();
	session.cuesOnly = true;
	assert.equal(cancel.mock.callCount(), 1);
	Object.assign(session, { elapsed: 15, remaining: 15 });
	audio.update(session, null);
	audio.countdown(3);
	assert.deepEqual(clips, ['countdown.wav']);
	audio.stop();
	session.muted = true;
	assert.equal(pause.mock.callCount(), 1);
	audio.countdown(2);
	audio.rep();
	assert.equal(clips.length, 1);
	assert.equal(prompts.length, 1);
	session.muted = session.cuesOnly = false;
	audio.update(session, null);
	assert.equal(session.elapsed, 15);
	assert.equal(prompts.length, 1);
	audio.countdown(1);
	assert.equal(clips.length, 2);
});

test('stop cancels queued speech even after an utterance has ended', (t) => {
	const { audio, prompts, cancel } = setup(t);
	audio.prepare('squat');
	prompts[0].onend();
	speechSynthesis.pending = true;
	audio.stop();
	assert.equal(cancel.mock.callCount(), 1);
});

test('active-time encouragement, adjacent preview and ordinary completion', (t) => {
	const { audio, session, prompts, clips } = setup(t);
	audio.update(session, 'plank');
	prompts[0].onend();
	audio.update({ ...session, elapsed: 19, remaining: 11 }, 'plank');
	audio.update({ ...session, elapsed: 24, current: { elapsed: 24 }, remaining: 6 }, 'plank');
	assert.equal(prompts.length, 3);
	assert.equal(prompts[0].text, 'Let’s do: squat');
	assert.equal(prompts[1].lang, 'en-US');
	assert.equal(prompts[2].text, 'Next up: plank');
	audio.complete(null);
	audio.complete(80);
	audio.finish(false);
	assert.deepEqual(clips, ['exercise-complete.wav', 'exercise-complete.wav']);
});
