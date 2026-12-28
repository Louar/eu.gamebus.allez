import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ActivitySnapshot } from '../src/lib/lifecycle.ts';
import type { Entry, Goal } from '../src/lib/goals.ts';
import type { Result } from '../src/lib/workout.ts';
import { recapFacts, recapGoal, recapHeadline, type RecapGoal } from '../src/lib/recap.ts';

const timer: Result = {
	exercise: 'squat',
	source: 'timer',
	elapsed: 30,
	intended: 30,
	partial: false,
	quality: null,
	reps: 0,
	held: 0,
	continuous: 0,
	longest: 0,
	lost: 0,
	round: 1,
	stepIndex: 0
};
const session: ActivitySnapshot = {
	workout: { v: 1, steps: [{ exercise: 'squat', duration: 30 }] },
	elapsed: 30,
	completedRounds: 1,
	isCompleted: true,
	results: [timer]
};
const goal: Goal = {
	start: '2026-12-01',
	createdAt: new Date('2026-12-01T10:00'),
	period: 'weekly',
	minimumNrOfWorkouts: 3,
	minimumDuration: 600
};
const entry: Entry = {
	sessionId: 'current',
	start: new Date('2026-12-22T11:00'),
	duration: 600,
	exercises: 3
};
const previous = { ...entry, sessionId: 'previous', start: new Date('2026-12-21T11:00') };

function headline(data: ActivitySnapshot, credit?: RecapGoal, nl = false) {
	return recapHeadline(data, recapFacts(data), credit, nl, '30 seconds');
}

test('no execution, a two-second stop and a completed short timer are different moments', () => {
	assert.equal(recapFacts({ ...session, results: [] }).state, 'prepared');
	const stop = {
		...session,
		elapsed: 2,
		isCompleted: false,
		results: [{ ...timer, elapsed: 2, partial: true }]
	};
	assert.equal(headline(stop), 'Workout stopped');
	assert.equal(headline(stop, undefined, true), 'Training gestopt');
	assert.equal(headline(session), 'Nicely done!');
	assert.equal(recapFacts(session).complete, true);
	assert.equal(
		headline({ ...session, results: [{ ...timer, simulated: true }] }),
		'Simulated workout'
	);
});

test('an immediate rep survives a zero-time skip and a later abort, but does not complete the plan', () => {
	const data: ActivitySnapshot = {
		...session,
		intent: { origin: 'scheduled', seconds: 30 },
		results: [
			{ ...timer, source: 'camera', elapsed: 0.02, reps: 1, partial: true },
			{ ...timer, stepIndex: 1, elapsed: 0, skipped: true, partial: true },
			{ ...timer, stepIndex: 2, elapsed: 1.5, partial: true }
		]
	};
	const facts = recapFacts(data);
	assert.equal(facts.state, 'participated');
	assert.deepEqual(
		facts.segments.map((r) => r.stepIndex),
		[0, 2]
	);
	assert.equal(facts.performed.length, 2);
	assert.equal(facts.completed.length, 0);
	assert.doesNotMatch(headline(data), /completed/);
});

test('mixed evidence counts one exercise and keeps recovery separate', () => {
	const facts = recapFacts({
		...session,
		elapsed: 40,
		results: [
			{ ...timer, source: 'camera', elapsed: 7, reps: 2, partial: true },
			{ ...timer, elapsed: 23 },
			{ ...timer, source: 'camera', stepIndex: 1, elapsed: 4, partial: true }
		]
	});
	assert.equal(facts.performed.length, 1);
	assert.equal(facts.completed.length, 1);
	assert.equal(facts.segments.length, 2);
	assert.equal(facts.seconds, 30);
	assert.equal(facts.rest, 6);
});

