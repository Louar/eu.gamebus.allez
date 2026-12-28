import test from 'node:test';
import assert from 'node:assert/strict';
import { progress, type Goal } from '../src/lib/goals.ts';
import { plannedSeconds } from '../src/lib/calendar.ts';
import { eligible, quickWorkout } from '../src/lib/minimal-workout.ts';
import { filteredExercises } from '../src/lib/exercise-categories.ts';
import {
	Session,
	example,
	encodeWorkout,
	decodeWorkout,
	parseWorkout,
	type Workout
} from '../src/lib/workout.ts';
import { demoFrames, exercises, Tracker, type PoseFrame } from '../src/lib/motion.ts';
import schema from '../workoutDefinition.schema.json' with { type: 'json' };

test('goal periods preserve month-end anchors and include the last day', () => {
	const goal: Goal = {
		start: '2024-01-31',
		end: '2024-04-01',
		period: 'monthly',
		minimumNrOfWorkouts: 1,
		createdAt: new Date(),
		minimumDuration: 60
	};
	const rows = progress(
		goal,
		[{ start: new Date(2024, 3, 1, 23), duration: 60, exercises: 1 }],
		'2024-05-01'
	);
	assert.deepEqual(
		rows.map((r) => [r.start, r.end, r.met]),
		[
			['2024-03-31', '2024-04-01', true],
			['2024-02-29', '2024-03-30', false],
			['2024-01-31', '2024-02-28', false]
		]
	);
});

test('each workout must independently meet both the exercise and quality targets', () => {
	const goal: Goal = {
		start: '2026-03-20',
		period: 'biweekly',
		minimumNrOfWorkouts: 2,
		createdAt: new Date(),
		minimumQuality: 80,
		minimumNrOfExercises: 3
	};
	const entry = { start: new Date(2026, 2, 29, 12), duration: 100, exercises: 3 };
	const rows = progress(
		goal,
		[
			entry,
			{ ...entry, quality: 79 },
			{ ...entry, quality: 90, exercises: 2 },
			{ ...entry, quality: 80 },
			{ ...entry, quality: 100 }
		],
		'2026-04-03'
	);
	assert.deepEqual(
		rows.map((r) => [r.start, r.count, r.met]),
		[
			['2026-04-03', 0, false],
			['2026-03-20', 2, true]
		]
	);
});

const encodedExample =
	'eyJ2IjoxLCJyZXN0IjoxNSwic3RlcHMiOlt7ImV4ZXJjaXNlIjoic3F1YXQiLCJyZXBzIjoxMH0seyJleGVyY2lzZSI6Imp1bXBpbmctamFjayIsImR1cmF0aW9uIjoyMH0seyJyZXN0IjoxMH0seyJleGVyY2lzZSI6InBsYW5rIiwiaG9sZCI6MzB9XSwicmVwZWF0Ijp7InJvdW5kcyI6M319';
const squat = { exercise: 'squat', reps: 1 } as const;
const interval = { exercise: 'squat', duration: 2 } as const;
const plank = demoFrames('plank')[0];
const cycle = demoFrames('squat');

test('shared circuits replace exercise rest only at round boundaries and never after the final round', () => {
	for (const roundRest of [undefined, 0, 7]) {
		const workout: Workout = {
			v: 1,
			steps: [interval, interval],
			rest: 3,
			...(roundRest === undefined ? {} : { roundRest }),
			repeat: { rounds: 2 }
		};
		const shared = decodeWorkout(encodeWorkout(workout));
		assert.deepEqual(shared, workout);
		const seconds = 14 + (roundRest ?? 3);
		assert.equal(plannedSeconds(shared), seconds);
		const session = new Session(shared);
		session.start(0);
		session.tick(seconds);
		assert.equal(session.state, 'finished');
		assert.equal(session.elapsed, seconds);
		assert.deepEqual(
			session.results.map((r) => r.startedAt),
			[0, 5, seconds - 7, seconds - 2]
		);
	}
	for (const roundRest of [-1, 0.5, '5', null, Number.MAX_SAFE_INTEGER + 1]) {
		assert.throws(() => parseWorkout({ ...example, roundRest }), /invalid-workout/);
	}
});

