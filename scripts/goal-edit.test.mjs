import assert from 'node:assert/strict';
import test from 'node:test';
import { goalChange, simulate, suggestedStart, samePace } from '../src/lib/goal-edit.ts';

const today = '2026-12-20';
const goal = Object.freeze({
	start: '2026-12-24',
	end: '2027-01-06',
	createdAt: new Date(0),
	period: 'biweekly',
	minimumNrOfWorkouts: 6,
	minimumNrOfExercises: 10,
	minimumQuality: 80
});
const covered = [{ at: 0, enabled: true }];
const entry = (day, exercises, quality) => ({
	start: new Date(2026, 11, day),
	duration: 600,
	exercises,
	quality
});

test('biweekly preview uses complete local days, ignores activation and never mutates workouts', () => {
	const workouts = Object.freeze(
		[
			entry(5, 12, 90),
			entry(6, 10, 80),
			entry(7, 11, 90),
			entry(7, 12, 85),
			entry(10, 9, 80),
			entry(11, 10, 75),
			entry(15, 8, 90),
			entry(16, 10, 70),
			entry(19, 12, 95),
			entry(20, 10, 80)
		].map(Object.freeze)
	);
	const run = (changes) => simulate({ ...goal, ...changes }, today, workouts, covered);
	const result = run({});
	assert.deepEqual(
		[result.start, result.end, result.sessions.length, result.count, result.complete],
		['2026-12-06', '2026-12-19', 8, 4, true]
	);
	assert.equal(run({ minimumQuality: 75 }).count, 5);
	assert.equal(run({ minimumNrOfExercises: 9 }).count, 5);
	assert.equal(run({ minimumNrOfExercises: undefined, minimumDuration: 601 }).count, 0);
	assert.equal(run({ minimumNrOfExercises: undefined, minimumDuration: 600 }).count, 6);
	assert.equal(samePace(goal, { ...goal, period: 'weekly', minimumNrOfWorkouts: 3 }), true);
});

test('monthly previews use the previous complete calendar month', () => {
	for (const [date, start, end] of [
		['2024-03-20', '2024-02-01', '2024-02-29'],
		['2026-01-01', '2025-12-01', '2025-12-31']
	]) {
		const result = simulate({ ...goal, period: 'monthly' }, date, [], covered);
		assert.deepEqual([result.start, result.end], [start, end]);
	}
});

test('unknown, disabled, missing measurements and known inactivity are distinct', () => {
	const run = (coverage, workouts = []) => simulate(goal, today, workouts, coverage);
	assert.equal(run([]).unknown, true);
	assert.equal(run(covered).complete, true);
	const from = +new Date(2026, 11, 12, 11),
		to = +new Date(2026, 11, 12, 12);
	const result = run([
		...covered,
		{ at: from, enabled: false },
		{ at: to, enabled: true },
		{ at: +new Date(2026, 11, 20), enabled: false }
	]);
	assert.deepEqual(result.disabled, [{ start: new Date(from), end: new Date(to) }]);
	assert.equal(result.complete, false);
	assert.equal(run(covered, [entry(15, 10)]).missing, true);
	assert.equal(
		simulate({ ...goal, minimumQuality: undefined }, today, [entry(15, 10)], covered).count,
		1
	);
	assert.equal(
		simulate({ ...goal, minimumQuality: 0 }, today, [entry(15, 10, 0), entry(16, 10)], covered)
			.count,
		1
	);
});

test('preview distinguishes an edit from replacement and checks for stale changes', () => {
	const next = { ...goal, start: '2027-01-07', end: undefined };
	const goals = Object.freeze([next, goal]);
	assert.equal(goalChange(goals, goal, goal).review, false);
	assert.equal(goalChange(goals, goal).review, true);
	assert.equal(goalChange(goals, { ...goal, end: goal.start }, goal).review, true);
	assert.equal(goalChange(goals, { ...goal, start: '2026-12-25' }, goal).review, true);
	assert.equal(goalChange([next], goal, goal), undefined);
	const draft = { ...goal, start: '2026-12-30', end: undefined };
	const change = goalChange(goals, draft);
	assert.equal(change.shorten, goal);
	assert.equal(change.goal.end, '2027-01-06');
	assert.equal(change.review, true);
	assert.notEqual(goalChange([goal], draft).token, change.token);
	assert.equal(goalChange(goals, draft, goal).shorten, undefined);
	assert.equal(suggestedStart([goal], today), next.start);
});

test('invalid inputs never produce a saveable change', () => {
	for (const patch of [
		{ start: '2026-02-29' },
		{ start: '1899-12-31' },
		{ end: '2026-12-23' },
		{ minimumNrOfWorkouts: 0 },
		{ minimumNrOfExercises: 1.5 },
		{ minimumQuality: 101 },
		{ minimumDuration: 60 }
	]) {
		assert.equal(goalChange([], { ...goal, ...patch }), undefined);
	}
	assert.ok(goalChange([], { ...goal, start: '1900-01-01', end: '9999-12-31', minimumQuality: 0 }));
});
