import assert from 'node:assert/strict';
import test from 'node:test';
import { goalChange, simulate, suggestedDuration, suggestedStart } from '../src/lib/goal-edit.ts';
import { progress } from '../src/lib/goals.ts';

const today = '2026-12-16';
const goal = Object.freeze({
	start: today,
	period: 'weekly',
	createdAt: new Date(2026, 11, 16),
	minimumNrOfWorkouts: 3,
	minimumDuration: 120
});
const completed = {
	start: new Date(2026, 11, 16, 11),
	duration: 179,
	status: 'completed',
	exercises: 3
};

test('recap takes precedence over recent successes and rounds down to a supported target', () => {
	const recent = [{ ...completed, status: 'aborted', duration: 600 }, completed];
	assert.equal(suggestedDuration([], today, 4200), 120);
	assert.equal(suggestedDuration(recent, today, 4200), 150);
	assert.equal(suggestedDuration(recent, today, 4200, 90), 90);
	assert.equal(suggestedDuration(recent, today, 4200, 9000), 4200);
	assert.equal(suggestedDuration(recent, today, 4200, 20), 30);
	assert.equal(suggestedDuration(recent, '2027-01-15', 4200), 120);
	assert.equal(suggestedDuration(recent, '2026-12-15', 4200), 120);
});

test('a scheduled goal keeps its values and a conflicting draft needs review', () => {
	const future = { ...goal, start: '2026-12-18', minimumDuration: 90, minimumQuality: 83 };
	assert.equal(suggestedStart([future], today), '2026-12-21');
	const edit = goalChange([future], future, future);
	assert.equal(edit.review, false);
	assert.deepEqual(edit.goal, { ...future, end: undefined });
	const create = goalChange([future], goal);
	assert.equal(create.review, true);
	assert.equal(create.goal.end, '2026-12-17');
	for (const minimumDuration of [0, 29, 61, NaN, Infinity]) {
		assert.equal(goalChange([], { ...goal, minimumDuration }), undefined);
	}
});

test('keeping a recap does not bypass dates or the chosen minimum', () => {
	const count = (changes) => progress({ ...goal, ...changes }, [completed], '2026-12-18')[0].count;
	assert.equal(count({}), 1);
	assert.equal(count({ start: '2026-12-17' }), 0);
	assert.equal(count({ minimumDuration: 180 }), 0);
	assert.equal(count({ minimumQuality: 80 }), 0);
});

test('weekly editor simulation uses the previous completed Monday to Sunday', () => {
	const result = simulate(
		goal,
		today,
		[completed, { ...completed, start: new Date(2026, 11, 7) }],
		[]
	);
	assert.deepEqual([result.start, result.end, result.count], ['2026-12-07', '2026-12-13', 1]);
});