test('custom rests and a separate round break survive sharing and resuming mid-break', () => {
	const session = run([interval, { rest: 3 }, interval, interval], {
		roundRest: 6,
		repeat: { rounds: 2 }
	});
	const shared = decodeWorkout(encodeWorkout(session.workout));
	assert.equal(plannedSeconds(shared), 24);
	session.pause(11);
	const resumed = new Session(shared);
	resumed.restore(session.checkpoint(), session, 40);
	assert.deepEqual(resumed.step, { rest: 6 });
	assert.equal(resumed.remaining, 4);
	resumed.resume(40);
	resumed.tick(53);
	assert.equal(resumed.completedRounds, 2);
	assert.equal(resumed.elapsed, 24);
});

test('timed circuits account for round breaks in lookahead and stop within the break', () => {
	const session = run([interval], { roundRest: 6, repeat: { duration: 7 } });
	assert.equal(session.nextExercise, null);
	session.tick(3);
	assert.equal(session.state, 'rest');
	assert.equal(session.nextExercise, null);
	session.tick(8);
	assert.equal(session.state, 'finished');
	assert.equal(session.elapsed, 7);
	assert.equal(session.results.length, 1);
});

test('guided auto-start credits rest toward setup without a camera confirmation', () => {
	const floor = { exercise: 'plank', duration: 20 } as const;
	for (const rest of [0, 4, 10]) {
		const s = run([interval, floor], { rest });
		s.guided = s.autoStartNext = true;
		s.tick(2);
		if (rest) assert.equal(s.state, 'rest');
		s.tick(2 + rest);
		if (rest < 10) {
			assert.deepEqual(s.setup, { seconds: 10 - rest, ready: false });
			s.resume(12);
		}
		assert.equal(s.state, 'exercise');
		assert.deepEqual(s.step, floor);
	}
});

test('observations report each rep once, including transitions to rest and finish', () => {
	const s = run([{ ...squat, reps: 2 }, { rest: 2 }, squat]);
	let t = 0;
	for (const expected of ['exercise', 'rest', 'finished']) {
		const epoch = s.epoch;
		let reps = 0;
		for (const frame of cycle) {
			for (let i = 0; i < 3; i++) {
				if (s.observe({ ...frame, timestamp: t }, epoch)?.rep) reps++;
				t += 0.05;
			}
		}
		assert.equal(reps, 1);
		assert.equal(s.state, expected);
		if (expected === 'rest') s.tick((t += 2));
	}
});

function run(steps: Workout['steps'], extra: Partial<Omit<Workout, 'steps' | 'v'>> = {}) {
	const session = new Session({ v: 1, steps, rest: 0, ...extra });
	session.start(0);
	return session;
}
function visit(s: Session, frames: PoseFrame[], t: number, epoch = s.epoch) {
	for (const f of frames)
		for (let i = 0; i < 3; i++) {
			s.observe({ ...f, timestamp: t }, epoch);
			t += 0.05;
		}
	return t;
}
function near(actual: number, expected: number) {
	assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
}

test('quick filters exclude floor work across overlapping groups and handle small pools', () => {
	assert.deepEqual(eligible([], []), exercises);
	assert.deepEqual(
		eligible([], ['floor']).filter((id) => id !== 'sit-to-stand' && id !== 'seated-marching'),
		eligible(['standing'], [])
	);
	assert.ok(eligible(['upper'], ['floor']).includes('standing-reaches'));
	assert.ok(!eligible(['upper'], ['floor']).includes('push-up'));
	assert.throws(() => quickWorkout(3, 1, 0, []));
	const pool = eligible(['full'], ['floor']);
	const workout = quickWorkout(5, 2, 0, pool);
	assert.deepEqual(workout.repeat, { rounds: 2 });
	assert.equal(workout.steps.length, 5);
	workout.steps.forEach((s, i) => {
		assert.ok('exercise' in s && pool.includes(s.exercise));
		if (i) assert.notDeepEqual(s, workout.steps[i - 1]);
	});
});

test('row filters use homepage effort, equipment and exclusion rules', () => {
	assert.deepEqual(filteredExercises({ intensity: 'random' }), filteredExercises({}));
	assert.deepEqual(filteredExercises({ wall: true, chair: true }), exercises);
	assert.ok(!filteredExercises({}).includes('wall-push-up'));
	assert.ok(!filteredExercises({}).includes('seated-marching'));
	assert.deepEqual(filteredExercises({ standing: true, easy: true, intensity: 'medium' }), [
		'squat'
	]);
	assert.deepEqual(
		filteredExercises({ intensity: 'high', quiet: true, excludedGroups: ['core'] }),
		['push-up']
	);
});

