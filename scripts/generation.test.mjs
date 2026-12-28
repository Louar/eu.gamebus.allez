import assert from 'node:assert/strict';
import test from 'node:test';
import { exercises } from '../src/lib/motion.ts';
import { metadata, setupOrder } from '../src/lib/exercise-categories.ts';
import { alternatives, gentler, progressions } from '../src/lib/variations.ts';
import { decodeWorkout, encodeWorkout } from '../src/lib/workout.ts';
import {
	avoidExercise,
	allowExercise,
	clearChoices,
	compatible,
	continuation,
	currentChoices,
	extensionSeconds,
	feedbackChange,
	replay,
	setDraft,
	circuit,
	customize,
	feasibility,
	prepareToday,
	rankedReplacements,
	readChoices,
	rememberPreferences,
	replacementOptions,
	restLimit,
	saveFeedback,
	shuffleSequence
} from '../src/lib/today.ts';

const ids = (workout) => workout.steps.map((s) => s.exercise);
function storage(t) {
	const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
	const data = new Map();
	Object.defineProperty(globalThis, 'localStorage', {
		configurable: true,
		value: {
			getItem: (key) => data.get(key) ?? null,
			setItem: (key, value) => data.set(key, value),
			removeItem: (key) => data.delete(key)
		}
	});
	t.after(() => {
		setDraft();
		if (old) Object.defineProperty(globalThis, 'localStorage', old);
		else delete globalThis.localStorage;
	});
}

test('intro is stable and quiet from preview through the workout link', (t) => {
	storage(t);
	t.mock.method(Math, 'random', () => assert.fail('unexpected shuffle'));
	const choices = readChoices();
	const preview = prepareToday({ goals: [], workouts: [] }, '2026-12-20', choices).workout;
	assert.deepEqual(preview, circuit(readChoices(), 120));
	assert.deepEqual(decodeWorkout(encodeWorkout(preview)), preview);
	assert.equal(preview.steps.length, 3);
	assert.deepEqual(feasibility(preview), {
		standing: true,
		quiet: true,
		floor: false,
		wall: false,
		chair: false,
		seated: false
	});
	assert.deepEqual(ids(preview), ['march-in-place', 'standing-reaches', 'side-steps']);
	assert.deepEqual(
		preview.steps.map((step) => step.duration),
		[30, 30, 40]
	);
	assert.equal(preview.rest, 10);
	for (const id of ids(preview)) {
		assert.equal(metadata(id).equipment, 'none');
		assert.notEqual(metadata(id).coordination, 'high');
	}
});

test('intensity filters the whole catalog, survives sharing and respects global filters', (t) => {
	storage(t);
	assert.equal(readChoices().intensity, 'low');
	const seen = [];
	for (const intensity of ['low', 'medium', 'high', 'random']) {
		rememberPreferences({ intensity }, ['intensity']);
		const choices = { ...readChoices(), wall: true, chair: true, includeAll: true };
		assert.equal(choices.intensity, intensity);
		const pool = replacementOptions(choices);
		if (intensity === 'random') assert.deepEqual(pool, exercises);
		else {
			assert.ok(pool.length && pool.every((id) => metadata(id).intensity === intensity));
			seen.push(...pool);
		}
		const workout = circuit({ ...choices, list: shuffleSequence(choices, 600) }, pool.length * 20);
		assert.deepEqual(new Set(ids(workout)), new Set(pool));
		assert.deepEqual(decodeWorkout(encodeWorkout(workout)), workout);
		assert.ok(replacementOptions({ ...choices, quiet: true }).every((id) => !metadata(id).jumping));
	}
	assert.deepEqual(seen.sort(), [...exercises].sort());
});

test('draft edits preserve the compatible prefix, exact time and repeated positions', () => {
	const choices = {
		...readChoices(),
		intensity: 'random',
		list: ['plank', 'squat', 'front-jack', 'squat', 'plank']
	};
	const original = structuredClone(choices);
	assert.deepEqual(customize(choices, structuredClone(choices)), choices);
	for (const seconds of [30, 60, 90, 120, 300, 600]) {
		const workout = circuit(choices, seconds);
		assert.deepEqual(ids(workout), ids(circuit(choices, 600)).slice(0, workout.steps.length));
		const updated = circuit(customize(choices, { ...choices, rest: 18 }), seconds);
		assert.deepEqual(ids(updated), ids(workout));
		assert.equal(
			updated.steps.reduce((n, step) => n + step.duration, 0) +
				(updated.steps.length - 1) * updated.rest,
			seconds
		);
	}
	assert.equal(restLimit(3, 120), 45);
	for (const constraint of [
		{ standing: true },
		{ quiet: true },
		{ excludedExercises: ['plank'] }
	]) {
		const updated = customize(choices, { ...choices, ...constraint });
		assert.equal(updated.list.length, choices.list.length);
		const allowed = replacementOptions(updated);
		updated.list.forEach((id, i) => {
			assert.ok(allowed.includes(id));
			if (allowed.includes(choices.list[i])) assert.equal(id, choices.list[i]);
		});
		if (!allowed.includes('plank')) assert.notEqual(updated.list[0], 'squat');
	}
	assert.deepEqual(choices, original);
});