test('two-minute return against a ten-minute goal stays activity, even with no saved credit', () => {
	const comeback: ActivitySnapshot = {
		...session,
		intent: { origin: 'return', seconds: 120, target: 600 },
		elapsed: 120,
		results: [{ ...timer, elapsed: 120, intended: 120 }]
	};
	const delta = recapGoal(goal, [previous], { ...entry, duration: 120 });
	assert.equal(delta?.before, 1);
	assert.equal(delta?.after, 1);
	assert.equal(delta?.qualified, false);
	assert.equal(recapFacts(comeback).outcome, 'return');
	assert.equal(headline(comeback, delta), 'You’re back!');
	assert.equal(headline(comeback, undefined, true), 'Je bent terug!');
});

test('adapted and unfinished timers acknowledge only the actual effort in both languages', () => {
	for (const [elapsed, adjusted, outcome, en, nl] of [
		[14, true, 'shortened', 'You adapted your workout', 'Je hebt je training aangepast'],
		[17, false, 'partial', 'You got moving', 'Je kwam in beweging']
	] as const) {
		const data = {
			...session,
			elapsed,
			shortened: true,
			isCompleted: false,
			results: [{ ...timer, elapsed, adjusted, adjustmentFinished: adjusted, partial: true }]
		};
		const facts = recapFacts(data);
		assert.equal(facts.outcome, outcome);
		assert.equal(facts.completed.length, 0);
		for (const [dutch, title] of [
			[false, en],
			[true, nl]
		] as const) {
			assert.equal(
				recapHeadline(data, facts, undefined, dutch, `${elapsed} sec`),
				`${title} · ${elapsed} sec`
			);
		}
	}
	assert.equal(recapFacts(session).outcome, 'complete');
	assert.equal(
		recapFacts({ ...session, results: [{ ...timer, source: 'camera' }] }).outcome,
		undefined
	);
});

test('goal priority uses real calendar period and ignores auto-save races and duplicates', () => {
	const history = [
		previous,
		previous,
		entry,
		{ ...entry, sessionId: 'sunday', start: new Date('2026-12-20T23:59') }
	];
	const delta = recapGoal(goal, history, entry);
	assert.equal(delta?.before, 1);
	assert.equal(delta?.after, 2);
	assert.equal(headline(session, delta), 'Your second workout towards your weekly goal!');
	const returning: ActivitySnapshot = {
		...session,
		intent: { origin: 'scheduled', returning: true, seconds: 30 }
	};
	assert.equal(headline(returning, delta), 'You’re back!');
	const reached = recapGoal({ ...goal, minimumNrOfWorkouts: 2 }, history, entry);
	assert.equal(headline(returning, reached), 'You reached your weekly goal!');
	assert.equal(headline(returning, reached, true), 'Je hebt je weekdoel gehaald!');
	const met = recapGoal({ ...goal, minimumNrOfWorkouts: 1 }, history, entry);
	assert.equal(met?.reached, false);
	assert.doesNotMatch(headline(session, met), /reached/);
});

test('scheduled return ignores the current save and attempts, not an earlier genuine return', () => {
	const data: ActivitySnapshot = {
		...session,
		sessionId: entry.sessionId,
		intent: { origin: 'scheduled', returning: true, seconds: 30 }
	};
	assert.equal(
		recapFacts(data, [entry, { ...previous, participation: 'attempted' }], entry.start).returning,
		true
	);
	assert.equal(recapFacts(data, [entry, previous], entry.start).returning, false);
	assert.equal(
		recapFacts(data, [{ ...previous, start: new Date('2026-12-15T20:00') }], entry.start).returning,
		true
	);
});

test('supported origins do not turn an adjusted or unfinished interval into a completed routine', () => {
	for (const [origin, expected] of [
		['intro', /first workout/],
		['repeat', /again/],
		['scheduled', /planned workout/]
	] as const) {
		const data = { ...session, intent: { origin, seconds: 30 } };
		assert.match(headline(data), expected);
		assert.doesNotMatch(headline({ ...data, shortened: true }), expected);
		assert.doesNotMatch(headline({ ...data, isCompleted: false }), expected);
	}
	assert.equal(
		headline({ ...session, intent: { origin: 'shortened', seconds: 30 } }),
		'30 seconds added to your activity.'
	);
	assert.equal(
		headline({ ...session, intent: { origin: 'additional', seconds: 30 } }),
		'You added another 30 seconds!'
	);
});
