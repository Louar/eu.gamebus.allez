import assert from 'node:assert/strict';
import test from 'node:test';
import { pendingPlans, schedule } from '../src/lib/planning.ts';
import { matchesPlan, reviewPlan } from '../src/lib/plan-launch.ts';
import { calendarEvent, workoutLink } from '../src/lib/calendar.ts';
import { decodeWorkout } from '../src/lib/workout.ts';
import { readChoices } from '../src/lib/today.ts';

const settings = { sound: true, speech: false, camera: false };
const workout = {
	v: 1,
	rest: 5,
	steps: [{ exercise: 'squat', duration: 30 }, { rest: 8 }, { exercise: 'plank', hold: 15 }],
	repeat: { rounds: 2 }
};
const make = (day) => schedule(new Date(`2030-01-${day}T08:30`), workout, settings, readChoices());

test('immutable plan snapshot excludes feedback and launch checks changes without rewriting targets', () => {
	const original = structuredClone(workout);
	const choices = { ...readChoices(), excludedExercises: [], feedbackBase: { session: 'private' } };
	const plan = schedule(new Date(), original, settings, choices);
	original.steps[0].duration = 50;
	choices.excludedExercises.push('squat');
	assert.deepEqual(plan.routine.workout, workout);
	assert.deepEqual(plan.routine.preferences.excludedExercises, []);
	assert.equal('feedbackBase' in plan.routine.preferences, false);
	const review = reviewPlan(plan.routine.workout, choices);
	assert.equal(review.changes[0].from, 'squat');
	assert.notEqual(review.workout.steps[0].exercise, 'squat');
	assert.equal(review.workout.steps[0].duration, 30);
	assert.deepEqual(plan.routine.workout, workout);
	assert.equal(
		reviewPlan(workout, { ...choices, standing: true, excludedExercises: ['plank', 'squat-hold'] }),
		undefined
	);
});

test('today is prioritized and overdue intentions are retained, unlike terminal plans', () => {
	const plans = [
		make('10'),
		make('12'),
		make('11'),
		{ ...make('11'), status: 'cancelled' },
		{ ...make('11'), status: 'completed' }
	];
	assert.deepEqual(
		pendingPlans(plans, new Date('2030-01-11T09:00')).map((p) => p.id),
		[plans[2].id, plans[1].id, plans[0].id]
	);
});

test('calendar replay pins grouped movement, rejects unrelated launches and reuses UID', () => {
	const source = structuredClone(workout);
	source.steps[0].group = 'standing';
	const plan = schedule(new Date(), source, settings, readChoices());
	const url = new URL(
		workoutLink(new URL('https://example.org/?secret=x'), plan.routine.workout, settings, plan.id)
	);
	const encoded = url.pathname.split('/').at(-2);
	assert.equal(url.searchParams.get('plan'), plan.id);
	assert.deepEqual(decodeWorkout(encoded), workout);
	assert.equal(matchesPlan(plan, encoded), true);
	assert.equal(matchesPlan(plan, 'unrelated'), false);
	assert.equal(matchesPlan({ ...plan, status: 'completed' }, encoded), false);
	for (const date of [plan.scheduledAt, new Date('2030-01-02')]) {
		const ics = calendarEvent(date, 60, 'Workout', 'Squat', url.href, 'stable@example.org');
		assert.match(ics, /UID:stable@example.org\r\n/);
		assert.doesNotMatch(ics, /secret/);
	}
});

test(
	'v3 upgrade, consent-free completion and idempotent finalization in IndexedDB',
	{ skip: !process.env.ALEZ_DEV_URL },
	async (t) => {
		const { chromium } = await import('@playwright/test');
		const browser = await chromium.launch();
		t.after(() => browser.close());
		const page = await browser.newPage();
		await page.goto(new URL('/src/lib/history.ts', process.env.ALEZ_DEV_URL).href);
		const result = await page.evaluate(
			async ([one, two]) => {
				await new Promise((resolve, reject) => {
					const request = indexedDB.open('alez', 30); // Dexie multiplies schema versions by ten.
					request.onupgradeneeded = () => {
						const db = request.result;
						for (const name of [
							'workouts',
							'workoutSteps',
							'workoutTemplates',
							'workoutStepTemplates'
						])
							db.createObjectStore(name, { keyPath: 'id', autoIncrement: true });
						const workouts = request.transaction.objectStore('workouts');
						workouts.createIndex('sessionId', 'sessionId', { unique: true });
						workouts.createIndex('start', 'start');
						workouts.createIndex('workoutTemplateId', 'workoutTemplateId');
						const steps = request.transaction.objectStore('workoutSteps');
						steps.createIndex('workoutId', 'workoutId');
						steps.createIndex('workoutStepTemplateId', 'workoutStepTemplateId');
						request.transaction
							.objectStore('workoutStepTemplates')
							.createIndex('workoutTemplateId', 'workoutTemplateId');
						for (const [name, keyPath] of Object.entries({
							goals: 'start',
							coverage: 'at',
							drafts: 'sessionId',
							plans: 'goal'
						}))
							db.createObjectStore(name, { keyPath });
						request.transaction
							.objectStore('plans')
							.add({ goal: '2026-01-01', day: '2026-01-02', time: '10:00' });
					};
					request.onsuccess = () => {
						request.result.close();
						resolve();
					};
					request.onerror = () => reject(request.error);
				});
				const db = await import('/src/lib/history.ts');
				const initial = (await db.history()).plans.length;
				await db.savePlan(one);
				await db.savePlan(two);
				await db.resolvePlan(one.id, { results: [] });
				const empty = (await db.getPlan(one.id)).status;
				const snapshot = {
					workout: one.routine.workout,
					sessionId: 'final',
					elapsed: 11,
					results: [
						{
							exercise: 'squat',
							elapsed: 11,
							source: 'timer',
							partial: true,
							stepIndex: 0,
							round: 1
						}
					]
				};
				await db.resolvePlan(one.id, snapshot);
				const privatePlan = await db.getPlan(one.id);
				const before = (await db.history()).workouts.length;
				await db.setRecording(true);
				await db.saveWorkout(
					{ ...snapshot, sessionId: 'unrelated' },
					Date.now(),
					0,
					11,
					'mediapipe'
				);
				const unrelated = (await db.getPlan(two.id)).status;
				const save = () =>
					db.saveWorkout(snapshot, Date.now(), 0, 11, 'mediapipe', undefined, two.id);
				await Promise.all([save(), save()]);
				await db.resolvePlan(two.id, snapshot);
				const { workouts } = await db.history();
				return [
					initial,
					empty,
					privatePlan.status,
					!!privatePlan.workoutId,
					before,
					workouts.length,
					unrelated,
					(await db.getPlan(two.id)).workoutId === workouts.find((w) => w.sessionId === 'final').id
				];
			},
			[make('10'), make('11')]
		);
		assert.deepEqual(result, [0, 'planned', 'completed', false, 0, 2, 'planned', true]);
	}
);