test('shuffle changes even a single interval, and setup ordering improves equivalent rounds', (t) => {
	t.mock.method(Math, 'random', () => 0);
	const choices = {
		...readChoices(),
		standing: true,
		quiet: true,
		excludedExercises: ['forward-lunge']
	};
	for (const seconds of [30, 120, 600]) {
		const list = shuffleSequence(choices, seconds);
		assert.notDeepEqual(
			ids(circuit({ ...choices, list }, seconds)),
			ids(circuit(choices, seconds))
		);
		assert.ok(list.every((id) => replacementOptions(choices).includes(id)));
	}
	const draw = ['squat', 'plank', 'reverse-lunge', 'glute-bridge', 'forward-lunge', 'push-up'];
	const transitions = (list) =>
		list.filter((id, i) => metadata(id).end !== metadata(list[(i + 1) % list.length]).start).length;
	const ordered = setupOrder(draw);
	assert.ok(transitions(ordered) < transitions(draw));
	assert.deepEqual(ordered.toSorted(), draw.toSorted());
	assert.deepEqual(
		ids(
			decodeWorkout(
				encodeWorkout(circuit({ ...readChoices(), intensity: 'random', list: draw }, 230))
			)
		),
		draw
	);
});

test('replacement ranking observes authored restrictions, recent moves and easier evidence', (t) => {
	storage(t);
	setDraft({ ...readChoices(), intensity: 'random' });
	assert.equal(exercises.length, 31);
	assert.deepEqual(Object.keys(alternatives).sort(), [...exercises].sort());
	for (const id of exercises) {
		for (const option of gentler(id)) {
			assert.ok(exercises.includes(option));
			assert.notEqual(option, id);
			if (alternatives[id].substitutions.includes(option))
				assert.ok(!progressions(option).includes(id));
		}
	}
	const { suggestions, more, easier } = rankedReplacements('plank', 'squat', ['push-up']);
	assert.ok(gentler('plank').includes(easier));
	assert.equal(suggestions.length, 3);
	assert.ok(suggestions.every((s) => !['plank', 'squat', 'push-up'].includes(s.id)));
	assert.equal(
		new Set([...suggestions.map((s) => s.id), ...more]).size,
		replacementOptions().length - 1
	);
	const only = rankedReplacements('plank', undefined, [], undefined, (id) => id === 'squat');
	assert.deepEqual(only.suggestions, [{ id: 'squat', kind: 'standing' }]);
	assert.equal(only.easier, undefined);
	assert.deepEqual(
		rankedReplacements('squat', undefined, [], {
			...readChoices(),
			easy: true,
			standing: true,
			excludedExercises: exercises.filter((id) => id !== 'squat')
		}).suggestions,
		[]
	);
});

test('explicit avoidance survives reload, Shuffle, feedback and can be undone', (t) => {
	storage(t);
	rememberPreferences({ intensity: 'medium' }, ['intensity']);
	assert.equal(avoidExercise('squat'), 'saved');
	const choices = readChoices();
	assert.deepEqual(choices.excludedExercises, ['squat']);
	assert.ok(!choices.list.includes('squat'));
	assert.ok(!shuffleSequence(choices, 300).includes('squat'));
	saveFeedback('easy', 'a', circuit(choices, 120));
	assert.ok(!replacementOptions().includes('squat'));
	assert.ok(!readChoices().list.includes('squat'));
	allowExercise('squat');
	assert.ok(replacementOptions().includes('squat'));
});