test('each timed filter redraws on opening a link but not when starting the preview', (t) => {
	const steps = [
		{ filter: { intensity: 'high', quiet: true }, duration: 15 },
		{ filter: { intensity: 'medium', easy: true, excludedExercises: ['dead-bug'] }, duration: 25 }
	];
	const random = t.mock.method(Math, 'random', () => 0);
	const plan = parseWorkout({ v: 1, steps });
	assert.deepEqual(plan.steps[1], { ...steps[1], exercise: 'squat' });
	const encoded = encodeWorkout(plan);
	assert.deepEqual(JSON.parse(Buffer.from(encoded, 'base64url').toString()), { ...plan, steps });
	random.mock.mockImplementation(() => 0.99);
	const preview = decodeWorkout(encoded);
	assert.notDeepEqual(preview.steps[0], plan.steps[0]);
	random.mock.mockImplementation(() => 0);
	assert.deepEqual(new Session(preview).step, preview.steps[0]);
	assert.equal(encodeWorkout(preview), encoded);
});

test('reject malformed or impossible filters and mismatched draws', () => {
	for (const row of [
		{ filter: null },
		{ filter: [] },
		{ filter: { extra: true } },
		{ filter: { standing: 1 } },
		{ filter: { intensity: 'any' } },
		{ filter: { excludedGroups: ['standing'] } },
		{ filter: { excludedExercises: ['unknown'] } },
		{ filter: { excludedExercises: 'squat' } },
		{ filter: { intensity: 'high', easy: true } },
		{ filter: { quiet: true }, exercise: 'jumping-jack' },
		{ filter: {}, group: 'core' },
		{ filter: {}, reps: 1 },
		{ filter: {}, duration: 0 }
	])
		assert.throws(() => parseWorkout({ v: 1, steps: [{ duration: 10, ...row }] }));
});

test('group links preserve the recipe and the session uses the preview draw', () => {
	const plan = parseWorkout({ v: 1, steps: [{ group: 'standing', duration: 20 }] });
	const encoded = encodeWorkout(plan);
	const preview = decodeWorkout(encoded);
	assert.equal(encodeWorkout(preview), encoded);
	const step = preview.steps[0];
	assert.ok(
		'group' in step &&
			step.group === 'standing' &&
			eligible(['standing'], []).includes(step.exercise)
	);
	assert.deepEqual(new Session(preview).step, step);
	for (const bad of [
		{ group: 'unknown', duration: 1 },
		{ group: 'core', reps: 5 },
		{ group: 'standing', exercise: 'plank', duration: 1 }
	])
		assert.throws(() => parseWorkout({ v: 1, steps: [bad] }));
});

test('duration mode keeps cycling for the combined active budget without promising a phantom exercise', () => {
	const session = new Session(quickWorkout(3, 2, 10, ['squat', 'plank'], 60));
	session.start(0);
	session.tick(80);
	assert.equal(session.state, 'exercise');
	assert.equal(session.results.length, 2);
	assert.equal(session.nextExercise, null);
	session.tick(125);
	assert.equal(session.elapsed, 120);
	assert.equal(session.state, 'finished');
});

test('previously shared links stay canonical when the planner default changes', () => {
	const shared: Workout = {
		v: 1,
		rest: 15,
		steps: [
			{ exercise: 'squat', reps: 10 },
			{ exercise: 'jumping-jack', duration: 20 },
			{ rest: 10 },
			{ exercise: 'plank', hold: 30 }
		],
		repeat: { rounds: 3 }
	};
	assert.equal(encodeWorkout(shared), encodedExample);
	assert.deepEqual(decodeWorkout(encodedExample), shared);
	assert.deepEqual(decodeWorkout(encodeWorkout(example)), example);
	const w = { v: 1, steps: [squat, squat], rest: 0, repeat: { duration: 600 } } as const;
	assert.deepEqual(decodeWorkout(encodeWorkout(parseWorkout(w))), w);
	assert.deepEqual(parseWorkout({ v: 1, steps: [squat] }), { v: 1, steps: [squat], rest: 15 });
});

