import assert from 'node:assert/strict';
import test from 'node:test';
import {
	filteredExercises,
	members,
	groups,
	intensities,
	muscleGroups,
	type ExerciseFilter
} from '../src/lib/exercise-categories.ts';
import { exercises } from '../src/lib/motion.ts';
import {
	decodeWorkout,
	encodeWorkout,
	exactWorkout,
	normalizeFilter,
	parseWorkout,
	poolFor,
	restBefore,
	Session,
	type Step,
	type Workout
} from '../src/lib/workout.ts';

const trainer = { work: 20, name: 'Caf\u00e9', message: 'A & B\n\u52a0\u6cb9' };
const fixed = { exercise: 'squat', duration: 20 } as const;
const sample: Workout = {
	v: 1,
	trainer: { ...trainer, restrictions: { standing: true } },
	rest: 5,
	roundRest: 0,
	intensity: 'random',
	repeat: { duration: 90 },
	steps: [
		{ group: 'full', exercise: 'front-jack', duration: 20, inherit: true, after: 0 },
		{ rest: 3 },
		{
			filter: normalizeFilter({ quiet: true }),
			exercise: 'squat',
			duration: 15,
			inherit: false,
			after: 8
		},
		{ exercise: 'squat', reps: 4, after: 1 },
		{ exercise: 'squat-hold', hold: 5, inherit: false }
	]
};

function link(payload: unknown) {
	return Buffer.from(JSON.stringify(payload)).toString('base64url');
}

test('filter snapshots make every default explicit without changing membership or aliasing lists', () => {
	assert.deepEqual(normalizeFilter({}), {
		intensity: 'random',
		standing: false,
		quiet: false,
		easy: false,
		wall: false,
		chair: false,
		excludedGroups: [],
		excludedExercises: []
	});
	const filter: ExerciseFilter = {
		intensity: 'low',
		standing: true,
		quiet: true,
		easy: true,
		wall: true,
		chair: true,
		excludedGroups: ['lower'],
		excludedExercises: ['arm-circles']
	};
	const snapshot = normalizeFilter(filter);
	assert.deepEqual(snapshot, filter);
	assert.notEqual(snapshot.excludedGroups, filter.excludedGroups);
	assert.notEqual(snapshot.excludedExercises, filter.excludedExercises);
	for (const input of [
		{},
		filter,
		{ wall: true },
		{ chair: true },
		{ standing: true, quiet: true }
	]) {
		assert.deepEqual(filteredExercises(normalizeFilter(input)), filteredExercises(input));
	}
});

test('every picker setting survives independently, including equivalent pools and empty intersections', () => {
	for (const intensity of intensities)
		for (let mask = 0; mask < 512; mask++) {
			const rule = {
				intensity,
				standing: !!(mask & 1),
				quiet: !!(mask & 2),
				easy: !!(mask & 4),
				wall: !!(mask & 8),
				chair: !!(mask & 16),
				excludedGroups: muscleGroups.filter((_, i) => mask & (32 << i)),
				excludedExercises: mask % 2 ? [exercises[0]] : []
			} satisfies Required<ExerciseFilter>;
			const pool = filteredExercises(rule);
			const workout: Workout = {
				v: 1,
				trainer,
				steps: [{ filter: rule, duration: 20, exercise: pool[0] ?? 'squat' }]
			};
			if (!pool.length) {
				assert.throws(() => encodeWorkout(workout));
				continue;
			}
			const encoded = encodeWorkout(workout);
			const [step] = decodeWorkout(encoded, () => 0.99999).steps;
			assert.deepEqual('filter' in step && step.filter, rule);
			assert.deepEqual(poolFor(step), pool);
			assert.equal('exercise' in step && step.exercise, pool.at(-1));
		}
});

