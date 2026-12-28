import assert from 'node:assert/strict';
import test from 'node:test';
import {
	duePlan,
	pendingPlans,
	planEvent,
	planTitle,
	schedule,
	scheduledIntent
} from '../src/lib/planning.ts';
import { matchesPlan, reviewPlan } from '../src/lib/plan-launch.ts';
import { decodeWorkout, type Workout } from '../src/lib/workout.ts';
import { plannedSeconds } from '../src/lib/calendar.ts';
import { circuit, prepareToday, type Choices } from '../src/lib/today.ts';

const root = new URL('https://example.org/');
const settings = { sound: true, speech: false, camera: true };
const choices: Choices = {
	standing: false,
	quiet: false,
	easy: false,
	rest: 10,
	list: [],
	morePrep: true
};
const workout: Workout = {
	v: 1,
	rest: 10,
	steps: [
		{ exercise: 'march-in-place', filter: { standing: true }, duration: 35 },
		{ exercise: 'squat', group: 'standing', duration: 35 },
		{ rest: 10 },
		{ exercise: 'side-steps', duration: 30 }
	]
};

test('only a pending appointment due today gets priority over the immediate workout', () => {
	const now = new Date(2030, 0, 2, 12);
	const appointments = [-24, -2, 0, 1].map((hours) =>
		schedule(new Date(+now + hours * 3600000), workout, settings, choices)
	);
	appointments[1].status = 'completed';
	const plans = pendingPlans(appointments, now);
	assert.equal(duePlan(plans, '2030-01-02', +now - 1), undefined);
	const due = duePlan(plans, '2030-01-02', +now)!;
	assert.equal(scheduledIntent(due).planId, appointments[2].id);
	due.status = 'cancelled';
	assert.equal(duePlan(plans, '2030-01-02', +now), undefined);
});

test('quick durations regenerate compatible steps without modifying the goal, preferences or appointment', () => {
	const start = '2030-01-02';
	const goal = {
		start,
		period: 'weekly' as const,
		minimumNrOfWorkouts: 1,
		minimumDuration: 600,
		createdAt: new Date(start)
	};
	const filters: Choices = {
		...choices,
		standing: true,
		quiet: true,
		excludedExercises: ['squat'],
		list: ['squat', 'march-in-place']
	};
	const initial = structuredClone(filters);
	const prepared = prepareToday({ goals: [goal], workouts: [] }, start, filters);
	const plan = schedule(new Date(start), prepared.workout, settings, filters);
	for (const seconds of [30, 60, 90, 120, 600, 1800]) {
		const immediate = circuit(filters, seconds);
		assert.equal(plannedSeconds(immediate), seconds);
		assert.ok(immediate.steps.every((step) => !('exercise' in step) || step.exercise !== 'squat'));
		if (seconds === 30) assert.equal(immediate.steps.length, 1);
	}
	assert.deepEqual(filters, initial);
	assert.equal(goal.minimumDuration, 600);
	assert.equal(scheduledIntent(plan).seconds, 600);
});

test('a two-minute return keeps its intervals, intent and timer after export, reschedule and reload', () => {
	const original = structuredClone(workout);
	const intent = {
		origin: 'return' as const,
		seconds: 120,
		goalId: '2030-01-01',
		target: 600,
		repeat: true
	};
	const draft = schedule(
		new Date('2030-01-02T18:18Z'),
		original,
		settings,
		choices,
		undefined,
		'',
		intent,
		true
	);
	original.steps.reverse();
	original.rest = 30;
	intent.target = 900;
	assert.deepEqual(draft.routine.workout, workout);
	assert.equal(draft.routine.intent?.origin, 'return');
	assert.equal(draft.routine.preferences.morePrep, true);
	assert.equal(draft.routine.preferences.camera, false);
	assert.equal(settings.camera, true);
	const saved = structuredClone(draft);
	const first = planEvent(root, saved, false, []);
	assert.match(first.ics, /DTSTART:20300102T181800Z\r\nDTEND:20300102T182000Z/);
	const moved = structuredClone({
		...saved,
		calendarUid: first.uid,
		scheduledAt: new Date('2030-01-04T08:30Z')
	});
	const second = planEvent(root, moved, true, []);
	assert.equal(first.uid, second.uid);
	assert.match(second.ics, /DTSTART:20300104T083000Z\r\nDTEND:20300104T083200Z/);
	assert.equal(planTitle(saved, false), '2-minute workout');
	assert.equal(planTitle(moved, true), 'Training van 2 minuten');
	const link = new URL(second.ics.replaceAll('\r\n ', '').match(/URL:([^\r]+)/)![1]);
	assert.equal(link.searchParams.get('camera'), '0');
	assert.equal(link.searchParams.get('plan'), saved.id);
	const encoded = link.pathname.split('/').at(-2)!;
	assert.ok(matchesPlan(moved, encoded));
	assert.deepEqual(decodeWorkout(encoded).steps[0], { exercise: 'march-in-place', duration: 35 });
	assert.equal(plannedSeconds(decodeWorkout(encoded)), 120);
	const launch = scheduledIntent(moved);
	assert.equal(launch.origin, 'scheduled');
	assert.equal(launch.returning, true);
	assert.equal(launch.repeat, true);
	assert.equal(launch.target, 600);
	assert.equal(launch.seconds, 120);
	assert.equal(launch.planId, saved.id);
	assert.equal(launch.goalId, intent.goalId);
	assert.deepEqual(moved.routine.workout, workout);
});

test('conflicts produce a separate proposal or block launch, never rewrite the plan', () => {
	const saved = structuredClone(schedule(new Date(), workout, settings, choices));
	const review = reviewPlan(saved.routine.workout, { ...choices, excludedExercises: ['squat'] });
	assert.ok(review);
	assert.equal(review.changes.length, 1);
	assert.equal(review.changes[0].from, 'squat');
	assert.equal(plannedSeconds(review.workout), 120);
	review.workout.steps.reverse();
	assert.deepEqual(saved.routine.workout, workout);
	assert.equal(
		reviewPlan(
			{ v: 1, steps: [{ exercise: 'plank', hold: 15 }] },
			{ ...choices, excludedExercises: ['plank', 'squat-hold'] }
		),
		undefined
	);
});

test('legacy plans recover duration without inventing a return and overdue plans stay reachable', () => {
	const now = new Date('2030-01-02T10:00');
	const past = structuredClone(schedule(new Date('2030-01-01T10:00'), workout, settings, choices));
	delete past.routine.intent;
	delete past.routine.timerOnly;
	assert.equal(scheduledIntent(past).seconds, 120);
	assert.equal(scheduledIntent(past).returning, false);
	const future = schedule(new Date('2030-01-03T10:00'), workout, settings, choices);
	assert.equal(pendingPlans([], now).length, 0);
	assert.equal(pendingPlans([past], now).length, 1);
	assert.deepEqual(
		pendingPlans([past, future], now).map((p) => p.id),
		[future.id, past.id]
	);
	assert.equal(
		pendingPlans(
			[
				{ ...past, status: 'cancelled' },
				{ ...future, status: 'completed' }
			],
			now
		).length,
		0
	);
});