test('the published exercise catalog matches shareable rep, hold and interval prescriptions', () => {
	assert.deepEqual([...schema.$defs.exercise.enum].sort(), [...exercises].sort());
	for (const exercise of exercises) {
		const isHold = schema.$defs.holdStep.properties.exercise.enum.includes(exercise);
		const workout: Workout = {
			v: 1,
			rest: 0,
			steps: [isHold ? { exercise, hold: 3 } : { exercise, reps: 3 }, { exercise, duration: 5 }]
		};
		assert.deepEqual(decodeWorkout(encodeWorkout(workout)), workout);
		assert.throws(() =>
			parseWorkout({ v: 1, steps: [isHold ? { exercise, reps: 3 } : { exercise, hold: 3 }] })
		);
	}
});

test('reject ambiguous, unsupported or unsafe prescriptions', () => {
	const nums = [null, '1', -2, 0.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity];
	const invalid = [
		null,
		[],
		{ ...example, v: 2 },
		{ ...example, title: 'x' },
		...[
			[],
			[{ rest: 1 }],
			[null],
			[{ exercise: 'plank' }],
			[{ exercise: 'curl', reps: 1 }],
			[{ exercise: 'plank', reps: 1 }],
			[{ exercise: 'squat-hold', reps: 1 }],
			[{ exercise: 'squat', hold: 1 }],
			[{ ...squat, duration: 1 }],
			[{ ...squat, rest: 1 }],
			[squat, { rest: 1, extra: true }],
			...[0, ...nums].flatMap((n) => [
				[{ ...squat, reps: n }],
				[squat, { rest: n }],
				[{ exercise: 'plank', hold: n }],
				[{ exercise: 'sit-up', duration: n }]
			])
		].map((steps) => ({ v: 1, steps })),
		...nums.map((rest) => ({ ...example, rest })),
		...[
			null,
			{},
			{ rounds: 1, duration: 10 },
			{ rounds: 0 },
			{ duration: 0 },
			{ rounds: 1, rest: 1 },
			...nums.map((rounds) => ({ rounds }))
		].map((repeat) => ({ ...example, repeat }))
	];
	for (const raw of invalid) assert.throws(() => parseWorkout(raw));
});

test('reject malformed and oversized URL payloads', () => {
	for (const raw of [
		'',
		'e',
		'e30=',
		'invalid+input',
		encodedExample + '\n',
		'A'.repeat(16385),
		'ew',
		'_w',
		'e31'
	])
		assert.throws(() => decodeWorkout(raw));
	assert.throws(() => encodeWorkout({ v: 1, steps: Array.from({ length: 1200 }, () => squat) }));
});

test('practice, countdown and repeated starts cannot credit the session', () => {
	const practice = new Tracker('squat');
	let practiceReps = 0,
		t = 0;
	for (const frame of cycle)
		for (let i = 0; i < 3; i++)
			practiceReps += Number(practice.update({ ...frame, timestamp: (t += 0.05) }).rep);
	assert.equal(practiceReps, 1);
	const s = new Session({ v: 1, steps: [squat, squat], rest: 0 });
	const practiceEpoch = s.epoch;
	s.tick(100);
	s.start(103);
	s.start(120);
	visit(s, cycle, 104, practiceEpoch);
	assert.equal(s.elapsed, 0);
	assert.equal(s.current!.reps, 0);
	visit(s, cycle, 105);
	assert.equal(s.stepIndex, 1);
	assert.equal(s.current!.reps, 0);
	visit(s, cycle, 106);
	assert.deepEqual(
		s.results.map((r) => [r.stepIndex, r.reps, r.partial]),
		[
			[0, 1, false],
			[1, 1, false]
		]
	);
	assert.equal(s.state, 'finished');
	assert.equal(s.completedRounds, 1);
});