test('feedback applies once, rebases edits, respects explicit constraints and reports no variation', (t) => {
	storage(t);
	const choices = { ...readChoices(), seconds: 120, standing: true, quiet: true };
	rememberPreferences(choices, ['standing', 'quiet', 'seconds']);
	const workout = circuit(choices, 120);
	const next = () => circuit(readChoices(), readChoices().seconds);
	const difficulty = (w) => ids(w).reduce((sum, id) => sum + metadata(id).difficulty, 0);
	assert.equal(saveFeedback('hard', 's', workout), 'saved');
	const gentle = next();
	assert.equal(feedbackChange(), 'different');
	assert.notDeepEqual(ids(gentle), ids(workout));
	assert.notEqual(ids(gentle)[0], ids(gentle)[1]);
	assert.ok(difficulty(gentle) <= difficulty(workout));
	saveFeedback('hard', 's', workout);
	assert.deepEqual(next(), gentle);
	saveFeedback('easy', 's', workout);
	assert.equal(difficulty(next()), difficulty(workout) + 1);
	assert.deepEqual(feasibility(next()), feasibility(workout));
	assert.equal(next().rest, workout.rest);
	saveFeedback('right', 's', workout);
	assert.deepEqual(next(), workout);
	rememberPreferences(
		{
			...choices,
			intensity: 'medium',
			easy: true,
			excludedExercises: exercises.filter((id) => id !== 'squat')
		},
		['intensity', 'easy', 'excludedExercises']
	);
	assert.equal(saveFeedback('easy', 'other', next()), 'unavailable');
	assert.ok(ids(next()).every((id) => id === 'squat'));
	assert.equal(avoidExercise('squat'), 'unavailable');
});

test('equipment and posture constrain graph substitutions and extensions', () => {
	const c = { ...readChoices(), intensity: 'random' };
	const easier = (id, prefs = {}) =>
		rankedReplacements(id, undefined, [], { ...c, ...prefs }).easier;
	assert.equal(easier('push-up'), 'standing-reaches');
	assert.equal(easier('push-up', { wall: true }), 'wall-push-up');
	assert.equal(easier('squat-jump', { chair: true }), 'squat');
	assert.equal(easier('squat', { chair: true }), 'sit-to-stand');
	assert.equal(easier('squat', { chair: true, standing: true }), 'side-steps');
	assert.equal(easier('shoulder-rolls'), undefined);
	for (const rest of [0, 5, 10, 20, 45])
		for (const seconds of [1, 11, 30, 60, 90, 120, 300]) {
			const preferences = { ...c, rest, standing: true, quiet: true, easy: true };
			const extra = continuation(seconds, ['side-steps'], preferences);
			assert.ok(compatible(extra, preferences));
			const all = ['side-steps', ...ids(extra)];
			assert.ok(all.every((id, i) => id !== all[i - 1]));
			assert.equal(
				extra.steps.reduce((sum, step) => sum + step.duration, 0) +
					extra.rest * (extra.steps.length - 1),
				seconds
			);
		}
	assert.equal(continuation(30, [], { ...c, excludedExercises: exercises }), undefined);
});

test('continuation amount retains original commitment and exact positive remainder', () => {
	assert.equal(extensionSeconds(30, 30), 30);
	assert.equal(extensionSeconds(30, 90, 120), 30);
	assert.equal(extensionSeconds(120, 120), 120);
	assert.equal(extensionSeconds(540, 540, 600), 60);
	assert.equal(extensionSeconds(540, 599, 600), 1);
	assert.equal(extensionSeconds(540, 600, 600), 120);
});

test('one workout edits never become defaults through exclusion, feedback or replay', (t) => {
	storage(t);
	const c = readChoices();
	setDraft({ ...c, standing: true, chair: true, morePrep: true });
	assert.ok(currentChoices().standing);
	assert.equal(avoidExercise('plank'), 'saved');
	assert.ok(!replacementOptions().includes('plank'));
	const actual = circuit({ ...c, list: ['heel-raises', 'arm-circles', 'side-steps'] }, 120);
	saveFeedback('right', 'one', actual);
	assert.deepEqual(replay(), actual);
	setDraft();
	assert.ok(!currentChoices().standing && !currentChoices().chair && !currentChoices().morePrep);
	assert.deepEqual(replay(), actual);
	avoidExercise('arm-circles');
	assert.equal(replay(), undefined);
	allowExercise('arm-circles');
	assert.deepEqual(replay(), actual);
	saveFeedback('easy', 'two', actual);
	saveFeedback(undefined, 'two', actual);
	assert.deepEqual(replay(), actual);
	clearChoices();
	assert.deepEqual(readChoices(), c);
});

test('at the end of the graph use recovery, or repeat with explicit rest', (t) => {
	storage(t);
	const c = {
		...readChoices(),
		excludedExercises: exercises.filter((id) => id !== 'shoulder-rolls')
	};
	const workout = circuit(c, 120);
	rememberPreferences(c, ['excludedExercises']);
	assert.equal(saveFeedback('hard', 'one', workout), 'saved');
	assert.equal(feedbackChange(), 'recovery');
	assert.equal(readChoices().rest, 15);
	rememberPreferences(c, ['rest']);
	assert.equal(saveFeedback('hard', 'two', workout), 'saved');
	assert.equal(feedbackChange(), 'repeat');
	assert.deepEqual(replay(), workout);
});