test('category links retain identity and long trainer links preserve every occurrence and user text', () => {
	const steps: Step[] = groups.map((group) => ({
		group,
		duration: 20,
		exercise: members[group][0]
	}));
	for (let i = 0; i < 48; i++)
		steps.push({
			exercise: 'squat',
			filter: normalizeFilter({ quiet: !!(i % 2), chair: !!(i % 3) }),
			duration: 20
		});
	const plan: Workout = {
		v: 1,
		rest: 0,
		trainer: { ...trainer, message: 'Groetjes! \ud83d\udc4b' },
		steps
	};
	const link = encodeWorkout(plan);
	assert.ok(link.length > 3000);
	for (const draw of [0, 0.5, 0.99]) {
		const decoded = decodeWorkout(link, () => draw);
		assert.equal(encodeWorkout(decoded), link);
		assert.deepEqual(decoded.trainer, plan.trainer);
		decoded.steps.forEach((s, i) => {
			assert.deepEqual(poolFor(s), poolFor(steps[i]));
			assert.ok('exercise' in s && poolFor(s).includes(s.exercise));
		});
	}
});

test('pool intersections preserve selector order and distinguish absent restrictions from an empty filter', () => {
	const wall: Step = { exercise: 'wall-push-up', reps: 5 };
	const group: Step = { ...fixed, group: 'lower' };
	assert.deepEqual(poolFor({ rest: 1 }), []);
	assert.deepEqual(poolFor(wall), ['wall-push-up']);
	assert.deepEqual(poolFor(wall, {}), []);
	assert.deepEqual(poolFor(wall, { wall: true }), ['wall-push-up']);
	assert.deepEqual(poolFor(group), members.lower);
	assert.deepEqual(poolFor(group, { intensity: 'medium', easy: true }), ['squat']);
	assert.deepEqual(poolFor({ ...fixed, filter: { wall: true, chair: true } }), exercises);
	assert.deepEqual(
		poolFor({ ...fixed, filter: { intensity: 'low' } }, { intensity: 'medium' }),
		[]
	);
	assert.deepEqual(
		poolFor(
			{ ...fixed, filter: { intensity: 'medium', easy: true } },
			{ excludedExercises: ['dead-bug'] }
		),
		['squat']
	);
});

