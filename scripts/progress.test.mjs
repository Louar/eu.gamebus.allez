import assert from 'node:assert/strict';
import test from 'node:test';
import { progressIndex, progressScope } from '../src/lib/progress.ts';
import { goals, today, workouts } from '../tests/goal-fixture.ts';

test('December timeline separates periods, participation and scored sessions', () => {
	const index = progressIndex({ goals, workouts, coverage: [] }, today);
	const all = progressScope(index);
	assert.deepEqual(
		all.periods.map((p) => p.row.count),
		// Thursday-anchored weeks used to show 3,2,3,2. The same ten dated
		// sessions fall into 1,3,3,3 when displayed Monday through Sunday.
		[9, 5, 3, 1, 0, 0, 1, 1, 1, 1, 3, 3, 3]
	);
	assert.deepEqual(
		all.consistency.map((c) => [c.met, c.closed]),
		[
			[2, 3],
			[4, 6],
			[1, 2],
			[1, 1]
		]
	);
	assert.deepEqual(
		[all.workouts.length, all.activeDays, all.counted, Math.round(all.average)],
		[39, 39, 31, 83]
	);
	const weekly = progressScope(index, '2026-11-26');
	assert.deepEqual([weekly.workouts.length, weekly.counted], [13, 10]);
	assert.equal([...weekly.days.values()].filter((d) => d.slot === weekly.periods.at(-1)).length, 7);
	assert.deepEqual(
		[17, 18, 19].map((d) => weekly.days.get(`2026-12-${d}`).hits),
		[1, 0, 1]
	);
});

test('re-reading a workout is idempotent and reaching an open target cannot change consistency', () => {
	const result = {
		id: 40,
		start: new Date(2026, 11, 20),
		duration: 600,
		exercises: 1,
		quality: 75
	};
	const all = progressScope(
		progressIndex({ goals, workouts: [...workouts, result, result], coverage: [] }, today)
	);
	assert.deepEqual(
		[all.workouts.length, all.counted, all.consistency[0].met, all.consistency[0].closed],
		[40, 32, 2, 3]
	);
	assert.equal(all.periods.at(-1).row.met, true);
});

test('gaps, partial coverage and multiple same-day results preserve observed effort', () => {
	const result = { start: new Date(2026, 11, 20), duration: 610, exercises: 1, quality: 75 };
	const data = {
		goals: [goals[3]],
		workouts: [
			result,
			{ ...result, quality: undefined },
			{ ...result, start: new Date(2026, 10, 25), quality: 0 }
		],
		coverage: [
			{ at: +new Date(2026, 11, 19), enabled: true },
			{ at: +new Date(2026, 11, 20, 10), enabled: false }
		]
	};
	const all = progressScope(progressIndex(data, today));
	assert.equal(all.days.get('2026-11-25').slot, undefined);
	assert.equal(all.days.get(today).coverage, 'disabled');
	assert.equal(all.days.get('2026-12-19').coverage, 'known');
	assert.equal(all.days.get('2026-12-18').coverage, 'unknown');
	assert.deepEqual(
		[all.workouts.length, all.activeDays, all.counted, all.average],
		[3, 2, 1, 37.5]
	);
	assert.equal(all.days.get(today).workouts.length, 2);
});

test('empty, scheduled-only and multi-year local dates do not manufacture results', () => {
	const empty = progressScope(
		progressIndex({ goals: [goals[4]], workouts: [], coverage: [] }, today)
	);
	assert.equal(empty.days.size, 0);
	assert.equal(empty.average, undefined);
	const goal = { ...goals[3], start: '2024-03-30', end: '2026-11-01' };
	const all = progressScope(
		progressIndex(
			{
				goals: [goal],
				workouts: [
					{ start: new Date(2024, 2, 31, 23, 59), duration: 600, exercises: 1, quality: 80 }
				],
				coverage: []
			},
			today
		)
	);
	assert.equal(all.days.get('2024-03-31').hits, 1);
	assert.equal(all.periods.at(-1).row.end, goal.end);
	assert.equal(all.days.get(today).slot, undefined);
});
