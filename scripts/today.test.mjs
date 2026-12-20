import assert from 'node:assert/strict';
import test from 'node:test';
import {
	circuit,
	prepareToday,
	replacementOptions,
	sequence,
	maxSeconds
} from '../src/lib/today.ts';
import { encodeWorkout, decodeWorkout } from '../src/lib/workout.ts';
import { progress } from '../src/lib/goals.ts';
import { members } from '../src/lib/exercise-categories.ts';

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
	assert.equal(fresh.suggested, 30);
	assert.equal(fresh.workout.rest, 0);
	assert.deepEqual(fresh.workout.steps, [{ exercise: 'squat', duration: 30 }]);
	for (const seconds of [30, 35, 60, 90, 120, 415, 600, maxSeconds]) {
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
		assert.ok(allowed.every((id) => !members.floor.includes(id) && !members.cardio.includes(id)));
		assert.ok(sequence(settings).every((id) => allowed.includes(id)));
		assert.ok(circuit(settings, 600).steps.every((s) => allowed.includes(s.exercise)));
	}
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
		workouts: [{ start: new Date('2026-03-16T23:59') }]
	};
	const result = prepareToday(data, today, choices);
	assert.equal(result.returning, true);
	assert.equal(prepareToday(data, today, choices, 15).returning, false);
	assert.equal(result.next.start, '2026-04-01');
	assert.equal(result.workout.steps.length, 8);
	assert.equal(result.workout.repeat.duration, 310);
});