test('compact trainer links keep the prescription, not the draw; sessions and exact replay keep the draw', () => {
	const encoded = encodeWorkout(sample);
	assert.ok(encoded.length < link(sample).length);
	assert.match(Buffer.from(encoded, 'base64url').toString(), /^\{"v":2,/);
	const first = decodeWorkout(encoded, () => 0);
	let draws = 0;
	const last = decodeWorkout(encoded, () => {
		draws++;
		return 0.99999;
	});
	assert.equal(draws, 2);
	for (const [plan, index] of [
		[first, 0],
		[last, -1]
	] as const) {
		assert.deepEqual(plan, {
			...sample,
			steps: sample.steps.map((step) =>
				'group' in step || 'filter' in step
					? { ...step, exercise: poolFor(step, sample.trainer?.restrictions).at(index) }
					: step
			)
		});
		assert.deepEqual(new Session(plan).workout, plan);
		assert.equal(encodeWorkout(plan), encoded);
	}
	assert.notDeepEqual(first, last);
	const replay = exactWorkout(last);
	assert.deepEqual(replay.steps[0], {
		exercise: 'jumping-jack',
		duration: 20,
		inherit: true,
		after: 0
	});
	assert.deepEqual(
		decodeWorkout(encodeWorkout(replay), () => assert.fail()),
		replay
	);
});

test('legacy selectors support deterministic editor reads and ordinary random player reads', (t) => {
	const encoded = link({
		v: 1,
		rest: 0,
		steps: [
			{ group: 'full', duration: 20 },
			{ filter: { quiet: true }, duration: 10 }
		]
	});
	const rng = t.mock.method(Math, 'random', () => 0.99999);
	const editor = decodeWorkout(encoded, () => 0);
	assert.equal(rng.mock.callCount(), 0);
	assert.deepEqual(editor.steps[0], { group: 'full', exercise: 'front-jack', duration: 20 });
	assert.deepEqual(decodeWorkout(encoded).steps[0], {
		group: 'full',
		exercise: 'burpee',
		duration: 20
	});
	assert.equal(rng.mock.callCount(), 2);
	assert.equal(encodeWorkout(editor), encoded);
});

test('after replaces adjacent rest only; manual rows, round boundaries and the finish keep their own timing', () => {
	const plan: Workout = {
		v: 1,
		trainer,
		rest: 5,
		roundRest: 7,
		repeat: { rounds: 2 },
		steps: [
			{ ...fixed, after: 0 },
			{ ...fixed, after: 2 },
			{ ...fixed, after: 99 },
			{ rest: 1 },
			{ rest: 3 },
			fixed,
			{ ...fixed, after: 100 }
		]
	};
	assert.deepEqual(
		plan.steps.map((_, i) => restBefore(plan, i)),
		[7, 0, 2, 0, 0, 0, 5]
	);
	const fallback = { ...plan };
	delete fallback.roundRest;
	assert.equal(restBefore(fallback, 0), 5);
	const session = new Session(decodeWorkout(encodeWorkout(plan)));
	session.start(0);
	session.tick(40);
	assert.deepEqual(session.step, { rest: 2 });
	session.tick(111);
	assert.deepEqual(session.step, { rest: 7 });
	session.tick(229);
	assert.equal(session.completedRounds, 2);
	assert.equal(session.state, 'finished');
	assert.equal(session.elapsed, 229);
});

test('legacy shorthand uses the same sampling and targets with an injected draw', (t) => {
	const rng = t.mock.method(Math, 'random', () => 0);
	const encoded = link({ steps: 25, rounds: 3, rest: 0 });
	const editor = decodeWorkout(encoded, () => 0);
	assert.equal(rng.mock.callCount(), 0);
	assert.deepEqual(editor, decodeWorkout(encoded));
	assert.equal(rng.mock.callCount(), 25);
	assert.throws(() => decodeWorkout(link({ steps: 26 }), () => 0), /invalid-workout/);
});

test('reject invalid metadata, malformed options, incompatible draws and empty intersections', () => {
	for (const value of [
		null,
		{},
		{ ...trainer, work: 0 },
		{ ...trainer, work: 1.5 },
		{ ...trainer, name: 1 },
		{ ...trainer, message: null },
		{ ...trainer, extra: true },
		...[
			null,
			{ quiet: 0 },
			{ excludedExercises: ['unknown'] },
			{ excludedExercises: ['squat'] },
			{ intensity: 'high', easy: true }
		].map((restrictions) => ({ ...trainer, restrictions }))
	]) {
		assert.throws(() => parseWorkout({ v: 1, trainer: value, steps: [fixed] }), /invalid-workout/);
	}
	for (const step of [
		{ rest: 1, after: 0 },
		{ rest: 1, inherit: true },
		{ ...fixed, inherit: 1 },
		{ ...fixed, after: -1 },
		{ ...fixed, after: 0.1 },
		{ ...fixed, group: 'lower', hold: 1 },
		{ group: 'floor', duration: 20 },
		{ group: 'full', exercise: 'burpee', duration: 20 },
		{ filter: { excludedExercises: [...exercises] }, duration: 20 }
	]) {
		assert.throws(() => parseWorkout({ ...sample, steps: [fixed, step] }), /invalid-workout/);
	}
	for (const payload of [
		{ v: 2 },
		{ v: 3 },
		{ v: 2, t: { w: 20, N: '', m: '' }, s: [] },
		{ ...sample, v: 2 },
		{ v: 2, t: { w: 20, N: '', m: '' }, s: [{ g: 'full', e: 'burpee', d: 20 }] }
	]) {
		assert.throws(() => decodeWorkout(link(payload)), /invalid-workout/);
	}
	assert.throws(
		() => encodeWorkout({ ...sample, trainer: { ...trainer, message: 'x'.repeat(16384) } }),
		/invalid-workout/
	);
	for (const bad of [-1, 1, NaN])
		assert.throws(() => decodeWorkout(encodeWorkout(sample), () => bad), /invalid-workout/);
});
