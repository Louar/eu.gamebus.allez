import assert from 'node:assert/strict';
import test from 'node:test';
import {
	circuit,
	prepareToday,
	randomizedSequence,
	readChoices,
	replacementOptions,
	sequence,
	maxSeconds
} from '../src/lib/today.ts';
import { encodeWorkout, decodeWorkout } from '../src/lib/workout.ts';
import { progress } from '../src/lib/goals.ts';
import { members, metadata } from '../src/lib/exercise-categories.ts';
import { exercises } from '../src/lib/motion.ts';

const choices = {
	standing: false,
	quiet: false,
	easy: false,
	rest: 10,
	list: ['squat', 'jumping-jack', 'plank']
};
const today = '2026-03-30';
const goal = {
	start: today,
	minimumNrOfWorkouts: 3,
	minimumDuration: 600,
	period: 'weekly',
	createdAt: new Date(today)
};

test('intro and quick choices preserve exact total including inter-exercise rest', () => {
	const fresh = prepareToday({ goals: [], workouts: [] }, today, choices);
	assert.equal(fresh.suggested, 120);
	assert.equal(fresh.workout.repeat.duration, 120);
	assert.equal(circuit(choices, 30).rest, 0);
	assert.equal(
		prepareToday({ goals: [], workouts: [] }, today, { ...choices, seconds: 30 }).suggested,
		30
	);
	for (const seconds of [30, 35, 60, 90, 120, 300, 415, 420, 600, maxSeconds]) {
		const workout = decodeWorkout(encodeWorkout(circuit(choices, seconds)));
		assert.equal(workout.repeat.duration, seconds);
		assert.equal(
			workout.steps.reduce((n, s) => n + s.duration, 0) + (workout.steps.length - 1) * workout.rest,
			seconds
		);
	}
});

test('standing and no jumping apply to generation, swaps and depleted selections', () => {
	const filters = {
		...choices,
		standing: true,
		quiet: true,
		list: ['plank', 'burpee', 'pogo-jump', 'front-jack']
	};
	for (const easy of [false, true]) {
		const settings = { ...filters, easy };
		const allowed = replacementOptions(settings);
		assert.ok(allowed.length);
		assert.ok(allowed.every((id) => members.standing.includes(id) && !metadata(id).jumping));
		assert.ok(allowed.includes('march-in-place'));
		assert.ok(sequence(settings).every((id) => allowed.includes(id)));
		assert.ok(circuit(settings, 600).steps.every((s) => allowed.includes(s.exercise)));
	}
});

test('randomize on apply, not when rendering or starting a workout', (t) => {
	const random = t.mock.method(Math, 'random', () => 0.99);
	const list = randomizedSequence(choices, 420);
	assert.deepEqual(list, replacementOptions(choices).reverse());
	assert.equal(randomizedSequence(choices, 30)[0], 'squat');
	const calls = random.mock.callCount();
	const saved = { ...choices, list, seconds: 420 };
	const preview = prepareToday({ goals: [], workouts: [] }, today, saved);
	assert.deepEqual(preview.workout, circuit(saved, 420));
	assert.equal(random.mock.callCount(), calls);
});

test('saved exclusions constrain swaps, stale lists and random generation', (t) => {
	const saved = {
		...choices,
		excludedGroups: ['lower', 'core', 'unknown'],
		excludedExercises: ['jumping-jack']
	};
	const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
	Object.defineProperty(globalThis, 'localStorage', {
		configurable: true,
		value: { getItem: () => JSON.stringify(saved) }
	});
	t.after(() => {
		if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
		else delete globalThis.localStorage;
	});
	const allowed = replacementOptions();
	assert.ok(allowed.includes('standing-reaches'));
	assert.ok(
		allowed.every(
			(id) => !members.lower.includes(id) && !members.core.includes(id) && id !== 'jumping-jack'
		)
	);
	assert.ok(readChoices().list.every((id) => allowed.includes(id)));
	assert.ok(randomizedSequence(readChoices(), 30).every((id) => allowed.includes(id)));
	assert.ok(circuit(readChoices(), 420).steps.every((s) => allowed.includes(s.exercise)));
});

test('never relax exclusions when only one or no exercises remain', () => {
	const single = {
		...choices,
		easy: true,
		excludedGroups: ['core'],
		excludedExercises: exercises.filter((id) => id !== 'squat')
	};
	assert.deepEqual(randomizedSequence(single, 300), ['squat']);
	assert.ok(circuit(single, 300).steps.every((step) => step.exercise === 'squat'));
	const empty = { ...single, excludedExercises: exercises };
	assert.deepEqual(replacementOptions(empty), []);
	assert.deepEqual(sequence(empty), []);
	assert.deepEqual(randomizedSequence(empty, 30), []);
	assert.throws(() => circuit(empty, 30), /no-exercises/);
});

test('goal overrides previous preferences, separate short sessions do not qualify', () => {
	const workouts = [600, 600, 300, 300, 30].map((duration) => ({
		start: new Date(`${today}T10:00`),
		duration,
		exercises: 1
	}));
	const result = prepareToday({ goals: [goal], workouts }, today, { ...choices, seconds: 90 });
	assert.equal(result.workout.repeat.duration, 600);
	assert.equal(progress(result.goal, workouts, today)[0].count, 2);
	workouts.at(-1).duration += 570;
	assert.equal(progress(result.goal, workouts, today)[0].count, 3);
});

test('exercise targets include every interval and gaps use local dates', () => {
	const count = { ...goal, minimumDuration: undefined, minimumNrOfExercises: 8 };
	const data = {
		goals: [{ ...goal, start: '2026-04-01' }, count],
		workouts: [{ start: new Date('2026-03-23T23:59'), duration: 30, exercises: 0 }]
	};
	const result = prepareToday(data, today, choices);
	assert.equal(result.returning, true);
	assert.equal(prepareToday(data, '2026-03-29', choices).returning, false);
	assert.equal(prepareToday(data, '2026-03-31', choices).returning, true);
	data.workouts.push({ start: new Date(`${today}T09:00`), duration: 11, exercises: 0 });
	assert.equal(prepareToday(data, today, choices).returning, false);
	assert.equal(result.next.start, '2026-04-01');
	assert.equal(result.workout.steps.length, 8);
	assert.equal(result.workout.repeat.duration, 310);
});