test('automatic rests only between adjacent exercises; explicit rests occupy their prescribed positions', () => {
	const s = run([interval, interval, { rest: 3 }, interval], { rest: 5, repeat: { rounds: 2 } });
	s.tick(2);
	assert.deepEqual(s.step, { rest: 5 });
	assert.equal(s.nextExercise, 'squat');
	s.tick(7);
	assert.equal(s.stepIndex, 1);
	assert.equal(s.state, 'exercise');
	s.tick(9);
	assert.deepEqual(s.step, { rest: 3 });
	assert.equal(s.stepIndex, 2);
	s.tick(12);
	assert.equal(s.stepIndex, 3);
	s.tick(14);
	assert.equal(s.completedRounds, 1);
	assert.equal(s.round, 2);
	assert.equal(s.stepIndex, 0);
	assert.deepEqual(s.step, { rest: 5 });
	s.tick(100);
	assert.equal(s.elapsed, 33);
	assert.equal(s.state, 'finished');
	assert.equal(s.results.length, 6);
	assert.equal(s.completedRounds, 2);
});

test('leading, adjacent and terminal explicit rests are not removed', () => {
	const s = run([{ rest: 2 }, interval, { rest: 3 }, { rest: 4 }], {
		rest: 99,
		repeat: { rounds: 2 }
	});
	assert.equal(s.state, 'rest');
	assert.equal(s.nextExercise, 'squat');
	s.tick(7);
	assert.deepEqual(s.step, { rest: 4 });
	assert.equal(s.nextExercise, 'squat');
	s.tick(11);
	assert.equal(s.round, 2);
	assert.deepEqual(s.step, { rest: 2 });
	s.tick(18);
	assert.equal(s.nextExercise, null);
	s.tick(25);
	assert.equal(s.elapsed, 22);
});

test('late ticks traverse exact deadlines; exact circuit/round ties count the completed round', () => {
	const s = run([interval, interval], { repeat: { duration: 8 } });
	s.tick(25);
	assert.equal(s.elapsed, 8);
	assert.equal(s.completedRounds, 2);
	assert.equal(s.round, 2);
	assert.deepEqual(
		s.results.map((r) => [r.round, r.stepIndex, r.partial]),
		[
			[1, 0, false],
			[1, 1, false],
			[2, 0, false],
			[2, 1, false]
		]
	);
	assert.equal(s.circuitRemaining, 0);
});

test('circuit expires during a rep: keep completed reps and discard incomplete motion', () => {
	const s = run([interval, { exercise: 'squat', reps: 4 }], { repeat: { duration: 4 } });
	s.tick(2);
	visit(s, cycle, 2.2);
	visit(s, cycle.slice(0, 2), 3.7);
	s.tick(4.5);
	assert.equal(s.state, 'finished');
	assert.equal(s.elapsed, 4);
	assert.equal(s.completedRounds, 0);
	assert.equal(s.results[1].reps, 1);
	assert.equal(s.results[1].partial, true);
	visit(s, cycle, 6);
	s.finish(10);
	assert.equal(s.results.length, 2);
});

test('stale frame epochs, capture times, invalid clocks and duplicate timestamps do not credit the next step', () => {
	const s = run([interval, interval]);
	const epoch = s.epoch;
	s.tick(2.1);
	visit(s, cycle, 2.15, epoch);
	visit(s, cycle, 1.45, s.epoch);
	for (const f of cycle) for (let i = 0; i < 3; i++) s.observe({ ...f, timestamp: 2.2 }, s.epoch);
	s.tick(NaN);
	s.tick(0);
	s.pause(1);
	s.finish(Infinity);
	assert.equal(s.state, 'exercise');
	assert.equal(s.current!.reps, 0);
	assert.equal(s.elapsed, 2.2);
	// Capture may legitimately lag a rendering tick, within the same epoch.
	s.tick(3);
	visit(s, cycle, 2.5);
	assert.equal(s.current!.reps, 1);
	assert.equal(s.elapsed, 3);
});

test('pause/background suspends rest, step, circuit clocks; foreground reacquires starting posture', () => {
	const s = run([{ rest: 3 }, { exercise: 'squat', reps: 2 }], { repeat: { duration: 8 } });
	s.pause(1);
	s.tick(100);
	assert.equal(s.remaining, 2);
	assert.equal(s.circuitRemaining, 7);
	s.resume(101);
	s.tick(103);
	const epoch = s.epoch;
	visit(s, cycle.slice(0, 2), 103.1);
	s.pause(103.5);
	s.resume(107.5);
	visit(s, cycle, 107.6, epoch);
	visit(s, [cycle[2]], 108.1);
	assert.equal(s.current!.reps, 0);
	visit(s, cycle, 108.4);
	assert.equal(s.current!.reps, 1);
	s.tick(112);
	assert.equal(s.state, 'finished');
	assert.equal(s.elapsed, 8);
});

