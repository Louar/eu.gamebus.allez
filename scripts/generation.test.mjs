import assert from 'node:assert/strict';
import test from 'node:test';
import { exercises } from '../src/lib/motion.ts';
import { metadata, setupOrder } from '../src/lib/exercise-categories.ts';
import { decodeWorkout, encodeWorkout } from '../src/lib/workout.ts';
import {
	avoidExercise,
	circuit,
	customize,
	feasibility,
	prepareToday,
	rankedReplacements,
	readChoices,
	remember,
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
			setItem: (key, value) => data.set(key, value)
		}
	});
	t.after(() => {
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
	assert.deepEqual(feasibility(preview), { standing: true, quiet: true });
	assert.equal(ids(preview)[0], 'squat');
	for (const id of ids(preview)) {
		assert.equal(metadata(id).equipment, 'none');
		assert.notEqual(metadata(id).coordination, 'high');
	}
});

test('draft edits preserve the compatible prefix, exact time and repeated positions', () => {
	const choices = { ...readChoices(), list: ['plank', 'squat', 'front-jack', 'squat', 'plank'] };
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
		ids(decodeWorkout(encodeWorkout(circuit({ ...readChoices(), list: draw }, 230)))),
		draw
	);
});

test('replacement ranking observes authored restrictions, recent moves and easier evidence', () => {
	for (const id of exercises) {
		for (const easier of metadata(id).easier)
			assert.ok(metadata(easier).difficulty < metadata(id).difficulty);
	}
	const { suggestions, more, easier } = rankedReplacements('plank', 'squat', ['push-up']);
	assert.ok(metadata('plank').easier.includes(easier));
	assert.equal(suggestions.length, 3);
	assert.ok(suggestions.every((s) => !['plank', 'squat', 'push-up'].includes(s.id)));
	assert.equal(new Set([...suggestions.map((s) => s.id), ...more]).size, exercises.length - 1);
	const only = rankedReplacements('plank', undefined, [], undefined, (id) => id === 'squat');
	assert.deepEqual(only.suggestions, [{ id: 'squat', kind: 'standing' }]);
	assert.equal(only.easier, undefined);
	assert.deepEqual(
		rankedReplacements('squat', undefined, [], { ...readChoices(), easy: true, standing: true })
			.suggestions,
		[]
	);
});

test('explicit avoidance survives reload, Shuffle, feedback and can be undone', (t) => {
	storage(t);
	assert.equal(avoidExercise('squat'), 'saved');
	const choices = readChoices();
	assert.deepEqual(choices.excludedExercises, ['squat']);
	assert.ok(!choices.list.includes('squat'));
	assert.ok(!shuffleSequence(choices, 300).includes('squat'));
	saveFeedback('easy', 'a', circuit(choices, 120));
	assert.ok(!replacementOptions().includes('squat'));
	assert.ok(!readChoices().list.includes('squat'));
	remember(customize(readChoices(), { ...readChoices(), excludedExercises: [] }));
	assert.ok(replacementOptions().includes('squat'));
});

test('feedback applies once, rebases edits, respects explicit constraints and reports no variation', (t) => {
	storage(t);
	const choices = { ...readChoices(), seconds: 120, standing: true, quiet: true };
	remember(choices);
	const workout = circuit(choices, 120);
	const next = () => circuit(readChoices(), readChoices().seconds);
	const difficulty = (w) => ids(w).reduce((sum, id) => sum + metadata(id).difficulty, 0);
	assert.equal(saveFeedback('hard', 's', workout), 'saved');
	const gentle = next();
	assert.ok(gentle.rest > workout.rest);
	assert.notEqual(ids(gentle)[0], ids(gentle)[1]);
	assert.ok(difficulty(gentle) < difficulty(workout));
	saveFeedback('hard', 's', workout);
	assert.deepEqual(next(), gentle);
	saveFeedback('easy', 's', workout);
	assert.equal(difficulty(next()), difficulty(workout) + 1);
	assert.deepEqual(feasibility(next()), { standing: true, quiet: true });
	assert.equal(next().rest, workout.rest);
	saveFeedback('right', 's', workout);
	assert.deepEqual(next(), workout);
	remember({ ...choices, easy: true });
	assert.equal(saveFeedback('easy', 'other', next()), 'unavailable');
	assert.ok(ids(next()).every((id) => id === 'squat'));
	assert.equal(avoidExercise('squat'), 'unavailable');
});