test('hold target is a continuous streak, not accumulated hold time', () => {
	const s = run([{ exercise: 'plank', hold: 1 }]);
	for (let i = 0; i <= 8; i++) s.observe({ ...plank, timestamp: i / 10 }, s.epoch);
	near(s.current!.held, 0.8);
	s.pause(0.9);
	assert.equal(s.current!.continuous, 0);
	s.resume(5);
	for (let i = 0; i <= 8; i++) s.observe({ ...plank, timestamp: 5 + i / 10 }, s.epoch);
	near(s.current!.held, 1.6);
	near(s.current!.longest, 0.8);
	assert.equal(s.state, 'exercise');
	s.observe({ ...plank, timestamp: 6, missing: true }, s.epoch);
	assert.equal(s.current!.continuous, 0);
	for (let i = 0; i <= 10; i++) s.observe({ ...plank, timestamp: 7 + i / 10 }, s.epoch);
	assert.equal(s.state, 'finished');
	near(s.results[0].held, 2.6);
	near(s.results[0].longest, 1);
});

test('tracking loss and provider interruptions do not stop time or bridge holds', () => {
	const s = run([{ exercise: 'plank', duration: 5 }]);
	visit(s, [plank], 0);
	s.interrupt(0.2);
	visit(s, [plank], 2);
	near(s.current!.held, 0.2);
	near(s.current!.longest, 0.1);
	s.observe({ ...plank, timestamp: 2.2, missing: true }, s.epoch);
	s.tick(7);
	assert.equal(s.elapsed, 5);
	near(s.results[0].lost, 4.6);
	assert.equal(s.results[0].partial, false);
});

test('manual finish while paused preserves partial results without wall clock leakage', () => {
	const s = run([interval]);
	visit(s, cycle, 0.1);
	s.pause(1);
	s.finish(1000);
	assert.equal(s.state, 'finished');
	assert.equal(s.elapsed, 1);
	assert.equal(s.results[0].reps, 1);
	assert.equal(s.results[0].partial, true);
});

test('quality survives interruptions and is saved separately for each round', () => {
	const s = run([interval], { repeat: { rounds: 2 } });
	assert.equal(s.current!.quality, null);
	visit(s, cycle, 0.1);
	const score = s.current!.quality;
	assert.ok(score !== null && Number.isInteger(score) && score >= 0 && score <= 100);
	s.pause(1);
	s.resume(5);
	visit(s, [cycle[0]], 5.1);
	assert.equal(s.current!.quality, score);
	s.tick(6);
	assert.equal(s.results[0].quality, score);
	assert.equal(s.current!.quality, null);
	s.finish(6.1);
	assert.equal(s.results[1].quality, null);
});

test('round target changes preserve progress and control when the session ends', () => {
	const original: Workout = { v: 1, steps: [interval], rest: 0 };
	const s = new Session(original);
	assert.equal(s.setRounds(3), true);
	assert.equal(original.repeat, undefined);
	s.start(0);
	assert.equal(s.setRounds(4), false);
	s.tick(2);
	assert.equal(s.round, 2);
	s.pause(3);
	const earned = structuredClone(s.results);
	assert.equal(s.setRounds(1), false);
	assert.equal(s.setRounds(2), true);
	assert.deepEqual(s.results, earned);
	assert.equal(s.elapsed, 3);
	assert.equal(s.current?.elapsed, 1);
	s.tick(100);
	assert.equal(s.elapsed, 3);
	s.resume(100);
	s.tick(101);
	assert.equal(s.state, 'finished');
	assert.equal(s.completedRounds, 2);
	assert.equal(s.setRounds(5), false);
});

test('invalid round targets and time-budget conversions are rejected', () => {
	const s = new Session({ v: 1, steps: [interval] });
	for (const n of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
		assert.equal(s.setRounds(n), false);
	}
	const timed = run([interval], { repeat: { duration: 10 } });
	timed.pause(1);
	assert.equal(timed.setRounds(2), false);
	assert.deepEqual(timed.workout.repeat, { duration: 10 });
});
